# Settings, Persistence & Migrations

Settings (`设置`) manages smart-reminder rules (`智能提醒`), work/lunch hours (`工作与午休时段`), desktop pet mode (`轻桌宠常驻模式`), local custom character imports (`自定义角色工坊（本机导入）`), desktop integration toggles (`开机自动启动`, `关闭窗口最小化到系统托盘`), JSON backup export, two-step history clearing, unpackaged/packaged auto-update checks, shortcut navigation to `提醒事件`, and underlies `LocalStore` persistence (`schemaVersion: 3`) including automatic migration with capped backups (5 files) and fail-closed startup protection on corrupted or unrecognized future versions.

## Sub-features

- `settings-smart-reminders` configures `离开电脑后重新计算休息时间` (plus conditional `1–60` min idle threshold when enabled), `弹窗和预告位置` (`primary` / `cursor` / `display`, plus conditional `目标屏幕` selector when `display`), `跟随 Windows 系统勿扰` (lazy PowerShell WNF polling), and `全屏遮罩覆盖范围` (`仅主屏` / `覆盖所有屏幕`).
- `settings-work-hours` toggles `启用时段限制`, applies the preset `工作日 09:00–12:00 / 13:30–18:00`, and manages up to 12 weekday/time rules that freeze interval reminders outside configured hours.
- `settings-desktop-pet` configures `开启轻桌宠`, `桌宠角色`, `桌宠尺寸` (`小`/`中`/`大`), `窗口置顶显示`, and `重置位置` (see [Desktop Pet Companion Mode](./desktop-pet.md) for full `#pet` driving).
- `settings-custom-characters` opens `导入新角色` (`导入自定义角色` modal), manages `参与自动轮换`, and deletes custom characters (falling back referencing events to `auto` and resetting `settings.pet.characterId` to `follow-focus` if matched).
- `settings-shortcut-events` jumps from `设置` to `提醒事件` via `前往提醒事件工坊`.
- `settings-minimize-to-tray` toggles `关闭窗口最小化到系统托盘` and persists `settings.minimizeToTray` to `sip-and-rest-data.json`.
- `settings-clear-logs` clears all check-in/timed logs (`eventLogs`) and same-day `dailyGoalOverrides` only after clicking `清空历史打卡记录` twice (`再次点击确认清空全部打卡记录`).
- `settings-update-check-dev` reports the local-dev update status message when `检查更新` is clicked in an unpackaged run.
- `persistence-migrations` migrates seeded v1 or v2 `sip-and-rest-data.json` into `schemaVersion: 3` on launch while writing `sip-and-rest-data.json.v<version>-<timestamp>-<uuid>.bak` (pruning older backups to retain at most 5), preserving historical logs, and refusing to overwrite corrupted or unrecognized higher-version files (`无法安全打开提醒数据`).

## How to get to it (user POV)

- Click `设置` in the top navigation bar.
- Adjust `智能提醒` checkboxes/selects or `工作与午休时段` rules/preset.
- Click `导入新角色` to open the custom character import modal (pose image pickers invoke native `dialog.showOpenDialog` — outside CDP).
- Toggle `关闭窗口最小化到系统托盘` or `开机自动启动`.
- Click `清空历史打卡记录` twice within 4 seconds to wipe all logs and `dailyGoalOverrides`.
- Click `检查更新` to trigger an update check.
- Click `导出 JSON 备份` to open the Windows Save dialog (native OS dialog — outside CDP).

## Driving it with sip-ctl

Preconditions:

- Fresh isolated launch (`$SESSION` and `$EVIDENCE` set from `sip-ctl.mjs launch`).
- Record at least 1 check-in on `今日陪伴` first so `清空历史打卡记录` has real data to clear.

- **Open settings.** Click `设置`. Run `node $CTL click --session $SESSION --role button --name "设置"` and `node $CTL wait --session $SESSION --text "系统与数据设置"`. The summary card reads `当前共有 2 个提醒事件（已启用 2 项）`.
- **Exercise smart reminders & placement.** Toggle `离开电脑后重新计算休息时间` and change `弹窗和预告位置` via `<select>` (leave `跟随 Windows 系统勿扰` OFF at teardown):
  - `node $CTL click --session $SESSION --within "离开电脑后重新计算休息时间" --selector "input[type=checkbox]"`
  - `node $CTL fill --session $SESSION --label "弹窗和预告位置" --value "鼠标所在屏幕"`
- **Enable work hours & apply preset.** Toggle `启用时段限制` and apply the workday preset:
  - `node $CTL click --session $SESSION --within "启用时段限制" --selector "input[type=checkbox]"`
  - `node $CTL wait --session $SESSION --text "套用预设：工作日 09:00–12:00 / 13:30–18:00"`
  - `node $CTL click --session $SESSION --role button --name "套用预设：工作日 09:00–12:00 / 13:30–18:00"`
