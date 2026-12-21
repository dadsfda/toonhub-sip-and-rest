# Home Companion & Quick Check-in

Home Companion (`今日陪伴`) is the default landing view showing the active companion character (built-in or user-imported custom character with pose switching and 4.5s celebration feedback), countdown dock cards for all enabled reminder events (plus a trailing `管理事件` shortcut card), urgent (`即将到点`) highlights, quick check-in/start actions, undo for today's check-ins, interval timer reset, and global pause/resume.

## Sub-features

- `home-checkin-cta` records a `+1` check-in from the focused Hero primary button and reveals the `撤销` undo button.
- `home-checkin-dock` records a `+1` check-in from an event's bottom dock card without changing focus.
- `home-undo` removes the latest check-in logged today for the focused event and hides `撤销` when today's count returns to `0`.
- `home-focus-switch` switches the focused Hero event and updates the primary CTA and companion character stage.
- `home-reset-timer` resets an interval event's countdown back to its full configured interval.
- `home-pause-toggle` pauses and resumes all reminder countdowns globally (`已手动暂停`, or dynamic `pauseLabel` for timed tray/lock/sleep/DND pauses).
- `home-status-indicators` displays pose transitions (`idle` / `resting` / `drinking` / `celebrate`), 4.5s celebration quotes (`DONE +1!` / `GOAL DONE!`), `即将到点` urgent alerts (`<= 30s`), `离席中，返回后重新计时`, and `非工作时段，已冻结` states.

## How to get to it (user POV)

- Open the app (lands on `今日陪伴` by default) or click `今日陪伴` in the top navigation bar.
- Click the right-bottom primary action button (`喝了一杯 +1` when `喝水提醒` is focused) or the `+1` / `开始` button inside any bottom dock card.
- Click `撤销` beside the primary action button once today's count is greater than `0`.
- Click any dock card body to make that event the focused Hero event.
- Click the circular reset button (`重置计时`) inside an interval event's dock card.
- Click `暂停全部` / `已手动暂停` in the top-right status bar (or via the system tray pause submenu for timed pauses — note tray clicks are outside CDP).
- Click the trailing `管理事件` dock card (`共 N 项`) to jump to `提醒事件`, or click the pulsing `即将到点 · <name>` badge when another enabled event is within 30 seconds of firing.

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- `node $CTL doctor --session $SESSION` reports `healthy: true`, `eventsCount: 2`, `logsCount: 0`, `paused: false`.

- **Capture baseline.** Snapshot and screenshot the initial home stage. Run `node $CTL snapshot --session $SESSION --out "$EVIDENCE\home-checkin\01-before.aria.txt"` and `node $CTL screenshot --session $SESSION --out "$EVIDENCE\home-checkin\01-before.png"`. The `喝水提醒` dock card reads `0/8 杯`, the primary button reads `喝了一杯 +1`, and no `撤销` button is visible.
- **Check in via Hero CTA.** Click the primary CTA. Run `node $CTL click --session $SESSION --role button --name "喝了一杯 +1"` and `node $CTL wait --session $SESSION --text "1/8 杯"`. The `喝水提醒` dock card updates to `1/8 杯`, and the `撤销` button appears beside `喝了一杯 +1`.
- **Check in via dock card.** Click `+1` inside the `喝水提醒` dock card. Run `node $CTL click --session $SESSION --within "喝水提醒" --text "+1" --exact` and `node $CTL wait --session $SESSION --text "2/8 杯"`. The count increments to `2/8 杯`.
- **Verify disk persistence.** Run `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\home-checkin\02-after-checkin.state.json"`. Both `liveState.eventLogs` and `diskData.eventLogs` contain `2` completed `builtin-water` records for today.
- **Undo one check-in.** Click `撤销`. Run `node $CTL click --session $SESSION --role button --name "撤销"` and `node $CTL wait --session $SESSION --text "1/8 杯"`. The count returns to `1/8 杯` and on-disk `eventLogs` shrinks to `1`.
- **Switch focused event.** Click the `护眼休息` dock card. Run `node $CTL click --session $SESSION --text "护眼休息"` and `node $CTL wait --session $SESSION --text "开始休息"`. The primary CTA changes from `喝了一杯 +1` to `开始休息` and the streak badge updates to `护眼休息 连续 0 天`.
- **Reset interval timer.** Click `重置计时` on `喝水提醒`. Run `node $CTL click --session $SESSION --within "喝水提醒" --title "重置计时"`. The `喝水提醒` countdown resets back to `45:00` (or `44:59` on the next tick).
- **Toggle global pause.** Click `暂停全部`. Run `node $CTL click --session $SESSION --role button --name "暂停全部"` and `node $CTL wait --session $SESSION --text "已手动暂停"`. The button updates to `已手动暂停` and the stage shows `PAUSED` with `resting` pose (keeping the focused event's character); click `已手动暂停` (`node $CTL click --session $SESSION --role button --name "已手动暂停"`) and `node $CTL wait --session $SESSION --text "暂停全部"` to resume.
- **Proof.** Capture the final home state and inspect persistence. Run `node $CTL snapshot --session $SESSION --out "$EVIDENCE\home-checkin\03-final.aria.txt"`, `node $CTL screenshot --session $SESSION --out "$EVIDENCE\home-checkin\03-final.png"`, and `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\home-checkin\03-final.state.json"`.

## Gotchas

- `撤销` only appears when the focused event has `completion.mode === 'check_in'` AND today's completed count is `>= 1`.
- Checking in on an interval event already resets its countdown timer back to its full interval; conversely, clicking `撤销` removes the latest log today without restoring the previous countdown or clearing an active 4.5s celebration banner.
- When `state.paused && !state.userPaused` (locked, suspended, or OS DND sync active without manual pause), the top-right pause button displays `state.pauseLabel` (joined with ` · `) and is `disabled`.
- Clicking `开始休息` (or `开始` on a timed event card) immediately launches the fullscreen `#overlay` window; if you only want to switch focus to `护眼休息`, click the card body (`--text "护眼休息"`), not the `开始` button.
- The `sip-and-rest-data.json` file (`schemaVersion: 4`) is not written on a brand-new empty `user-data` directory until the first state mutation occurs (e.g., first check-in or focus change).
- Tray menu check-in and pause-duration submenu actions are native Windows menus outside CDP; report tray-triggered entries separately if asked to verify tray behavior.
- Achievement badges (`里程碑徽章`) are rendered only in `健康看板`, not on `今日陪伴`.
