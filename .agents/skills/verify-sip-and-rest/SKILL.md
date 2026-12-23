---
name: verify-sip-and-rest
description: "Verify TOONHUB Sip & Rest (Windows Electron desktop app with #main, #toast, #overlay, and #pet windows plus local JSON persistence) by launching an isolated instance, driving real UI interactions over CDP, and capturing durable proof artifacts. Reach for this skill whenever you change Electron main/preload/store code, shared event/schedule logic, or React UI views and need behavioral proof."
---

# Verify TOONHUB Sip & Rest

Drive the real production-built Windows Electron desktop app (`TOONHUB Sip & Rest`) through its actual user interface (`#main`, `#toast`, `#overlay`, `#pet` BrowserWindows) and verify on-disk persistence (`sip-and-rest-data.json`) in an isolated session that never collides with a user's running tray instance.

Read the maintained feature map in [`features/README.md`](./features/README.md) before driving a feature.

## Surface & Isolation

- **Primary surface:** Windows Electron 33 desktop application (`dist-electron/main.cjs`, `dist-electron/preload.cjs`, `dist/index.html`) serving hash-routed windows:
  - `#main` — main companion window (`今日陪伴`, `提醒事件`, `健康看板`, `设置`)
  - `#toast` — frameless always-on-top reminder/pre-alert/goal-reached popup window
  - `#overlay` — fullscreen rest/focus overlay window (supports strict non-skippable mode; secondary monitors load read-only `#overlay-mirror` when `overlayScope` is `all`)
  - `#pet` — frameless transparent click-through desktop pet companion window (created on demand when `settings.pet.enabled` is true, hidden during `#overlay`, destroyed when disabled)
- **Secondary surfaces:** Windows system tray menu (`Tray`), `#pet` native right-click menu (`Menu.popup`), `sip-asset://character/...` custom character images, and local JSON persistence (`sip-and-rest-data.json`, `schemaVersion: 3`).
- **Side-by-side isolation:** `electron/main.ts` calls `app.requestSingleInstanceLock()`, which locks on Chromium's `userData` directory (unpackaged runs without `--user-data-dir` default to `%APPDATA%\toonhub-sip-and-rest-dev`, while packaged runs use `%APPDATA%\toonhub-sip-and-rest`). Passing `--user-data-dir=<disposable-dir>` and a dedicated `--remote-debugging-port=<port>` gives each verification run its own single-instance lock and its own `sip-and-rest-data.json`. It will **never** touch either `%APPDATA%` profile or an already-running user instance.
- **Refuse double-driving:** Never attach to an Electron process that was not started by your current verification run's `launch` command.

## Launch

Always rebuild first whenever `src/`, `electron/`, or `shared/` has changed — Electron main process code does not hot-reload, and the verification harness runs the production bundle (`dist/` + `dist-electron/`).

```powershell
npm run build
$launch = node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs launch | ConvertFrom-Json
$SESSION = $launch.sessionPath
$EVIDENCE = $launch.evidenceDir
```

- **What `launch` does:**
  1. Verifies `dist/index.html`, `dist-electron/main.cjs`, and `dist-electron/preload.cjs` exist.
  2. Allocates a free localhost CDP port and creates a disposable profile at `%TEMP%\verify-sip-and-rest\sessions\<run-id>\user-data`.
  3. Optionally copies `--seed <path-to-json>` into `user-data\sip-and-rest-data.json` **before** Electron starts (use this to test v1/v2-to-v3 migration or pre-populated dashboard history).
  4. Spawns `node_modules\electron\dist\electron.exe . --remote-debugging-port=<port> --user-data-dir=<userDataDir>`.
  5. Waits up to 20 s for **usable readiness** (not just an open TCP port): `#main` is attached, `window.sipApi.getState()` resolves with at least the two built-in events (`builtin-water`, `builtin-break`), and the React navigation bar (`今日陪伴`, `提醒事件`) is rendered.
  - Note: Some automated Windows shell runners terminate detached child processes when a command exits. If `doctor` reports `pidAlive: false` in the next command, run `launch` → `doctor` → drive → `cleanup` inside a single PowerShell script invocation (`try { ... } finally { node $CTL cleanup --session $SESSION }`).

## Doctor

Run this read-only check right after `launch`, and first whenever anything looks unexpected during a drive:

