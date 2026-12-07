# Released versions

One self-contained HTML file per released version. Open any of them in a browser
and that version runs — no build step, no checkout needed.

Your saved data is shared across versions (same browser storage), so opening an
old build shows your current character and Scroll. It is a copy of the *app*, not
a copy of your data — for that, use ⇓ Backup in Settings.

| File | Released |
|---|---|
| `Mortimeter-v2.1.1.html` | 6 Dec 2026. Mortimeter 1.1.1 (2.1.1 underneath): fireworks and confetti for the big quests, In and out on Coffer's Bank tab, debug mode by key combo. Refreshed 7 Dec under the same number: four whole-app looks (Rose Window, Save Point, Dungeon, Great Hall) |
| `Mortimeter-v2.1.html` | 29 Nov 2026. Mortimeter 1.1 (2.1 underneath): the Widget workshop, five heatmap views and More graphs on Scroll, the Debrief as a ledger with Up next, the Pace widget, Sheet and Crest looks for Home's Skills pane, Mortimer changing things when asked |
| `Mortimeter-v2.0.html` | 20 Nov 2026. Mortimeter 1.0 (2.0 underneath): the new name, the Terminal look, the console, Coffer, Skills and Upgrades, the launch screen and tour, Settings as a rail |
| `OSRS-Buddy-v1.7.html` | 24 Sep 2026 — RuneLite auto-sync, Achievements, The Map, XP counted on the right day |
| `OSRS-Buddy-v1.6.html` | 13 Sep 2026 — Setup walkthrough, RuneLite Character Export import |
| `OSRS-Buddy-v1.5.html` | 13 Sep 2026 — the Scroll upgraded, Trophy cabinet, quest board and route |
| `OSRS-Buddy-v1.4.html` | 9 Sep 2026 — Gielinor Survivors, boss drop checklists, heatmap skill focus |
| `OSRS-Buddy-v1.3.3.html` | 12 Aug 2026 — cleanup: to-dos, nav sections, dark themes |
| `OSRS-Buddy-v1.3.2.html` | 12 Aug 2026 — rhythm game stability |
| `OSRS-Buddy-v1.3.1.html` | 12 Aug 2026 — Home layout fix |
| `OSRS-Buddy-v1.3.html` | 8 Aug 2026 — auto-milestones, Recap, Dance Dance RuneScape |
| `OSRS-Buddy-v1.2.html` | 7 Aug 2026 — automatic backups, wider planner, High Alch |
| `OSRS-Buddy-v1.1.html` | 7 Aug 2026 — profiles, quest reward detail |
| `OSRS-Buddy-v1.0.html` | 6 Aug 2026 — quest planner, renumbered 1.0 |
| `OSRS-Buddy-v0.7.html` | 31 Jul 2026 — Wise Old Bud, skill-based Scroll |

Each is also a git tag (`git show v1.1:OSRS-Buddy.html`) and a
[GitHub release](../../releases) with its Windows installer.

Versions before v0.7 predate the current repository and exist only as local
snapshots on the author's machine.

## Adding one

After promoting dev to stable and bumping the version:

```bash
cp OSRS-Buddy.html releases/Mortimeter-v<version>.html
```

Commit it with the release, then tag: `git tag v<version> && git push --tags`.
