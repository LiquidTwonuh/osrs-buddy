// Gathers every piece of gear in the game into data/items.json: anything a player can equip, with
// its slot, attack and defence bonuses, strength and prayer bonuses, weapon speed, ids, whether it
// trades, weight, alch value, buy limit, examine text and picture. Gear first (Josh, 2026-12-04:
// "start with just gear prolly, see how it goes, then maybe like consumables and stuff, and leave
// off on random one off shit"); other kinds of item get their own list in the same file later.
//
// It reads the wiki's two data tables (Bucket: infobox_bonuses and infobox_item) 500 rows at a
// time, about forty requests in all, a second apart. Run by hand:
//
//   node tools/items.js          gather, say what changed since the last run, write the file
//   node tools/items.js --dry    the same, without writing
//   node tools/items.js --sample ten pieces, one per kind, into data/items.sample.json, and the
//                                sizes the whole list would take stored a few different ways
//
// What the wiki sent is kept for a day in output/items-cache (ignored by git), so trying another
// shape for the data does not ask the wiki again; --fresh ignores that copy. --from <file> reads a
// list this tool built before in place of asking at all.
//
// A run that comes back short (the wiki was down or cut off) writes nothing, so a bad day never
// replaces good data. The wiki's text and figures are CC BY-NC-SA; the data says so.
const fs = require("fs");
const path = require("path");
const ROOT = path.resolve(__dirname, "..");
const OUT = path.join(ROOT, "data", "items.json");
const API = "https://oldschool.runescape.wiki/api.php";
const UA = "osrs-companion item data build (run by hand, about forty requests)";
const PAUSE_MS = 1100, PAGE_ROWS = 500, MIN_GEAR = 2000;
const DRY = process.argv.includes("--dry"), SAMPLE = process.argv.includes("--sample"), FRESH = process.argv.includes("--fresh");
const FROM = process.argv.includes("--from") ? process.argv[process.argv.indexOf("--from") + 1] : "";
const CACHE = path.join(ROOT, "output", "items-cache");
const SAMPLE_OUT = path.join(ROOT, "data", "items.sample.json");
// one of each kind of slot, and one with versions
const SAMPLE_NAMES = ["Abyssal whip", "Twisted bow", "Toxic blowpipe", "Dragon defender", "Helm of Neitiznot", "Bandos chestplate", "Barrows gloves", "Primordial boots", "Fire cape", "Amulet of fury"];

const BONUS_FIELDS = ["stab_attack_bonus", "slash_attack_bonus", "crush_attack_bonus", "magic_attack_bonus", "range_attack_bonus",
  "stab_defence_bonus", "slash_defence_bonus", "crush_defence_bonus", "magic_defence_bonus", "range_defence_bonus",
  "strength_bonus", "ranged_strength_bonus", "magic_damage_bonus", "prayer_bonus",
  "equipment_slot", "weapon_attack_speed", "weapon_attack_range", "combat_style"];
const ITEM_FIELDS = ["item_name", "image", "is_members_only", "item_id", "examine", "high_alchemy_value", "league_region", "release_date",
  "removal_date", "value", "weight", "version_anchor", "buy_limit", "default_version", "quest", "tradeable"];

