use std::{
  fs,
  path::{Path, PathBuf},
  time::UNIX_EPOCH,
};

// The RuneLite "Character Export" plugin writes one folder per account, each holding these
// files. The app only ever reads these names, never anything else on disk.
const CE_FILES: [&str; 8] = [
  "quests",
  "collection_log",
  "diaries",
  "combat_achievements",
  "character",
  "equipment",
  "bank",
  "inventory",
];

fn modified_ms(p: &Path) -> u64 {
  fs::metadata(p)
    .ok()
    .and_then(|m| m.modified().ok())
    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
    .map(|d| d.as_millis() as u64)
    .unwrap_or(0)
}

// Accept either the plugin's top folder (one subfolder per account) or a single account folder.
fn account_dirs(root: &Path) -> Vec<PathBuf> {
  let has = |d: &Path| CE_FILES.iter().any(|f| d.join(format!("{f}.json")).is_file());
  if has(root) {
    return vec![root.to_path_buf()];
  }
  let mut out = vec![];
  if let Ok(rd) = fs::read_dir(root) {
    for e in rd.flatten() {
      let p = e.path();
      if p.is_dir() && has(&p) {
        out.push(p);
      }
    }
  }
  out
}

#[derive(serde::Serialize)]
struct CeFile {
  account: String,
  name: String,
  text: String,
  modified: u64,
}

// Where the plugin saves by default, if it exists.
#[tauri::command]
fn ce_default_dir() -> Option<String> {
  let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).ok()?;
  let p = Path::new(&home).join(".runelite").join("character-exporter");
  if p.is_dir() {
    Some(p.to_string_lossy().into_owned())
  } else {
    None
  }
}

// Newest modified time across the export files. Cheap, so the page can poll it.
#[tauri::command]
fn ce_stamp(path: String) -> Result<u64, String> {
  let root = PathBuf::from(&path);
  if !root.is_dir() {
    return Err("That folder doesn't exist.".into());
  }
  let mut max = 0;
  for d in account_dirs(&root) {
    for f in CE_FILES {
      max = max.max(modified_ms(&d.join(format!("{f}.json"))));
    }
  }
  Ok(max)
}

// Every export file in the folder, grouped by account.
#[tauri::command]
fn ce_read(path: String) -> Result<Vec<CeFile>, String> {
  let root = PathBuf::from(&path);
  if !root.is_dir() {
    return Err("That folder doesn't exist.".into());
  }
  let dirs = account_dirs(&root);
  if dirs.is_empty() {
    return Err("No Character Export files in that folder.".into());
  }
  let mut out = vec![];
  for d in dirs {
    let account = d
      .file_name()
      .map(|s| s.to_string_lossy().into_owned())
      .unwrap_or_default();
    for f in CE_FILES {
      let fp = d.join(format!("{f}.json"));
      if let Ok(text) = fs::read_to_string(&fp) {
        out.push(CeFile {
          account: account.clone(),
          name: f.to_string(),
          text,
          modified: modified_ms(&fp),
        });
      }
    }
  }
  Ok(out)
}

mod sync;
mod vault;


// ---- following a page file ----
// Every page change used to mean a rebuild and an installer. The Beta can instead follow a page
// file on disk: the window asks for its page, and if a file is being followed, that file is what
// it gets. Edit the file, reload the app, done. The followed path lives in a one-line text file
// in the app's own data folder, so a build never has a path baked in.
fn follow_marker(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  use tauri::Manager;
  let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir.join("follow-page.txt"))
}
fn follow_read(marker: &Path) -> Option<PathBuf> {
  let t = fs::read_to_string(marker).ok()?;
  let t = t.trim();
  if t.is_empty() { return None; }
  let p = PathBuf::from(t);
  if p.is_file() { Some(p) } else { None }
}
// Serves the followed file in place of the built-in page. Only the page itself: sw.js and
// anything else still come from the build.
fn follow_serve(marker: &Path, req: &tauri::http::Request<Vec<u8>>, resp: &mut tauri::http::Response<std::borrow::Cow<'static, [u8]>>) {
  let path = req.uri().path();
  let Some(file) = follow_read(marker) else { return; };
  // files beside the followed page (data/quest-steps.json and the like), never anything above it
  if path.starts_with("/data/") && !path.contains("..") {
    let Some(dir) = file.parent() else { return; };
    let p = dir.join(&path[1..]);
    if let Ok(bytes) = fs::read(&p) {
      let ct = if path.ends_with(".json") { "application/json" } else { "application/octet-stream" };
      resp.headers_mut().remove("content-length");
      resp.headers_mut().insert("content-type", ct.parse().unwrap());
      *resp.status_mut() = tauri::http::StatusCode::OK;
      *resp.body_mut() = std::borrow::Cow::Owned(bytes);
    }
    return;
  }
  if path != "/" && path != "/index.html" { return; }
  let Ok(html) = fs::read_to_string(&file) else { return; };
  let marked = html.replacen("<head>", "<head><meta name=\"buddy-page-from\" content=\"file\">", 1);
  resp.headers_mut().remove("content-length");
  resp.headers_mut().insert("content-type", "text/html; charset=utf-8".parse().unwrap());
  *resp.status_mut() = tauri::http::StatusCode::OK;
  *resp.body_mut() = std::borrow::Cow::Owned(marked.into_bytes());
}
#[tauri::command]
fn follow_get(app: tauri::AppHandle) -> Result<Option<String>, String> {
  let m = follow_marker(&app)?;
  Ok(follow_read(&m).map(|p| p.to_string_lossy().to_string()))
}
#[tauri::command]
fn follow_set(app: tauri::AppHandle, path: Option<String>) -> Result<Option<String>, String> {
  let m = follow_marker(&app)?;
  match path.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()) {
    None => { let _ = fs::remove_file(&m); Ok(None) }
    Some(p) => {
      if !Path::new(&p).is_file() { return Err("There's no file at that path.".into()); }
      fs::write(&m, &p).map_err(|e| e.to_string())?;
      Ok(Some(p))
    }
  }
}
// A likely dev file, offered as the default: the checkout in C:\Projects, if it's there.
#[tauri::command]
fn follow_default() -> Option<String> {
  let home = std::env::var("USERPROFILE").ok()?;
  let p = Path::new(r"C:\Projects\mortimeter").join("OSRS-Buddy-dev.html"); let _ = home;
  if p.is_file() { Some(p.to_string_lossy().to_string()) } else { None }
}
#[tauri::command]
fn app_identifier(app: tauri::AppHandle) -> String {
  app.config().identifier.clone()
}


