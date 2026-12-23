# Desktop Pet Companion Mode

Desktop Pet (`#pet`) is an optional frameless, transparent, click-through companion window that floats in the desktop corner without stealing focus (`focusable: false`, `showInactive()`). Users toggle it from `设置` → `轻桌宠常驻模式` or the Windows tray menu, pick a character (`跟随今日焦点事件` or any built-in/custom character), resize across 3 fixed canvas presets (`小`/`中`/`大`), single-click for contextual speech bubbles, hover for a quick-action capsule (check-in or timed rest), double-click to open `#main`, drag to snap along display edges, or right-click for a native menu.

## Sub-features

- `pet-lifecycle` keeps `#pet` uncreated when `settings.pet.enabled === false` (default), creates and shows it on enable (and on restart while enabled), hides it during `#overlay` and restores it afterward, and destroys the BrowserWindow completely when disabled.
- `pet-settings` configures `桌宠角色` (`follow-focus` or specific built-in/custom character), `桌宠尺寸` (`小` `204×214` / `中` `236×250` / `大` `272×292`, re-anchoring bottom-center on size change), `窗口置顶显示` (`alwaysOnTop`), and `重置位置` (clears `settings.pet.position` back to primary bottom-right), persisting to `sip-and-rest-data.json`.
- `pet-bubble-and-capsule` reveals a contextual speech bubble (3 s) on single-click after a 220 ms double-click guard and fades in the bottom quick-action capsule after 220 ms hover (hiding 320 ms after leave).
- `pet-quick-actions` triggers a check-in (`<count>/<goal>` or `+1`, preferring enabled `builtin-water` and allowing the `goalReached` toast when hitting daily goal) or launches a timed rest overlay (preferring enabled `builtin-break`, falling back to `主界面` when no timed event is enabled).
- `pet-toast-avoidance` shifts `#toast` away from a visible `#pet` on the same display (`above → left → below → right`, 12 px gap) so reminder popups do not cover the companion.

## How to get to it (user POV)

- Open `设置` → `轻桌宠常驻模式` and toggle `开启轻桌宠`, or adjust `桌宠角色`, `桌宠尺寸` (`小`/`中`/`大`), `窗口置顶显示`, and `重置位置`.
- Toggle `显示轻桌宠` in the Windows system tray context menu (native tray menu — outside CDP).
- Hover or click the 3D companion body (`aria-label="<zhName> 轻桌宠"`) inside `#pet` to see speech bubbles and the hover quick-action capsule (`<count>/<goal>` and timed rest/`主界面` buttons).
- Double-click the `#pet` body to open `#main`, drag (>= 5 px) to move and snap to display edges, or right-click `#pet` for its native context menu (drag repositioning and native context menu are outside CDP).

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- `node $CTL doctor --session $SESSION` reports `healthy: true` and `petEnabled: false` (`targets` lists only `main`).

- **Enable Desktop Pet from Settings.** Open `设置` and toggle `开启轻桌宠`:
  - `node $CTL click --session $SESSION --role button --name "设置"`
  - `node $CTL wait --session $SESSION --text "轻桌宠常驻模式"`
  - `node $CTL click --session $SESSION --within "开启轻桌宠" --selector "input[type=checkbox]"`
  - `node $CTL wait --session $SESSION --window pet`
  - `node $CTL targets --session $SESSION` lists both `main` and `pet`.
- **Capture idle `#pet` proof.**
  - `node $CTL snapshot --session $SESSION --target pet --out "$EVIDENCE\desktop-pet\01-pet-idle.aria.txt"` (contains `button "... 轻桌宠"`)
  - `node $CTL screenshot --session $SESSION --target pet --out "$EVIDENCE\desktop-pet\01-pet-idle.png"`