const sleep = ms => new Promise(r => setTimeout(r, ms));
// one request, tried up to four times with a longer wait each time
async function api(params){
  const url = API + "?" + new URLSearchParams(Object.assign({format:"json", formatversion:"2"}, params)).toString();
  let last = "";
  for(let go = 0; go < 4; go++){
    if(go) await sleep(PAUSE_MS * 3 * go);
    try{
      const r = await fetch(url, {headers: {"User-Agent": UA}});
      if(!r.ok){ last = "wiki answered " + r.status; continue; }
      if(!/json/.test(r.headers.get("content-type") || "")){ last = "wiki answered with something that is not data"; continue; }
      const j = await r.json();
      if(j.error){ last = "wiki: " + (j.error.info || j.error.code || JSON.stringify(j.error)).slice(0, 200); continue; }
      return j;
    }catch(e){ last = e.message; }
  }
  throw new Error(last || "no answer");
}
// a whole table, in pages, in a fixed order so the pages do not overlap
async function table(name, fields){
  const keep = path.join(CACHE, name + ".json");
  if(!FRESH){ try{ if(Date.now() - fs.statSync(keep).mtimeMs < 24 * 3600e3){ const r = JSON.parse(fs.readFileSync(keep, "utf8")); console.log(name + ": " + r.length + " rows, from today's copy"); return r; } }catch(e){} }
  const rows = [], sel = ["page_name", "page_name_sub"].concat(fields).map(f=>"'" + f + "'").join(",");
  for(let off = 0; off < 200000; off += PAGE_ROWS){
    const q = `bucket('${name}').select(${sel}).orderBy('page_name_sub','asc').limit(${PAGE_ROWS}).offset(${off}).run()`;
    const j = await api({action:"bucket", query:q});
    const part = j.bucket || [];
    rows.push(...part);
    process.stdout.write(`\r${name}: ${rows.length} rows`);
    if(part.length < PAGE_ROWS) break;
    await sleep(PAUSE_MS);
  }
  process.stdout.write("\n");
  try{ fs.mkdirSync(CACHE, {recursive:true}); fs.writeFileSync(keep, JSON.stringify(rows)); }catch(e){}
  return rows;
}

const num = v => (typeof v === "number" && isFinite(v)) ? v : (v != null && v !== "" && isFinite(+v)) ? +v : null;
const SLOT_ORDER = ["weapon", "2h", "shield", "head", "body", "legs", "hands", "feet", "cape", "neck", "ring", "ammo"];

function build(bonus, items){
  const bySub = new Map(), byPage = new Map();
  items.forEach(it=>{
    if(it.page_name_sub && !bySub.has(it.page_name_sub)) bySub.set(it.page_name_sub, it);
    if(!byPage.has(it.page_name)) byPage.set(it.page_name, []);
    byPage.get(it.page_name).push(it);
  });
  const gear = [], skipped = {noItem:0, noSlot:0, noId:0};
  bonus.forEach(b=>{
    const slot = String(b.equipment_slot || "").toLowerCase().trim();
    if(!slot){ skipped.noSlot++; return; }
    // the same version of the item's own box, else the page's default version, else its first
    const same = byPage.get(b.page_name) || [];
    const it = bySub.get(b.page_name_sub) || same.find(x=>x.default_version) || same[0];
    if(!it){ skipped.noItem++; return; }
    const ids = [].concat(it.item_id || []).map(x=>+String(x).trim()).filter(x=>x > 0);
    if(!ids.length){ skipped.noId++; return; }
    const sub = String(b.page_name_sub || ""), ver = sub.includes("#") ? sub.slice(sub.indexOf("#") + 1).replace(/_/g, " ") : "";
    const name = it.item_name || b.page_name;
    const o = {n: name};
    if(ver) o.v = ver;
    if(b.page_name !== name) o.page = b.page_name;
    o.ids = ids; o.slot = slot;
    o.a = [b.stab_attack_bonus, b.slash_attack_bonus, b.crush_attack_bonus, b.magic_attack_bonus, b.range_attack_bonus].map(x=>num(x) || 0);
    o.d = [b.stab_defence_bonus, b.slash_defence_bonus, b.crush_defence_bonus, b.magic_defence_bonus, b.range_defence_bonus].map(x=>num(x) || 0);
    const put = (k, v)=>{ if(v != null && v !== "" && v !== 0 && v !== false) o[k] = v; };
    put("str", num(b.strength_bonus)); put("rstr", num(b.ranged_strength_bonus)); put("mdmg", num(b.magic_damage_bonus)); put("pray", num(b.prayer_bonus));
    put("spd", num(b.weapon_attack_speed)); put("rng", b.weapon_attack_range == null ? null : (num(b.weapon_attack_range) != null ? num(b.weapon_attack_range) : String(b.weapon_attack_range)));
    put("style", b.combat_style || "");
    put("mem", it.is_members_only ? 1 : 0); put("trade", it.tradeable ? 1 : 0);
    put("w", num(it.weight)); put("alch", num(it.high_alchemy_value)); put("val", num(it.value)); put("lim", num(it.buy_limit));
    put("ex", it.examine || "");
    const img = [].concat(it.image || [])[0];
    if(img){ const f = String(img).replace(/^File:/, "").replace(/ /g, "_"); if(f !== name.replace(/ /g, "_") + ".png") o.img = f; }
    put("rel", it.release_date || ""); put("gone", it.removal_date || ""); put("quest", it.quest && !/^no$/i.test(it.quest) ? it.quest : ""); put("league", it.league_region || "");
    gear.push(o);
  });
  // one line per item and version; the same row can come twice when a page lists a version twice
  const seen = new Set(), out = [];
  gear.sort((x, y)=>x.n.localeCompare(y.n) || (x.v || "").localeCompare(y.v || "") || x.ids[0] - y.ids[0]);
  gear.forEach(g=>{ const k = g.n + "|" + (g.v || "") + "|" + g.ids.join(","); if(!seen.has(k)){ seen.add(k); out.push(g); } });
  return {gear: out, skipped};
}

