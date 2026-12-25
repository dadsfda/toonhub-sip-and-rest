# TOONHUB Sip & Rest（3D 小人桌面喝水与休息陪伴站）

<p align="center">
  <img src="public/figurines/figurine-1.webp" width="140" alt="Bubble Chief" />
  <img src="public/figurines/figurine-2.webp" width="140" alt="Mint Scout" />
  <img src="public/figurines/figurine-3.webp" width="140" alt="Pink Signal" />
  <img src="public/figurines/figurine-4.webp" width="140" alt="Sky Runner" />
</p>

<p align="center">
  一款融合 <strong>TOONHUB 3D 潮玩角色</strong> 的 Windows 桌面喝水与休息定时提醒应用。<br/>
  基于 <strong>Electron + React + TypeScript + Tailwind CSS</strong> 构建，支持系统托盘常驻、独立双计时、破框 3D 轻弹窗、可选全屏护眼/严格休息遮罩、完整健康数据看板，以及基于 GitHub Releases 的多主机自动检查更新。
</p>

---

## 下载与安装

前往 [GitHub Releases](https://github.com/dadsfda/toonhub-sip-and-rest/releases/latest) 下载最新的 Windows 安装包 `toonhub-sip-and-rest-setup-*.exe`，双击安装即可。

- 安装完成后会自动创建桌面与开始菜单快捷方式；
- 支持开机自启动与关闭窗口最小化到右下角系统托盘；
- 后续发布新版本时，已安装的主机会在启动后及每 2 小时自动检测更新并弹出升级提示，升级过程保留全部本地打卡记录。

---

## 核心特性

### 1. TOONHUB 四大 3D 陪伴角色频道
从 [v1.2.1](docs/changelog/v1.2.1.md) 起，四位内置角色都有待机、挥手、喝水、休息和庆祝动画。在首页将鼠标移到待机角色上，它会向你挥手。每个提醒可单独指定角色，也可以选择自动轮换。

| 角色 | 频道色 | 专属职责 |
| :--- | :--- | :--- |
| **Bubble Chief（泡泡队长）** | `#F4845F` 活力橙 | 日常专注护航 & 严格不可跳过全屏休息督导 |
| **Sky Runner（天空领航员）** | `#6EB5FF` 天空蓝 | 喝水提醒弹窗主角，到点指着你喝水 |
| **Pink Signal（粉红电波）** | `#E882B4` 软萌粉 | `+1 杯` 打卡欢呼官 & 温和休息轻提醒 |
| **Mint Scout（薄荷探险家）** | `#6BBF7A` 薄荷绿 | 全屏护眼休息向导 & 每日饮水 100% 达标庆祝 |

### 2. 双独立计时与分级提醒
- **喝水与休息独立计时**：可分别开启/关闭，自由配置提醒间隔、每日目标杯数（按「杯」一键 `+1` 记录，支持误点撤销）及休息时长。
- **提醒排队不互相覆盖**：当多个提醒先后到点时自动排队，不会顶掉尚未处理的弹窗。
- **分级打断强度**：
  - **默认轻弹窗**：屏幕右下角无边框透明破框 3D 小窗，不抢键盘焦点，支持一键 `+1 杯`、推迟 5 分钟或忽略。
  - **可选全屏护眼遮罩**：在「设置」中开启后，休息时全屏柔和倒计时，支持推迟或跳过。
  - **可选严格不可跳过模式**：隐藏跳过与推迟按钮，由泡泡队长盯至倒计时归零自动解除（保留紧急逃生快捷键 `Ctrl + Shift + Alt + E`）。

### 3. 完整健康数据看板
- **核心指标**：连续达标天数（Streak）、周期日均饮水杯数、休息完成率、今日打卡概览。
- **周 / 月趋势图表**：支持 `近 7 天` 与 `近 30 天` 切换，展示每日饮水杯数（含目标参考线）与休息完成/跳过堆叠统计。
- **打卡流水明细**：记录每次喝水与休息时间及状态，支持单条删除、JSON 备份导出与清空。

### 4. Windows 系统集成与自动更新
- **托盘常驻**：右键托盘图标可一键 `+1 杯`、立即休息、暂停/恢复提醒或退出。
- **自动更新**：集成 `electron-updater`，对接本仓库 GitHub Releases，支持应用内更新横幅、Windows 系统通知、后台下载进度条与一键重启安装。

---

## 技术栈

- **桌面壳与系统能力**：Electron 33、`electron-builder`、`electron-updater`
- **前端界面与动效**：React 18、TypeScript、Vite 6、Tailwind CSS、Lucide Icons
- **数据可视化**：Recharts
- **本地存储**：结构化 JSON 持久化于 Windows `userData` 目录（升级不丢数据）

---

## 本地开发与打包

开发、验证、重构与发布时，请参阅[开发工作流](docs/workflow/DEVELOPMENT_WORKFLOW.md)、[项目编码规范](docs/architecture/CODING_STANDARDS.md)和[项目协作说明](AGENTS.md)。

`npm run dev` 和 `npm start` 共用 `%APPDATA%\toonhub-sip-and-rest-dev`。打包后的应用沿用原有 `userData` 目录。两个环境的提醒、打卡记录、角色图片和备份互相独立。新开发目录首次使用时加载默认设置，第一次保存时生成 `sip-and-rest-data.json`。

```bash
# 1. 安装依赖
npm install

# 2. 启动热更新开发模式（Vite + Electron）
npm run dev

# 3. 编译并以本地生产模式运行
npm run start

# 4. 打包 Windows NSIS 安装包（输出至 release/，含 .exe / .blockmap / latest.yml）
npm run package:installer

# 5. 打包免安装便携版 .exe
npm run package
```

---

## 发布新版本（同步通知已安装主机）

发布前按[数据库管理规范](AGENTS.md#数据库管理规范)核对格式版本，验证上一正式版升级及同版本文件兼容性。

1. 修改 `package.json` 中的 `"version"`（例如 `1.0.0` → `1.0.1`）。
2. 运行 `npm run package:installer` 生成新版安装包与 `latest.yml`。
3. 使用 GitHub CLI 一键发布 Release（或在 GitHub Releases 页面手动上传这 3 个文件）：

```bash
gh release create v1.0.1 \
  "release/toonhub-sip-and-rest-setup-1.0.1.exe" \
  "release/toonhub-sip-and-rest-setup-1.0.1.exe.blockmap" \
  "release/latest.yml" \
  --title "TOONHUB Sip & Rest v1.0.1" \
  --notes "更新说明..."
```
