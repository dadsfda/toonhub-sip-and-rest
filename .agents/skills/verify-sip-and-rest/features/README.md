# TOONHUB Sip & Rest verification map

This directory is the maintained source for verifying the user-facing behavior of TOONHUB Sip & Rest. Read this index before driving the app, then follow the matching feature file as the recipe.

## Baseline preconditions

- Run `npm run build` so `dist/index.html`, `dist-electron/main.cjs`, and `dist-electron/preload.cjs` match the current checkout.
- Launch an isolated Electron instance via `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs launch` (which creates a fresh disposable `user-data` directory under `%TEMP%\verify-sip-and-rest\sessions\<run-id>\` and a durable evidence directory under `%TEMP%\verify-sip-and-rest\evidence\<run-id>\`).
- Unless a feature's preconditions specify `--seed`, start from an empty `user-data` directory so the app initializes with the two built-in events (`喝水提醒` and `护眼休息`), `0` event logs, `paused: false`, and `minimizeToTray: true`.
- Run `node .agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs doctor --session $SESSION` and confirm `healthy: true`, `userDataIsolated: true`, `mainMatchesRepoBuild: true`, and `staleBuild: false`.
- Never drive an Electron instance that was not started by this verification run.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions explicitly call for seeded data or a restart.
- Set `$CTL = ".agents/skills/verify-sip-and-rest/scripts/sip-ctl.mjs"` in your shell before running recipe commands, or expand the full path literally.
- Prefer accessible roles/names (`--role button --name "..."`), visible labels (`--label "..."`), button titles (`--title "..."`), and scoped containers (`--within "..."`) over CSS selectors or coordinates.
- Wait on observable UI state or window targets using `wait` (`--text`, `--gone`, `--window`), not fixed sleeps.
- Always run `cleanup --session $SESSION` when finished or after any failure. Cleanup deletes the scratch profile and never removes proof artifacts in `$EVIDENCE`.

## Proof and skip reporting

- Capture both the user action and the resulting state, not only the final screen.
- UI proof includes an accessibility snapshot (`snapshot --out ...`) and a PNG screenshot (`screenshot --out ...`) with the app identity (`TOONHUB` / channel badge / event name) visible.
- Multi-window proof (`#toast`, `#overlay`, `#pet`) captures the secondary window target (`--target toast`, `--target overlay`, or `--target pet`) while open AND the updated `#main` state after the action resolves.
- Persistence proof includes `inspect-state --out ...` confirming both live `RuntimeState` and on-disk `sip-and-rest-data.json` contain the expected records.
- Record the feature ID and entry point used with every artifact folder (for example, `$EVIDENCE\home-checkin\`).
- Report an unreachable path (such as native OS `dialog.showSaveDialog` or Windows system tray menu clicks) with the attempted boundary and unmet precondition. Never report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order:

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with sip-ctl` starts with `Preconditions:` and uses labeled bullets pairing each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

Keep implementation internals out of the map. Name only user paths, stable handles, required state, commands, and observable proof.

## Features

- [Home Companion & Quick Check-in](./home-checkin.md) covers `今日陪伴` focused-event switching, pose images & 4.5s celebration feedback, urgent (`即将到点`) highlights, `+1` check-in from Hero CTA and dock cards, daily-goal auto-stop (`今日已达标 · 已停止`) and temporary `+1`/`+2` goal boost, undo, timer reset, global pause/resume (`已手动暂停` / dynamic `pauseLabel`), work-hours/idle indicators, and disk persistence.
- [Reminder Events Workshop](./custom-events.md) covers `提醒事件` blank & preset creation, interval and daily schedules, check-in vs timed modes, `snoozeLimit` & `previewSeconds`, per-event built-in/custom character selection or `auto`, card `预览`, editing, reordering, pinning, enable toggle, custom deletion, built-in reset protection, and temporary-goal/stopped card indicators.
- [Toast Popup & Fullscreen Overlay Reminders](./toast-and-overlay.md) covers `#toast` (active, pre-alert `preview`, `goalReached` prompt with `+1`/`+2`/`今日停止`, and 700 ms `feedback` phases), `#toast` anti-overlap with `#pet`, `#overlay` (timed & non-timed) and `#overlay-mirror`, check-in/start/complete/snooze/dismiss actions, `snoozeLimit`, strict fullscreen mode, and toast queue resolution.
- [Desktop Pet Companion Mode](./desktop-pet.md) covers `#pet` transparent companion window lifecycle (on-demand creation & destroy on disable), `设置` → `轻桌宠常驻模式` configuration (character, size, always-on-top, reset position), click speech bubble, 220 ms hover quick-action capsule (check-in with goal toast & quick timed start), overlay auto-hide/restore, and explicit CDP boundaries for native right-click menu and OS-cursor drag.
- [Health Data Dashboard](./health-dashboard.md) covers `健康看板` 7-day/30-day range toggle, overview vs single-event filtering, KPI cards (including same-day `dailyGoalOverrides` indicators), breakdown click-through, `里程碑徽章` (5 global derived badges), and timeline log deletion with override reconciliation.
- [Settings, Persistence & Migrations](./settings-and-persistence.md) covers `设置` smart-reminder/work-hours/desktop-pet/custom-character/tray sections, two-step clear history (`eventLogs` + `dailyGoalOverrides`), local dev update check, restart persistence, fail-closed startup guard, and automatic v1/v2-to-v3 data migration with capped backup retention (5 backups).