- **Trigger click bubble + hover capsule & quick check-in.** Click the `#pet` body, wait past the 220 ms hover/click delay for the capsule (`0/8`), then click the quick check-in button:
  - `node $CTL click --session $SESSION --target pet --role button --name "轻桌宠"`
  - `node $CTL wait --session $SESSION --target pet --text "0/8"`
  - `node $CTL snapshot --session $SESSION --target pet --out "$EVIDENCE\desktop-pet\02-pet-capsule.aria.txt"`
  - `node $CTL screenshot --session $SESSION --target pet --out "$EVIDENCE\desktop-pet\02-pet-capsule.png"`
  - `node $CTL click --session $SESSION --target pet --title "喝水提醒"`
  - `node $CTL wait --session $SESSION --target pet --text "1/8"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\desktop-pet\03-after-checkin.state.json"`
  Both `liveState.eventLogs` and `diskData.eventLogs` record `1` completed `builtin-water` check-in, and `diskData.settings.pet.enabled === true`.
- **Launch timed overlay from `#pet` capsule and skip.**
  - `node $CTL click --session $SESSION --target pet --title "护眼休息"`
  - `node $CTL wait --session $SESSION --window overlay`
  - `node $CTL click --session $SESSION --target overlay --role button --name "跳过本次"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\desktop-pet\04-after-overlay.state.json"`
  `liveState.overlay.active` returns to `false` and `diskData.eventLogs` appends `builtin-break:skipped`.
- **Update pet character, size, always-on-top & reset position.** In `#main` (`设置`):
  - `node $CTL fill --session $SESSION --label "桌宠角色" --value "泡泡队长"`
  - `node $CTL click --session $SESSION --within "桌宠尺寸" --role button --name "大" --exact`
  - `node $CTL click --session $SESSION --within "窗口置顶显示" --selector "input[type=checkbox]"`
  - `node $CTL click --session $SESSION --within "轻桌宠常驻模式" --role button --name "重置位置"`
  - `node $CTL snapshot --session $SESSION --target pet --out "$EVIDENCE\desktop-pet\05-pet-bubble-chief.aria.txt"` (shows `button "泡泡队长 轻桌宠"`)
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\desktop-pet\05-settings.state.json"`
  Confirm `diskData.settings.pet` persists `characterId: "bubble-chief"`, `size: "lg"`, `alwaysOnTop: false`, and `position: null`.
- **Disable Desktop Pet and verify destruction.** Toggle `开启轻桌宠` OFF:
  - `node $CTL click --session $SESSION --within "开启轻桌宠" --selector "input[type=checkbox]"`
  - `node $CTL wait --session $SESSION --window-gone pet`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\desktop-pet\06-pet-off.state.json"`
  `targets` no longer lists `pet` and `diskData.settings.pet.enabled === false`.

## Gotchas

- Unlike `#toast` and `#overlay` (which stay open as hidden windows), disabling `开启轻桌宠` **destroys** the `#pet` BrowserWindow, removing `pet` from CDP `targets`; during `#overlay`, `#pet` is only hidden (`hide()`) so `pet` remains in `targets` while hidden.
- Idle `#pet` renders only an image (`[data-pet-hit="true"] img`) with empty `innerText`; `sip-ctl.mjs wait --window pet` explicitly checks for that mounted hit-zone image rather than `innerText.length > 0`.
- Both the single-click speech bubble and hover quick-action capsule wait `220 ms` before showing, which is longer than `sip-ctl.mjs click`'s 150 ms settle delay; always follow `#pet` body clicks with `wait --target pet --text "0/8"` (or the current progress label).
- **CDP boundaries (report as unverified by CDP):**
  - Right-click native context menu (`Menu.popup`) and Windows system tray `显示轻桌宠` clicks are OS-native menus outside CDP.
  - Drag repositioning reads the real OS pointer via `screen.getCursorScreenPoint()` and ignores identical cursor coordinates, so synthetic CDP mouse drags cannot move `#pet` on screen.
  - Physical screen coordinates of `#toast` overlap avoidance (`avoidToastOverlap`) and native `BrowserWindow.isVisible()` during `#overlay` are verified by unit/integration tests (`tests/reminders.test.cjs`), not directly readable via CDP target listings.
