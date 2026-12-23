# Toast Popup & Fullscreen Overlay Reminders

Toast (`#toast`) and Fullscreen Overlay (`#overlay`, plus read-only secondary-monitor `#overlay-mirror`) are the secondary Electron windows that deliver reminders: `#toast` floats non-intrusively on the configured display (`primary` / `cursor` / `display`, shifting around a visible `#pet` window to avoid overlap) with active reminder, pre-alert `preview`, `goalReached` prompt, and 700 ms `feedback` states; `#overlay` takes over fullscreen (auto-hiding `#pet` until dismissed) with a live countdown (or `TIME UP!` for non-timed events), snooze/skip/dismiss buttons, or a strict non-skippable mode with the emergency escape shortcut `Ctrl+Shift+Alt+E`.

## Sub-features

- `toast-preview-checkin` opens `#toast` for a check-in event (`喝水提醒`), displays the character pose and prompt (`今日已完成 N / M 杯`), records `+1` when clicked, shows a 700 ms `feedback` view (`role="status"` with randomized completion quote) when below daily goal, and then hides the toast.
- `toast-goal-reached` keeps `#toast` open (`activeToast.goalReached === true`) when a check-in/timed completion hits `effectiveDailyGoal` (from `#toast`, `#overlay`, tray, or `#pet`), showing `今日目标已达成！` (`已完成 N/M <unit>，今日提醒已停止` or `已达每日上限 ...`) with `+1 <unit>` (`add_goal_1`, extends today's goal and shows 700 ms feedback `今日目标已增至 X <unit>`), `+2 <unit>` (`add_goal_2`), and `今日停止` (`dismiss`, closes immediately without `skipped` log).
- `toast-snooze-dismiss` snoozes a toast (for `interval` events resets `remainingSec` to `snoozeMinutes * 60` without `推迟中`; for `daily` events sets `snoozedUntil` and shows `推迟中`) or dismisses it (recording a `skipped` log only for timed events), respecting `snoozeLimit`.
- `toast-timed-actions` shows `开始休息`, `已完成`, and `5分钟后` (when `canSnooze`) on a timed event toast (`护眼休息`) and resolves appropriately.
- `toast-prealert-preview` displays the pre-alert countdown (`还有 N 秒进入全屏休息`, `立即休息`, `推迟 N 分钟`) for `interval` + `overlay` + `timed` events with `previewSeconds > 0`.
- `overlay-open-and-skip` opens `#overlay` for a timed event (`MM:SS`, `跳过本次` logs `skipped`, `推迟 N 分钟` when `canSnooze`) or a non-timed event (`TIME UP!`, primary action, `推迟 N 分钟` when `canSnooze`, `忽略关闭` without `skipped` log). Multi-monitor `overlayScope: 'all'` opens read-only `#overlay-mirror` on secondary screens.
- `overlay-strict-mode` hides skip and snooze buttons when an overlay + timed event has `严格不可跳过模式` enabled and shows `已开启严格模式，倒计时归零后自动解除遮罩` plus the `Ctrl + Shift + Alt + E` escape hint.

## How to get to it (user POV)

- Click `预览` on any event card in `提醒事件` (opens `#toast` for `轻弹窗` events, or `#overlay` for `全屏遮罩` events).
- Click `开始休息` (or `开始` on any timed event dock card) in `今日陪伴` to immediately open `#overlay`.
- Wait for an interval or daily fixed-time schedule to fire automatically (or start Electron with `--test-water` / `--test-break` CLI flags — note these pass `manual = false` and are suppressed when paused or DND is active, unlike `预览` / `开始` which bypass user pause and DND).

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
  - (Optional) capture the transient ~700 ms feedback state (renders a randomized completion quote inside `role="status"` while hiding `今日已完成 N / M 杯`) immediately before it auto-hides, then wait ~900 ms before inspecting idle state.
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\toast-and-overlay\02-after-toast-checkin.state.json"`
  `liveState.activeToast` becomes `null` and `diskData.eventLogs` has `1` completed `builtin-water` log.
- **Verify `goalReached` toast & `+1` boost (optional or when goal is set to 2).** When a `#toast` completion hits `effectiveDailyGoal` (e.g., edit `喝水提醒` `dailyGoal` to `2`, trigger `预览` and click `喝了一杯 +1` for the 2nd cup):
  - `#toast` remains open with `今日目标已达成！`, `+1 杯`, `+2 杯`, and `今日停止` (`liveState.activeToast.goalReached === true`).
  - Click `+1 杯` (`node $CTL click --session $SESSION --target toast --role button --name "+1 杯"`) to verify `今日目标已增至 3 杯` feedback and `diskData.dailyGoalOverrides["builtin-water"].extraGoal === 1`, or click `今日停止` to dismiss immediately.
- **Preview timed toast and test snooze.** Click `预览` on `护眼休息`, then click `5分钟后` inside `#toast`:
  - `node $CTL click --session $SESSION --within "护眼休息" --text "预览"`
  - `node $CTL wait --session $SESSION --target toast --text "开始休息"`
  - `node $CTL click --session $SESSION --target toast --text "5分钟后"`
  `liveState.activeToast` becomes `null` and `liveState.eventRuntime["builtin-break"].remainingSec` resets to `<= 300` (with `snoozedUntil: null`, no `推迟中` label for interval events).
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

- Once `#toast` or `#overlay` has been opened once in a session, closing it **hides** the BrowserWindow (`hide()`) instead of destroying it, so `targets` continues listing `toast` or `overlay` even when hidden! Always confirm active visibility via `inspect-state` (`liveState.activeToast !== null`, `liveState.preview !== null`, `liveState.feedback !== null`, or `liveState.overlay.active === true`), not merely target presence.
- `#toast` has no auto-dismiss timer while waiting for user action. After resolving a normal reminder (when the FIFO queue is empty and not paused), it stays open for **700 ms** showing the `feedback` reaction pose and quote before hiding — **unless** the completion reached `effectiveDailyGoal`, in which case it stays open in the `goalReached` prompt (`今日目标已达成！`) until `+1`/`+2` or `今日停止` is clicked.
- When `presentation.snoozeLimit` (`1` / `2` / `3`) is exhausted for the current reminder round, `canSnooze` becomes `false` and the snooze button is hidden across `preview`, `toast`, and non-strict `overlay`. Even when `snoozeLimit` is `null` (unlimited), pre-alert `preview` snoozing is still capped at 1x per round, and snoozing for `<= previewSeconds` suppresses a repeat pre-alert.
- When a `#pet` window is visible on the target display, `#toast` automatically shifts around it (`above → left → below → right`, 12 px gap) and `#overlay` hides `#pet` until closed.
- Opening a strict-mode fullscreen overlay sets `closable: false` and `alwaysOnTop: true` (`screen-saver` level). CDP `press` only sends keys to the focused webContents, not Electron's OS-level `globalShortcut` (`Ctrl+Shift+Alt+E`). Either press `Ctrl+Shift+Alt+E` physically on the desktop or run `sip-ctl.mjs cleanup --session $SESSION` to terminate the isolated process.
- When `visual.characterId` is `auto`, each trigger rolls a random character different from the previous roll across the 4 built-ins plus any custom characters with `includeInAuto: true`; assert the event name/prompt and valid character badge rather than assuming a fixed character name.
