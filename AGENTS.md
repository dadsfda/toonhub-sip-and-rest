# AGENTS.md

本项目是 Windows 桌面定时提醒应用 TOONHUB Sip & Rest，使用 Electron 33、React 18、TypeScript、Vite 6 和 Tailwind CSS 构建。

## 项目结构

- `electron/main.ts` 是 Electron 主进程入口，负责窗口管理、1 秒调度循环、FIFO 弹窗队列、全屏遮罩、系统托盘菜单、自动更新和 IPC 处理。
- `electron/preload.ts` 通过 `contextBridge` 向渲染进程暴露 `window.sipApi`。
- `electron/store.ts` 读写 `%APPDATA%/toonhub-sip-and-rest/sip-and-rest-data.json`，管理 `schemaVersion: 4` 持久化和 v1、v2、v3 数据的备份迁移。
- `shared/types.ts`、`shared/characters.ts` 和 `shared/events.ts` 定义主进程与渲染进程共用的类型、4 位 3D 角色资料、内置事件、预设模板和调度计算函数。
- `src/` 是渲染进程代码，通过 URL hash 区分 `#main`、`#toast` 和 `#overlay` 三个窗口视图。
- `public/figurines/` 存放 4 张 3D 角色 WebP 图片。

## 文档目录规范

调研、分析和讨论默认在对话中回复。需要生成项目文档时，统一按用途存放在 `docs/` 下，保持项目根目录整洁。

- `docs/research/` 存放技术调研、源码研究和竞品分析。
- `docs/prd/` 存放产品需求文档（PRD）。
- `docs/plans/` 存放开发计划和版本规划。
- `docs/design/` 存放 UI/UX 设计方案和交互说明。
- `docs/architecture/` 存放技术架构和设计决策记录。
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

## 开发约束

- 修改 `electron/` 或 `shared/` 后必须运行 `npm run build` 检查类型与打包。主进程代码不支持热更新。如需手动启动同一用户目录下的应用验证，必须先从系统托盘完全退出旧实例再重启。应用启用了 `app.requestSingleInstanceLock()`，旧实例仍在运行时启动新进程只会唤起旧窗口。
- 新增或修改 `ReminderEvent` 字段时，必须同步更新 `shared/types.ts`、`shared/events.ts` 中的 `sanitizeDraft`、`electron/store.ts`、`electron/preload.ts` 和 `electron/main.ts` 的 IPC 处理器。
- 变更持久化数据结构时必须递增 `schemaVersion`。迁移逻辑必须在写入新结构前自动备份旧数据文件，保留用户历史打卡记录。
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