// what moved since the file on disk: new, gone, and changed lines, by name and version
function compare(now){
  let old = null; try{ old = JSON.parse(fs.readFileSync(OUT, "utf8")); }catch(e){}
  if(!old || !Array.isArray(old.gear)) return null;
  const key = g => g.n + (g.v ? " (" + g.v + ")" : ""), was = new Map(old.gear.map(g=>[key(g), JSON.stringify(g)]));
  const added = [], changed = [], have = new Set();
  now.forEach(g=>{ const k = key(g); have.add(k); if(!was.has(k)) added.push(k); else if(was.get(k) !== JSON.stringify(g)) changed.push(k); });
  const removed = [...was.keys()].filter(k=>!have.has(k));
  return {added, changed, removed, read: old.read};
}

// ---------- a sample to look at, and what the whole list weighs
// The same list three ways: one object per piece (easy to read), rows of plain values under one
// list of column names (no key repeated 5,000 times), and either of those squeezed with gzip or
// brotli, which every browser can open again by itself.
const COLS = ["n", "v", "page", "ids", "slot", "a", "d", "str", "rstr", "mdmg", "pray", "spd", "rng", "style", "mem", "trade", "w", "alch", "val", "lim", "ex", "img", "rel", "gone", "quest", "league"];
function pack(gear){
  const slots = [...new Set(gear.map(g=>g.slot))], styles = [...new Set(gear.map(g=>g.style || ""))];
  const rows = gear.map(g=>{
    const r = COLS.map(c=>c === "slot" ? slots.indexOf(g.slot) : c === "style" ? styles.indexOf(g.style || "") : g[c] == null ? 0 : g[c]);
    while(r.length && (r[r.length - 1] === 0 || r[r.length - 1] === "")) r.pop();
    return r;
  });
  return {cols: COLS, slots, styles, rows};
}
function sample(gear){
  const zlib = require("zlib"), kb = n => (n / 1024).toFixed(0) + " KB";
  const sizes = (label, text)=>{ const b = Buffer.from(text); return {label, raw: b.length, gzip: zlib.gzipSync(b, {level:9}).length, brotli: zlib.brotliCompressSync(b, {params:{[zlib.constants.BROTLI_PARAM_QUALITY]:11}}).length}; };
  const noText = gear.map(g=>{ const o = Object.assign({}, g); delete o.ex; delete o.rel; return o; });
  const table = [sizes("one object per piece", JSON.stringify(gear)), sizes("rows under column names", JSON.stringify(pack(gear))), sizes("rows, without examine text and release date", JSON.stringify(pack(noText)))];
  console.log("\nthe whole list, " + gear.length + " lines:");
  table.forEach(t=>console.log("  " + t.label.padEnd(46) + kb(t.raw).padStart(8) + "   gzip " + kb(t.gzip).padStart(7) + "   brotli " + kb(t.brotli).padStart(7)));
  const picked = []; SAMPLE_NAMES.forEach(n=>gear.filter(g=>g.n === n).forEach(g=>picked.push(g)));
  const missing = SAMPLE_NAMES.filter(n=>!picked.some(g=>g.n === n));
  const data = {read: new Date().toLocaleDateString("en-CA"), licence: "Text and figures are the Old School RuneScape Wiki's, CC BY-NC-SA 3.0.", note: "A sample of the gear list, to settle its shape before the whole list is kept.",
    whole: {lines: gear.length, items: new Set(gear.map(g=>g.n)).size, sizes: table}, gear: picked};
  fs.writeFileSync(SAMPLE_OUT, JSON.stringify(data, null, 1) + "\n");
  console.log("\nsample:", picked.length, "lines for", SAMPLE_NAMES.length - missing.length, "items", missing.length ? "(not found: " + missing.join(", ") + ")" : "", "->", path.relative(ROOT, SAMPLE_OUT));
}

