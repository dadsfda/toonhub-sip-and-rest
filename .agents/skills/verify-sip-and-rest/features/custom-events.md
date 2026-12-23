# Reminder Events Workshop

Reminder Events Workshop (`提醒事件`) lets a user create custom reminder events from scratch or preset templates, configure interval or daily fixed-time schedules, choose check-in vs timed completion, set per-round `snoozeLimit` and fullscreen `previewSeconds`, pick a dedicated built-in or custom character or `每次随机`, edit/reorder/pin/toggle events, delete custom events with two-step confirmation, and restore built-in events without being able to delete them.

## Sub-features

- `events-create-blank` creates a custom interval or daily reminder from the blank modal.
- `events-create-template` pre-fills and creates a reminder from a quick preset template (such as `起身拉伸` or `吃维生素 / 服药`).
- `events-edit` modifies an existing event's name, schedule, completion, presentation (`snoozeLimit`, `previewSeconds`, `strictMode`), or character (built-in, imported custom, or `auto`) and persists it.
- `events-toggle-pin-reorder` enables/disables an event, pins/unpins it (`置顶到首页与托盘` / `取消首页置顶`), reorders cards (`上移排序` / `下移排序`), and launches immediate test previews via per-card `预览`.
- `events-delete-custom` deletes a custom event after clicking delete twice (`确认删除`), while keeping `builtin-water` and `builtin-break` non-deletable.
- `events-reset-builtin` restores an edited built-in event back to its factory defaults.

## How to get to it (user POV)

- Click `提醒事件` in the top navigation bar.
- Click the `管理事件` card at the right end of the home dock (`今日陪伴`).
- Click `前往提醒事件工坊` inside `设置`.

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- `node $CTL doctor --session $SESSION` reports `healthy: true` with only the 2 built-in events (`喝水提醒`, `护眼休息`).

- **Open workshop.** Navigate to `提醒事件`. Run `node $CTL click --session $SESSION --role button --name "提醒事件"` and `node $CTL wait --session $SESSION --text "提醒事件工坊"`. Both built-in event cards display the `内置` badge and have a `恢复内置事件默认设置` button instead of a delete button.
- **Create from blank (daily schedule + specific character).** Open the editor, fill fields, switch to daily schedule, choose `泡泡队长`, and submit:
  - `node $CTL click --session $SESSION --role button --name "新建提醒事件"`
  - `node $CTL wait --session $SESSION --text "实时弹窗预览"`
  - `node $CTL fill --session $SESSION --label "事件名称" --value "午后眼保健操"`
  - `node $CTL fill --session $SESSION --label "动作按钮文案" --value "已完成护眼"`
  - `node $CTL fill --session $SESSION --label "提醒主文案" --value "做两分钟眼保健操放松一下"`
  - `node $CTL click --session $SESSION --role button --name "每日固定时间点"`
  - `node $CTL click --session $SESSION --role button --name "工作日"`
  - `node $CTL click --session $SESSION --text "泡泡队长"`
  - `node $CTL click --session $SESSION --role button --name "创建提醒事件"`
  - `node $CTL wait --session $SESSION --text "午后眼保健操"`
  The new card appears with `工作日 09:30` and `泡泡队长`.
- **Create from preset template.** Click `起身拉伸` in the template strip, then submit:
  - `node $CTL click --session $SESSION --within "常用提醒模板" --text "起身拉伸"`
  - `node $CTL wait --session $SESSION --text "实时弹窗预览"`
  - `node $CTL click --session $SESSION --role button --name "创建提醒事件"`
  - `node $CTL wait --session $SESSION --text "每 90 分钟"`
  `起身拉伸` appears as a `置顶` card with `时长 3 分钟 · 0/4 次` and `每次随机`.
- **Edit and verify persistence.** Open edit on `午后眼保健操`, change its name to `午后拉伸操`, and save:
  - `node $CTL click --session $SESSION --within "午后眼保健操" --text "编辑"`
  - `node $CTL fill --session $SESSION --label "事件名称" --value "午后拉伸操"`
  - `node $CTL click --session $SESSION --role button --name "保存更改"`
  - `node $CTL wait --session $SESSION --text "午后拉伸操"`
