# Health Data Dashboard

Health Data Dashboard (`健康看板`) visualizes check-in and timed-event activity over `近 7 天（周）` or `近 30 天（月）`, supports switching between `全部总览` and single-event views, displays KPI cards and bar charts, shows 5 live-derived milestone badges (`里程碑徽章`), and lists an activity timeline (latest 80 entries) where individual log entries can be deleted.

## Sub-features

- `dashboard-overview-kpis` renders `今日累计完成`, `今日目标达标`, `近 {rangeDays} 天总完成`, and `最佳连续达标` accurately from persisted logs.
- `dashboard-range-toggle` switches between `近 7 天（周）` and `近 30 天（月）` and updates KPI/chart labels accordingly.
- `dashboard-event-filter` filters KPIs, chart mode (check-in bar vs completed/skipped stacked bar), and timeline to a single event via top filter pills (disabled events append `(停用)`) or `今日各事件完成进度` breakdown items.
- `dashboard-achievements` renders `里程碑徽章` (`已解锁 X / 5（随记录实时更新）`) computed globally across all `eventLogs`: `迈出第一步` (1), `补水小能手` (10), `水润百杯` (100), `护眼守卫` (10), and `坚持一周` (7).
- `dashboard-delete-log` deletes an individual record from the timeline and updates UI counts, milestone unlock status, `dailyGoalOverrides` reconciliation (clearing `stopped` and restarting interval timer if a stopped-today event drops below `effectiveDailyGoal`), and on-disk `sip-and-rest-data.json`.
- `dashboard-empty-state` displays the empty prompt when there are no logs for the selected scope.

## How to get to it (user POV)

- Click `健康看板` in the top navigation bar.
- Switch range with `近 7 天（周）` / `近 30 天（月）`.
- Filter events using the pill bar (`全部总览`, `喝水提醒`, `护眼休息`, or any custom event) or by clicking a row inside `今日各事件完成进度`.
- Click the trash button (`删除此条记录`) on any timeline entry.

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- At least 2 check-in logs recorded on `喝水提醒` (via `今日陪伴` → click `喝了一杯 +1` twice, or launched with `--seed`).

- **Open dashboard overview.** Click `健康看板`. Run `node $CTL click --session $SESSION --role button --name "健康看板"` and `node $CTL wait --session $SESSION --text "健康数据看板"`. Overview KPIs show `今日累计完成` = `2 次`, `近 7 天总完成` = `2 次`, `里程碑徽章` shows `已解锁 1 / 5（随记录实时更新）`, and the timeline shows `最近 2 条记录`.
- **Switch to 30-day range.** Click `近 30 天（月）`. Run `node $CTL click --session $SESSION --role button --name "近 30 天（月）"` and `node $CTL wait --session $SESSION --text "活跃 1 / 30 天 · 跳过 0 次"`. The KPI heading updates to `近 30 天总完成` and the breakdown updates to `活跃 1 / 30 天 · 跳过 0 次`.
- **Filter to single event via progress breakdown.** Click the `喝水提醒` row inside `今日各事件完成进度`. Run `node $CTL click --session $SESSION --within "今日各事件完成进度" --text "喝水提醒"` and `node $CTL wait --session $SESSION --text "「喝水提醒」打卡明细"`. Single-event KPIs show `今日打卡状态` = `2/8` (`还差 6 杯`) and chart heading `喝水提醒 · 每日打卡趋势`.
- **Capture populated dashboard proof.** Run `node $CTL snapshot --session $SESSION --out "$EVIDENCE\health-dashboard\01-single-water.aria.txt"` and `node $CTL screenshot --session $SESSION --out "$EVIDENCE\health-dashboard\01-single-water.png"`.
- **Delete one timeline entry.** Click the first `删除此条记录` button in the timeline:
  - `node $CTL click --session $SESSION --title "删除此条记录" --index 0`
  - `node $CTL wait --session $SESSION --text "最近 1 条记录"`
  `今日打卡状态` updates from `2/8` to `1/8`, and `inspect-state` confirms `diskData.eventLogs.length === 1`.
- **Return to overview and check persistence.** Click `全部总览` (`node $CTL click --session $SESSION --role button --name "全部总览"`), wait for `今日累计完成`, and run `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\health-dashboard\02-after-delete.state.json"`.

## Gotchas

- Recharts `<ResponsiveContainer>` renders SVG bars without accessible ARIA labels for each bar value; verify numeric accuracy using the KPI cards, progress breakdown text, and `inspect-state`, plus a visual PNG screenshot for chart rendering.
- When `selectedEventId` is filtered to an event that has `0` logs (e.g., `护眼休息` on a fresh profile), the timeline shows `还没有打卡记录哦，回首页点一下快捷打卡按钮开启第一条记录吧！`.
- Deleting a single timeline row takes effect immediately without a two-step confirmation (unlike custom event deletion and `清空历史打卡记录`).
- `里程碑徽章` ignores both `selectedEventId` and `rangeDays` (always computed from all `eventLogs`, so deleting the last log rolls `已解锁 1 / 5（随记录实时更新）` back to `0 / 5`).
- The timeline is hard-capped at the latest `80` records and is not filtered by `rangeDays` (`7`/`30`).
- `今日各事件完成进度` (appending `(+N)`) and single-event `今日打卡状态` (appending `（含临时+N）` when not yet met) use `effectiveDailyGoal` (`dailyGoalOverrides`), whereas overview `今日目标达标` (enabled events with `dailyGoal > 0`), `最佳连续达标` (all events including disabled), `近 {rangeDays} 天达标天数`, and the single-event chart dashed `ReferenceLine` still compare against base `completion.dailyGoal`. Single-event `近 {rangeDays} 天日均完成` divides by full `rangeDays` (not active days).
- Deleting a today log from the timeline immediately reconciles `dailyGoalOverrides`: if the event was `stopped: true` (`goalStoppedToday`) and count drops below `effectiveDailyGoal`, `stopped` is cleared (removing the override if `extraGoal === 0`), any active `goalReached` toast for that event is closed, and its interval timer restarts. `DashboardView` itself does not render a `goalStoppedToday` badge.