(async ()=>{
  if(FROM){ const gear = JSON.parse(fs.readFileSync(path.resolve(FROM), "utf8")).gear; console.log("gear:", gear.length, "lines, read from", FROM); if(SAMPLE) sample(gear); return; }
  const bonus = await table("infobox_bonuses", BONUS_FIELDS);
  await sleep(PAUSE_MS);
  const items = await table("infobox_item", ITEM_FIELDS);
  const {gear, skipped} = build(bonus, items);
  const slots = {}; gear.forEach(g=>{ slots[g.slot] = (slots[g.slot] || 0) + 1; });
  const order = Object.keys(slots).sort((a, b)=>(SLOT_ORDER.indexOf(a) < 0 ? 99 : SLOT_ORDER.indexOf(a)) - (SLOT_ORDER.indexOf(b) < 0 ? 99 : SLOT_ORDER.indexOf(b)) || a.localeCompare(b));
  console.log("gear:", gear.length, "lines from", new Set(gear.map(g=>g.n)).size, "items;", order.map(s=>s + " " + slots[s]).join(", "));
  console.log("left out:", skipped.noSlot, "with no slot,", skipped.noItem, "with no item box,", skipped.noId, "with no item id");
  if(gear.length < MIN_GEAR) throw new Error("only " + gear.length + " pieces came back (fewer than " + MIN_GEAR + "), so nothing was written");
  const diff = compare(gear);
  const few = l => l.slice(0, 12).join(", ") + (l.length > 12 ? ", and " + (l.length - 12) + " more" : "");
  if(!diff) console.log("first run: nothing to compare with");
  else {
    console.log(`since ${diff.read}: ${diff.added.length} new, ${diff.changed.length} changed, ${diff.removed.length} gone`);
    if(diff.added.length) console.log("  new:", few(diff.added));
    if(diff.changed.length) console.log("  changed:", few(diff.changed));
    if(diff.removed.length) console.log("  gone:", few(diff.removed));
  }
  if(SAMPLE){ sample(gear); return; }
  if(DRY){ console.log("dry run: nothing written"); return; }
  const data = {read: new Date().toLocaleDateString("en-CA"), licence: "Text and figures are the Old School RuneScape Wiki's, CC BY-NC-SA 3.0.",
    src: "oldschool.runescape.wiki, its infobox_bonuses and infobox_item data tables",
    keys: "n name, v version, page wiki page when it differs, ids item ids, slot, a attack [stab, slash, crush, magic, ranged], d defence in the same order, str, rstr ranged strength, mdmg magic damage %, pray, spd attack speed in ticks, rng attack range, style, mem members, trade tradeable, w weight kg, alch high alchemy, val shop value, lim buy limit, ex examine, img picture file when it is not the name, rel released, gone removed, quest, league",
    count: {gear: gear.length}, slots, gear};
  // one item per line: small enough to read, and a change shows as one line in a diff
  const text = "{\n" + Object.keys(data).filter(k=>k !== "gear").map(k=>" " + JSON.stringify(k) + ": " + JSON.stringify(data[k])).join(",\n")
    + ",\n \"gear\": [\n" + gear.map(g=>"  " + JSON.stringify(g)).join(",\n") + "\n ]\n}\n";
  JSON.parse(text);
  fs.writeFileSync(OUT + ".part", text); fs.renameSync(OUT + ".part", OUT);
  console.log("wrote", path.relative(ROOT, OUT), Math.round(fs.statSync(OUT).size / 1024) + " KB");
})().catch(e=>{ console.error("\nitems:", e.message); process.exit(1); });
