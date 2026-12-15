# Toast Popup & Fullscreen Overlay Reminders

Toast (`#toast`) and Fullscreen Overlay (`#overlay`) are the secondary Electron windows that deliver reminders: `#toast` floats non-intrusively at the bottom-right with check-in, start, complete, snooze, and dismiss actions; `#overlay` takes over fullscreen with a live countdown, snooze/skip buttons, or a strict non-skippable mode with the emergency escape shortcut `Ctrl+Shift+Alt+E`.

## Sub-features

- `toast-preview-checkin` opens `#toast` for a check-in event (`喝水提醒`), displays the 3D figurine and prompt, records `+1` when clicked, and closes the toast.
- `toast-snooze-dismiss` snoozes a toast (updating countdown to `推迟中` / snooze duration) or dismisses it (recording a `skipped` log for timed events).
- `toast-timed-actions` shows `开始休息`, `已完成`, and `5分钟后` on a timed event toast (`护眼休息`) and resolves appropriately.
- `overlay-open-and-skip` opens `#overlay` for a timed event, displays the live countdown (`MM:SS`), and exits cleanly via `跳过本次` (recording a `skipped` log) or `推迟 5 分钟`.
- `overlay-strict-mode` hides skip and snooze buttons when an overlay + timed event has `严格不可跳过模式` enabled and shows the `Ctrl + Shift + Alt + E` escape hint.

## How to get to it (user POV)

- Click `预览` on any event card in `提醒事件` (opens `#toast` for `轻弹窗` events, or `#overlay` for `全屏遮罩` events).
- Click `开始休息` (or `+开始` on any timed event dock card) in `今日陪伴` to immediately open `#overlay`.
- Wait for an interval or daily fixed-time schedule to fire automatically (or start Electron with `--test-water` / `--test-break` CLI flags).

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- `node $CTL doctor --session $SESSION` reports `healthy: true`.

- **Preview check-in toast (`#toast`).** Go to `提醒事件` and click `预览` on `喝水提醒`:
  - `node $CTL click --session $SESSION --role button --name "提醒事件"`
  - `node $CTL click --session $SESSION --within "喝水提醒" --text "预览"`
  - `node $CTL wait --session $SESSION --window toast`
  - `node $CTL targets --session $SESSION` lists both `main` and `toast`.
- **Capture open toast and check in.** Capture `#toast` before resolving, then click `喝了一杯 +1`:
  - `node $CTL snapshot --session $SESSION --target toast --out "$EVIDENCE\toast-and-overlay\01-toast-water.aria.txt"`
  - `node $CTL screenshot --session $SESSION --target toast --out "$EVIDENCE\toast-and-overlay\01-toast-water.png"`
  - `node $CTL click --session $SESSION --target toast --role button --name "喝了一杯 +1"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\toast-and-overlay\02-after-toast-checkin.state.json"`
  `liveState.activeToast` becomes `null` and `diskData.eventLogs` has `1` completed `builtin-water` log.
- **Preview timed toast and test snooze.** Click `预览` on `护眼休息`, then click `5分钟后` inside `#toast`:
  - `node $CTL click --session $SESSION --within "护眼休息" --text "预览"`
  - `node $CTL wait --session $SESSION --target toast --text "开始休息"`
  - `node $CTL click --session $SESSION --target toast --text "5分钟后"`
  `liveState.activeToast` becomes `null` and `builtin-break` remaining time resets to ~300 seconds.
- **Open fullscreen overlay (`#overlay`) and skip.** Switch to `今日陪伴`, click `开始` on `护眼休息`, capture `#overlay`, and click `跳过本次`:
  - `node $CTL click --session $SESSION --role button --name "今日陪伴"`
  - `node $CTL click --session $SESSION --within "护眼休息" --text "开始" --exact`
  - `node $CTL wait --session $SESSION --window overlay`
  - `node $CTL wait --session $SESSION --target overlay --text "护眼休息"`
  - `node $CTL snapshot --session $SESSION --target overlay --out "$EVIDENCE\toast-and-overlay\03-overlay-break.aria.txt"`
  - `node $CTL screenshot --session $SESSION --target overlay --out "$EVIDENCE\toast-and-overlay\03-overlay-break.png"`
  - `node $CTL click --session $SESSION --target overlay --role button --name "跳过本次"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\toast-and-overlay\04-after-overlay-skip.state.json"`
  `liveState.overlay.active` becomes `false` and `diskData.eventLogs` appends a `skipped` log for `builtin-break`.
- **Verify strict overlay UI (optional isolated check).** In `提醒事件`, edit `护眼休息` → choose `全屏遮罩提醒` → check `严格不可跳过模式（泡泡队长督导）` → `保存更改` → click `预览` → `wait --window overlay` → verify snapshot contains `严格不可跳过` and `Ctrl + Shift + Alt + E`, and does NOT contain `跳过本次` or `推迟`. Immediately exit the test session via `cleanup` (which terminates the spawned PID cleanly) if you do not send the global OS hotkey.

## Gotchas

- Once `#toast` or `#overlay` has been opened once in a session, closing it **hides** the BrowserWindow (`hide()`) instead of destroying it, so `targets` continues listing `toast` or `overlay` even when hidden! Always confirm active visibility via `inspect-state` (`liveState.activeToast !== null` or `liveState.overlay.active === true`), not merely target presence.
- Opening a strict-mode fullscreen overlay sets `closable: false` and `alwaysOnTop: true` (`screen-saver` level). CDP `press` only sends keys to the focused webContents, not Electron's OS-level `globalShortcut` (`Ctrl+Shift+Alt+E`). Either press `Ctrl+Shift+Alt+E` physically on the desktop or run `sip-ctl.mjs cleanup --session $SESSION` to terminate the isolated process.
- When `visual.characterId` is `auto`, each trigger rolls a random character different from the previous roll; assert the event name/prompt and valid character badge rather than assuming a fixed character name.