- **Pin, reorder & toggle enabled.** Pin `午后拉伸操`, move it up, then disable it using its card switch and verify `已暂停启用` appears:
  - `node $CTL click --session $SESSION --within "午后拉伸操" --title "置顶到首页与托盘"`
  - `node $CTL click --session $SESSION --within "午后拉伸操" --title "上移排序"`
  - `node $CTL click --session $SESSION --within "午后拉伸操" --selector "input[type=checkbox]"`
  - `node $CTL wait --session $SESSION --text "已暂停启用"`
- **Delete custom event (two-click confirm).** Click delete twice within 3.5 seconds:
  - `node $CTL click --session $SESSION --within "午后拉伸操" --title "删除自定义事件"`
  - `node $CTL wait --session $SESSION --text "确认删除"`
  - `node $CTL click --session $SESSION --within "午后拉伸操" --title "删除自定义事件"`
  - `node $CTL wait --session $SESSION --gone "午后拉伸操"`
- **Edit and restore built-in event.** Edit `喝水提醒` interval from `45` to `30`, set `每轮最多推迟` via `<select>`, save, then click restore default:
  - `node $CTL click --session $SESSION --within "喝水提醒" --text "编辑"`
  - `node $CTL fill --session $SESSION --label "每隔多少分钟提醒一次" --value "30"`
  - `node $CTL fill --session $SESSION --label "每轮最多推迟" --value "2 次"`
  - `node $CTL click --session $SESSION --role button --name "保存更改"`
  - `node $CTL wait --session $SESSION --text "每 30 分钟"`
  - `node $CTL click --session $SESSION --within "喝水提醒" --title "恢复内置事件默认设置"`
  - `node $CTL wait --session $SESSION --text "每 45 分钟"`
- **Proof.** Capture snapshot, screenshot, and disk state:
  - `node $CTL snapshot --session $SESSION --out "$EVIDENCE\custom-events\workshop.aria.txt"`
  - `node $CTL screenshot --session $SESSION --out "$EVIDENCE\custom-events\workshop.png"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\custom-events\workshop.state.json"`
  `diskData.events` contains `builtin-water` (45 min), `builtin-break` (60 min), and `起身拉伸`, and does not contain `午后拉伸操`.

## Gotchas

- The custom delete confirmation (`确认删除`) automatically resets after 3.5 seconds; run the two delete clicks consecutively.
- Preset template buttons at the top share names with newly created events (e.g., `起身拉伸`). Always scope template clicks with `--within "常用提醒模板"` and event card actions with `--within "<event name>"`.
- The enable switch uses an `sr-only` checkbox inside `<label>`; `sip-ctl.mjs click --selector "input[type=checkbox]"` automatically targets the visible enclosing `<label>`.
- The strict mode checkbox label is `严格不可跳过模式（泡泡队长督导）` and is only shown in the modal when **both** `全屏遮罩提醒` and `时长倒计时` are selected.
- `全屏休息提前预告` (`previewSeconds`: `关闭预告` / `提前 15 秒` / `提前 30 秒` / `提前 60 秒`) is only shown when `全屏遮罩提醒`, `时长倒计时`, and `循环间隔` are all selected. Cards display `（无预告）` or `（预告N秒）` when non-default (`!== 30`).
- Cards display runtime status in precedence order: `已暂停启用` (disabled), `今日已达标，已停止（明日恢复）` (`goalStoppedToday`), `离席中，返回后重新计时` (`rt.idle`), `非工作时段，已冻结` (`rt.workPaused`), and `state.pauseLabel` (paused). Check-in cards with same-day extra goal append `（含临时+N）` to their goal pill; timed cards reflect `effectiveDailyGoal` without the suffix. Editing an event's `dailyGoal`/`mode` or resetting a built-in clears its `dailyGoalOverrides` entry.
- Every card also exposes a `预览` button (`title="立即预览此事件的提醒效果"`) that fires a manual `#toast` or `#overlay` preview; `+1`/`+2` goal-boost buttons live on `今日陪伴` and `#toast`, not on Workshop cards.
- The modal footer button uses `type="button"` rather than form submit, bypassing native HTML5 `required` validation on `事件名称` (empty submits fall back to `自定义提醒`).
- Imported custom characters appear after the 4 built-in characters in the `grid-cols-5` character picker (wrapping onto a second row) and join the `每次随机` pool when their `includeInAuto` flag is enabled.