```powershell
node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs doctor --session $SESSION
```

`doctor` exits `0` only if all of the following pass:
- The exact PID recorded in `$SESSION` is alive.
- `userDataDir` is inside `%TEMP%\verify-sip-and-rest\sessions\` (never `%APPDATA%`).
- The CDP endpoint at `127.0.0.1:<port>/json/list` responds and `#main` points to **this repository's** `dist/index.html`.
- `window.sipApi.getState()` responds and returns live runtime metrics (`eventsCount`, `logsCount`, `paused`, `activeToastEventId`, `overlayActive`).
- Reports `staleBuild: true` if `dist/` or `dist-electron/` was rebuilt after this instance launched (in which case clean up and relaunch).

## Drive

Drive the app through real user-facing UI controls using `sip-ctl.mjs`. Prefer visible text labels, button titles, form `<label>` text, and scoped `--within` containers over fragile CSS or pixel coordinates.

Common real handles from this repo:

- **Top navigation tabs (`#main`):**
  - `click --session $SESSION --role button --name "今日陪伴"`
  - `click --session $SESSION --role button --name "提醒事件"`
  - `click --session $SESSION --role button --name "健康看板"`
  - `click --session $SESSION --role button --name "设置"`
- **Home companion (`今日陪伴`):**
  - Primary check-in CTA (for focused water event): `click --session $SESSION --role button --name "喝了一杯 +1"`
  - Undo last check-in today: `click --session $SESSION --role button --name "撤销"`
  - Global pause/resume: `click --session $SESSION --role button --name "暂停全部"` / `--name "已手动暂停"` (shows dynamic `state.pauseLabel` and is disabled for system/DND-only pauses)
  - Focus a dock card: `click --session $SESSION --text "护眼休息"`
  - Quick action inside a specific dock card: `click --session $SESSION --within "喝水提醒" --text "+1" --exact`
- **Reminder events workshop (`提醒事件`):**
  - Open blank modal: `click --session $SESSION --role button --name "新建提醒事件"`
  - Open preset template modal: `click --session $SESSION --text "起身拉伸"`
  - Fill modal fields by `<label>`: `fill --session $SESSION --label "事件名称" --value "午后伸展"`
  - Save modal: `click --session $SESSION --role button --name "创建提醒事件"` (or `"保存更改"` when editing)
  - Card-scoped actions: `click --session $SESSION --within "喝水提醒" --text "预览"`, `--text "编辑"`, `--title "恢复内置事件默认设置"`, or `--title "删除自定义事件"` (two-click confirm)
- **Toast (`#toast`), Overlay (`#overlay`) & Desktop Pet (`#pet`) windows:**
  - Wait for secondary window: `wait --session $SESSION --window toast`, `--window overlay`, `--window pet`, or `--window-gone pet`
  - Act inside `#toast`: `click --session $SESSION --target toast --role button --name "喝了一杯 +1"`, `--role button --name "+1 杯"`, `--role button --name "今日停止"`, `--title "忽略本次提醒"`, or `--text "5分钟后"`
  - Act inside `#overlay`: `click --session $SESSION --target overlay --role button --name "跳过本次"` or `--text "推迟 5 分钟"`
  - Act inside `#pet`: `click --session $SESSION --target pet --role button --name "轻桌宠"` (triggers click bubble + 220 ms hover capsule), `--title "喝水提醒"` (quick check-in), or `--title "护眼休息"` (quick timed overlay)
- **Read-only state & disk inspection:**
  - `inspect-state --session $SESSION --out "$EVIDENCE\state.json"`

## Evidence