- **Open custom character import modal (stop before native file dialog).**
  - `node $CTL click --session $SESSION --role button --name "导入新角色"`
  - `node $CTL wait --session $SESSION --text "导入自定义角色"`
  - `node $CTL click --session $SESSION --role button --name "取消"`
- **Toggle minimize-to-tray and verify disk persistence.** Click the checkbox beside `关闭窗口最小化到系统托盘`:
  - `node $CTL click --session $SESSION --within "关闭窗口最小化到系统托盘" --selector "input[type=checkbox]"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\settings\01-after-toggle.state.json"`
  Both `liveState.settings.minimizeToTray` and `diskData.settings.minimizeToTray` change from `true` to `false`. Toggle it back to `true` if you want default behavior restored.
- **Check updates (unpackaged dev boundary).** Click `检查更新`:
  - `node $CTL click --session $SESSION --role button --name "检查更新"`
  - `node $CTL wait --session $SESSION --text "当前为本地开发运行模式"`
  The status text displays `当前为本地开发运行模式；打包安装 .exe 后将自动从 GitHub Releases 检查更新。` without external network calls.
- **Clear all logs (two-step confirmation).** Click `清空历史打卡记录` twice within 4 seconds:
  - `node $CTL click --session $SESSION --role button --name "清空历史打卡记录"`
  - `node $CTL wait --session $SESSION --text "再次点击确认清空全部打卡记录"`
  - `node $CTL click --session $SESSION --role button --name "再次点击确认清空全部打卡记录"`
  - `node $CTL wait --session $SESSION --text "清空历史打卡记录"`
  - `node $CTL inspect-state --session $SESSION --out "$EVIDENCE\settings\02-after-clear.state.json"`
  Both `liveState.eventLogs` and `diskData.eventLogs` are empty (`[]`), and `diskData.dailyGoalOverrides` is `{}`.
- **Capture settings proof.** Run `node $CTL snapshot --session $SESSION --out "$EVIDENCE\settings\03-settings.aria.txt"` and `node $CTL screenshot --session $SESSION --out "$EVIDENCE\settings\03-settings.png"`.
- **Shortcut to Events Workshop.** Click `前往提醒事件工坊` (`node $CTL click --session $SESSION --role button --name "前往提醒事件工坊"`) and `node $CTL wait --session $SESSION --text "提醒事件工坊"`.
- **Verify v1/v2-to-v3 migration (separate seeded launch).** Create a temporary legacy v1 JSON seed file containing `settings` (`waterIntervalMin: 30`, `dailyWaterGoalCups: 10`), `waterLogs` (1 item), and `breakLogs` (1 item), then launch with `--seed <v1-seed.json>`:
  - `$mig = node $CTL launch --seed "$env:TEMP\verify-sip-and-rest\v1-seed.json" | ConvertFrom-Json`
  - `node $CTL doctor --session $mig.sessionPath`
  - `node $CTL inspect-state --session $mig.sessionPath --out "$($mig.evidenceDir)\v1-migration\state.json"`
  - Confirm `migrationBackupExists: true`, `v1BackupExists: true`, `migrationBackups` contains `sip-and-rest-data.json.v1-<timestamp>-<uuid>.bak`, `diskData.schemaVersion === 3`, `builtin-water` has `intervalMin: 30` and `dailyGoal: 10`, and `diskData.eventLogs.length === 2`.
  - Clean up `$mig.sessionPath` with `node $CTL cleanup --session $mig.sessionPath`.

## Gotchas

- **Host-global side effect (`开机自动启动`):** Toggling `开机自动启动` calls `app.setLoginItemSettings({ openAtLogin: true })`, which modifies the Windows user Registry (`HKCU\Software\Microsoft\Windows\CurrentVersion\Run`) outside the isolated `user-data` directory. Avoid enabling it during automated verification, or always toggle it back OFF before `cleanup`.
- **Background PowerShell worker (`跟随 Windows 系统勿扰`):** Enabling OS DND sync spawns a persistent hidden `powershell.exe` helper polling Windows Focus Assist every 20 s; leave it OFF or toggle it back OFF before finishing.
- **Native OS dialogs (`导出 JSON 备份`, pose pickers in `导入自定义角色`):** Both invoke native Windows file dialogs (`dialog.showSaveDialog` / `dialog.showOpenDialog`), which block IPC and cannot be driven via CDP. Report them as unverified by CDP rather than clicking them unattended.
- **JSON backup scope:** `导出 JSON 备份` writes `sip-and-rest-data.json` metadata only; custom character images under `userData/characters/` are excluded from the backup file.
- **Two-step clear timeout:** `再次点击确认清空全部打卡记录` resets after 4 seconds; issue both clicks back-to-back.
- **Packaged auto-updater:** Live GitHub Releases checking, downloading, and installing only execute when `app.isPackaged === true` (an installed NSIS `.exe`). Local unpackaged verification only covers the dev-mode guard message.
