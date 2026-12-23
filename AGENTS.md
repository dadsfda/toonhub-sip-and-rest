# AGENTS.md

本项目是 Windows 桌面定时提醒应用 TOONHUB Sip & Rest，使用 Electron 33、React 18、TypeScript、Vite 6 和 Tailwind CSS 构建。

新增功能、修改业务逻辑、重构或审查代码时，先阅读[项目编码规范](docs/architecture/CODING_STANDARDS.md)，按模块职责、依赖方向和状态归属检查改动。开展需求收敛、计划审批、验证、交接或发布流程时，参考[开发工作流](docs/workflow/DEVELOPMENT_WORKFLOW.md)。

## 项目结构

- `electron/main.ts` 是 Electron 主进程入口，负责启动环境隔离、单实例锁、模块装配、系统事件接线与退出清理。
- `electron/reminders/` 承载提醒运行时（`runtime.ts`：1 秒调度、轮次、暂停/离席、FIFO 队列）、弹窗与多屏遮罩窗口（`windows.ts`）以及提醒/事件/日志 IPC（`ipc.ts`）。
- `electron/desktopPet.ts`、`electron/shell.ts`、`electron/characters.ts`、`electron/updater.ts` 分别负责轻桌宠、主窗口与系统托盘、自定义角色资源与协议、自动更新；`electron/runtimeState.ts` 与 `electron/appIpc.ts` 负责状态快照广播与应用级 IPC。
- `electron/preload.ts` 通过 `contextBridge` 向渲染进程暴露 `window.sipApi`。
- `electron/store.ts` 管理 `userData/sip-and-rest-data.json` 的读写、校验、备份和迁移。当前格式版本以 `CURRENT_SCHEMA_VERSION` 为准。
- `shared/types.ts`、`shared/characters.ts` 和 `shared/events.ts` 定义主进程与渲染进程共用的类型、4 位 3D 角色资料、内置事件、预设模板和调度计算函数。
- `shared/pet.ts` 定义轻桌宠的位置计算、角色选择和展示规则。
- `src/` 是渲染进程代码，通过 URL hash 区分 `#main`、`#toast`、`#overlay`、`#overlay-mirror` 和 `#pet` 视图。
- `public/figurines/` 存放 4 张 3D 角色 WebP 图片。

## 文档目录规范

调研、分析和讨论默认在对话中回复。需要生成项目文档时，统一按用途存放在 `docs/` 下，保持项目根目录整洁。

- `docs/research/` 存放技术调研、源码研究和竞品分析。
- `docs/prd/` 存放产品需求文档（PRD）。
- `docs/plans/` 存放开发计划和版本规划。
- `docs/design/` 存放 UI/UX 设计方案和交互说明。
- `docs/architecture/` 存放技术架构和设计决策记录。
- `docs/workflow/` 存放开发工作流与操作流程文档。
- `docs/changelog/` 存放开发记录和版本日志。

有实际文档时再创建对应子目录。新增或移动文档后，检查并更新相关相对链接。

## 常用命令

- `npm run build` 依次运行 `tsc --noEmit`、`vite build` 和 `npm run build:electron`，输出构建产物到 `dist/` 和 `dist-electron/`。
- `npm run dev` 在 `localhost:5178` 启动 Vite 开发服务器并启动 Electron。
- `npm start` 完成构建并以生产模式启动 Electron。
- `npm run package:installer` 在 `release/` 目录生成 Windows NSIS 安装包。

## 验证规范

- 日常代码开发只运行构建和自动化测试。先执行 `npm run build`，构建通过后执行 `node --test`。测试使用构建产物。
- 仅在用户明确要求调用 `$verify-sip-and-rest` 时使用该 Skill。日常开发不自动启动 Electron 或运行 `sip-ctl.mjs` 进行界面验证。

## 数据库管理规范

- 以上一正式发布标签的 `schemaVersion` 为 N。一个发布周期最多递增一次。没有持久化结构变化时保持 N，首次变更时升至 N + 1，正式发布前的后续功能共用该版本号。
- 优先新增字段，尽量保持已上线字段的名称、类型、格式、单位和含义不变。确需变更时，显式识别并转换旧值，保留历史打卡记录。
- 新字段必须有兼容默认值。同版本早期文件缺少新字段时在读取时补齐，正常保存时写回。尽量保留未知合法字段，已知字段仍须校验。
- 迁移或有损转换前必须备份并校验原件。无法识别的高版本、数据损坏或迁移失败时停止加载，禁止用默认数据覆盖原件。
- 安装版沿用原 `userData` 目录。未打包运行（`npm run dev`、`npm start`）默认使用 `%APPDATA%/toonhub-sip-and-rest-dev`，数据文件、角色图片和备份均隔离。保留显式指定的 `--user-data-dir`，验证时使用独立目录。
- 发版前核对上一正式版本和本次格式版本，测试历史版本升级、同版本补默认值及未知字段保留、重复启动和迁移失败保护。

## 开发约束

- 修改 `electron/` 或 `shared/` 后必须运行 `npm run build` 检查类型与打包。主进程代码不支持热更新。如需手动启动同一用户目录下的应用验证，必须先从系统托盘完全退出旧实例再重启。应用启用了 `app.requestSingleInstanceLock()`，旧实例仍在运行时启动新进程只会唤起旧窗口。
- 新增或修改 `ReminderEvent` 字段时，必须同步更新 `shared/types.ts`、`shared/events.ts` 中的 `sanitizeDraft`、`electron/store.ts`、`electron/preload.ts` 以及 `electron/reminders/` 中的运行时与 IPC 处理器。
- 内置事件 `builtin-water` 和 `builtin-break` 允许编辑、关闭和恢复默认，禁止删除。
- 提醒弹窗与全屏遮罩的 3D 角色只在单个事件的 `visual.characterId` 中配置，可选指定角色或 `auto`。值为 `auto` 时，主进程每次触发提醒随机抽取与上次不同的角色。不要恢复全局角色锁定开关。
- 严格模式全屏遮罩仅在 `presentation.style` 为 `overlay` 且 `completion.mode` 为 `timed` 时生效，必须保留紧急退出快捷键 `Ctrl+Shift+Alt+E`。
- 每日固定时间点提醒保留 15 分钟容忍窗口，系统休眠或晚启动超过 15 分钟则跳过不补弹。同一日期与时间点通过 `triggeredSlots` 去重。
- `vite.config.ts` 中的 `base` 必须保持 `./`，保证生产模式通过 `file://` 协议正常加载图片和脚本。

## Commit message 规范

- 所有提交信息必须使用中文。
- 标题行使用 Conventional Commits 类型前缀加中文摘要，例如 `feat: 支持自定义提醒事件`、`fix: 修复固定时间点重复触发`、`refactor: 拆分事件调度循环`、`docs: 更新项目说明`。
- 改动涉及多个模块时，空一行后用 `- ` 列表逐条写明具体修改内容。
- 在 Windows PowerShell 中提交中文信息时，将提交说明保存为 UTF-8 文件并使用 `git commit -F` 提交，避免控制台编码产生乱码。