// ---- the board ----
// A shared planning file for the two people working on the app: a person editing it in the
// Beta, and Claude editing it with its tools. It lives next to the followed page file (so in
// the repo), or in the app's data folder when no file is followed.
#[derive(serde::Serialize)]
struct BoardDoc { text: String, path: String, modified: u64 }
fn board_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
  use tauri::Manager;
  let m = follow_marker(app)?;
  if let Some(f) = follow_read(&m) {
    if let Some(dir) = f.parent() { return Ok(dir.join("BOARD.md")); }
  }
  let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
  Ok(dir.join("BOARD.md"))
}
#[tauri::command]
fn board_read(app: tauri::AppHandle) -> Result<BoardDoc, String> {
  let p = board_path(&app)?;
  let text = fs::read_to_string(&p).unwrap_or_default();
  Ok(BoardDoc { text, path: p.to_string_lossy().to_string(), modified: modified_ms(&p) })
}
#[tauri::command]
fn board_write(app: tauri::AppHandle, text: String) -> Result<u64, String> {
  let p = board_path(&app)?;
  let tmp = p.with_extension("md.part");
  fs::write(&tmp, text.as_bytes()).map_err(|e| e.to_string())?;
  fs::rename(&tmp, &p).map_err(|e| e.to_string())?;
  Ok(modified_ms(&p))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  let builder = tauri::Builder::default();
  // Must be registered first. A second launch hands its arguments here and exits, instead of
  // opening another window on the same storage. Desktop only: a phone has one instance anyway,
  // and the plugin has no init there.
  #[cfg(desktop)]
  let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
    use tauri::Manager;
    if let Some(w) = app.get_webview_window("main") {
      let _ = w.unminimize();
      let _ = w.show();
      let _ = w.set_focus();
    }
  }));
  builder
    .plugin(tauri_plugin_opener::init())
    .manage(sync::SyncState::default())
    .setup(|app| {
      // A desktop never wants the page-update service worker (it's the phone's), yet WebView2
      // keeps one if a page ever registered it, and it once served a stale page from GitHub over
      // the built-in one. Before the webview exists, drop its worker folder: only the worker and
      // its stored page live there, never the save.
      #[cfg(windows)]
      {
        use tauri::Manager;
        if let Ok(dir) = app.path().app_local_data_dir() {
          let sw = dir.join("EBWebView").join("Default").join("Service Worker");
          if sw.is_dir() { let _ = fs::remove_dir_all(&sw); }
        }
      }
      // A build whose config lists no windows (the Beta) gets its window here, so the page it
      // loads can come from a followed file. Other builds keep the window from their config.
      {
        use tauri::Manager;
        if app.webview_windows().is_empty() {
          let title = app.config().product_name.clone().unwrap_or_else(|| "Mortimeter".into());
          let marker = follow_marker(&app.handle().clone())?;
          let win = tauri::WebviewWindowBuilder::new(app, "main", tauri::WebviewUrl::default())
            .title(title)
            .inner_size(1791.0, 1291.0)
            .min_inner_size(320.0, 480.0)
            .resizable(true)
            .on_web_resource_request(move |req, resp| follow_serve(&marker, &req, resp));
          // centring and fitting to the screen exist on a desktop only; the phone build has to
          // compile this block even though its window comes from the config
          #[cfg(desktop)]
          let win = win.center().prevent_overflow();
          win.build()?;
        }
      }
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .invoke_handler(tauri::generate_handler![
      ce_default_dir,
      ce_stamp,
      ce_read,
      sync::sync_start,
      sync::sync_stop,
      sync::sync_status,
      sync::sync_snapshot,
      sync::sync_page,
      vault::vault_dir,
      vault::vault_write,
      vault::vault_list,
      vault::vault_read,
      vault::state_write,
      vault::state_read,
      follow_get,
      follow_set,
      follow_default,
      app_identifier,
      board_read,
      board_write
    ])
    .run(tauri::generate_context!())
    .expect("error while running tauri application");
}