- **Location:** `%TEMP%\verify-sip-and-rest\evidence\<run-id>\<feature>\` (returned as `$launch.evidenceDir`). This directory sits outside the scratch `sessions/` folder so `cleanup` never deletes proof artifacts, and outside the git repo so working trees stay clean.
- **Proof standards:**
  1. **Exercise the real user path:** Click buttons and fill inputs in the rendered Electron windows. Never mutate state via `window.sipApi.*` directly to fake a feature passing (only use `inspect-state` for read-only verification).
  2. **Capture action AND resulting state:** Save a before/after snapshot (`snapshot --out ...`) or state dump alongside PNG screenshots (`screenshot --out ...`) of each involved window (`#main`, `#toast`, `#overlay`).
  3. **Verify persistence side effects:** After any mutation (check-in, event create/edit/delete, settings change, v1 migration), run `inspect-state --out ...` and verify the change was written to `sip-and-rest-data.json` on disk — not only updated in React memory.
  4. **Honest boundaries:**
     - Native OS file dialogs (`导出 JSON 备份` → `dialog.showSaveDialog`, custom character pose import → `dialog.showOpenDialog`), Windows system tray context menu clicks, `#pet` native right-click menu (`Menu.popup`), and OS-cursor-driven `#pet` drag repositioning (`screen.getCursorScreenPoint()`) cannot be driven via CDP; report them as unverified by CDP rather than claiming coverage via another path.
     - Unpackaged local runs always have `app.isPackaged === false`, so `检查更新` deterministically returns the local-dev info message without hitting GitHub Releases. Verify that exact message, and do not claim live GitHub auto-update installation was tested.
     - `开机自动启动` writes a Windows Registry Run entry (`app.setLoginItemSettings`). Avoid leaving it enabled; if exercised, toggle it back OFF before cleanup.
     - `跟随 Windows 系统勿扰` spawns a persistent hidden `powershell.exe` worker polling Windows Focus Assist every 20 s while enabled; toggle it back OFF before cleanup.

## Cleanup

Always run `cleanup` when finished — and after any failed attempt — so Electron processes and temp profiles are never stranded:

```powershell
node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs cleanup --session $SESSION
```

- **Rules:**
  - Kills **only** the exact PID tree stored in `$SESSION` (`taskkill /PID <pid> /T /F`). **Never** run `taskkill /IM electron.exe` or `Stop-Process -Name electron`, which would kill the user's own running app or other worktrees.
  - Deletes `%TEMP%\verify-sip-and-rest\sessions\<run-id>\` (`user-data` + `session.json`).
  - **Preserves** `%TEMP%\verify-sip-and-rest\evidence\<run-id>\` and prints `evidencePreserved: true`. Confirm your proof files still exist in `$EVIDENCE` after cleanup.

## Helpers

All driving is performed by [`scripts/sip-ctl.mjs`](./scripts/sip-ctl.mjs) (zero npm dependencies; uses Node >= 22 native `fetch` and `WebSocket`):

| Command | Invocation | Purpose |
| :--- | :--- | :--- |
| `launch` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs launch [--run-id <id>] [--port <n>] [--seed <json>] [--session <file>]` | Start isolated Electron instance, wait for usable UI + `sipApi`, emit session JSON |
| `doctor` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs doctor --session <file>` | Read-only check: PID, isolated userData, repo build match, staleBuild, `sipApi`, targets |
| `targets` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs targets --session <file>` | List currently open Electron windows (`main`, `toast`, `overlay`, `pet`) |
| `snapshot` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs snapshot --session <file> [--target main\|toast\|overlay\|pet] [--out <file>]` | Capture CDP accessibility tree + visible text |
| `screenshot` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs screenshot --session <file> [--target main\|toast\|overlay\|pet] --out <file>` | Capture PNG screenshot of the target window |
| `click` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs click --session <file> [--target ...] (--text \| --title \| --role + --name \| --selector) [--within <text>] [--exact] [--index <n>]` | Click a visible element with real CDP mouse events (handles `sr-only` switches via `<label>`) |
| `fill` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs fill --session <file> [--target ...] (--label \| --placeholder \| --selector) --value <str> [--index <n>]` | Set input/textarea/select value (matches option value or label for `<select>`) and fire React `input`/`change` events |
| `press` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs press --session <file> [--target ...] --key <KeyName>` | Dispatch keyboard event (`Enter`, `Escape`, `Tab`, `Space`) |
| `wait` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs wait --session <file> [--target ...] (--text <str> \| --gone <str> \| --window toast\|overlay\|pet \| --window-gone pet) [--timeout <ms>]` | Poll cleanly for text/window readiness or close without fixed sleeps |
| `inspect-state` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs inspect-state --session <file> [--out <file>]` | Read-only dump of live `RuntimeState` and on-disk `sip-and-rest-data.json` (+ `migrationBackups` / `migrationBackupExists` / `v1BackupExists`) |
| `cleanup` | `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs cleanup --session <file>` | Terminate only spawned PID tree, delete scratch profile, keep evidence intact |
