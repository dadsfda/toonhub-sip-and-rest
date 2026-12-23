import { app, ipcMain, Notification } from 'electron';
import { autoUpdater } from 'electron-updater';
import { RuntimeState, UpdateState } from '../shared/types';

export interface UpdaterDeps {
  getRuntimeState: () => RuntimeState;
  broadcastState: (countdownOnly?: boolean) => void;
  showMainWindow: () => void;
  markQuitting: () => void;
}

export interface UpdaterController {
  getState(): UpdateState;
  setup(): void;
  registerIpcHandlers(): void;
  dispose(): void;
}

const INITIAL_CHECK_DELAY_MS = 12_000;
const CHECK_INTERVAL_MS = 2 * 60 * 60 * 1000;

export function createUpdater(deps: UpdaterDeps): UpdaterController {
  let updateState: UpdateState = {
    status: 'idle',
    currentVersion: app.getVersion(),
  };
  let initialCheckTimer: NodeJS.Timeout | null = null;
  let updateCheckInterval: NodeJS.Timeout | null = null;
  let isSetup = false;
  let ipcRegistered = false;

  function setup(): void {
    if (isSetup) return;
    isSetup = true;

    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      updateState = { ...updateState, status: 'checking', errorMessage: undefined };
      deps.broadcastState();
    });

    autoUpdater.on('update-available', (info) => {
      updateState = {
        ...updateState,
        status: 'available',
        latestVersion: info.version,
        checkedAt: Date.now(),
        errorMessage: undefined,
      };
      deps.broadcastState();

      if (Notification.isSupported()) {
        const notif = new Notification({
          title: 'TOONHUB Sip & Rest 发现新版本',
          body: `新版本 v${info.version} 已发布，点击打开主界面一键更新。`,
        });
        notif.on('click', () => deps.showMainWindow());
        notif.show();
      }
    });

    autoUpdater.on('update-not-available', (info) => {
      updateState = {
        ...updateState,
        status: 'not-available',
        latestVersion: info.version,
        checkedAt: Date.now(),
        errorMessage: undefined,
      };
      deps.broadcastState();
    });

    autoUpdater.on('download-progress', (progress) => {
      updateState = {
        ...updateState,
        status: 'downloading',
        progressPercent: Math.round(progress.percent),
      };
      deps.broadcastState();
    });

    autoUpdater.on('update-downloaded', (info) => {
      updateState = {
        ...updateState,
        status: 'downloaded',
        latestVersion: info.version,
        progressPercent: 100,
      };
      deps.broadcastState();

      if (Notification.isSupported()) {
        const notif = new Notification({
          title: '新版本已下载完成',
          body: `v${info.version} 已准备就绪，打开主界面点击「立即重启安装」即可升级。`,
        });
        notif.on('click', () => deps.showMainWindow());
        notif.show();
      }
    });

    autoUpdater.on('error', (err) => {
      updateState = {
        ...updateState,
        status: 'error',
        checkedAt: Date.now(),
        errorMessage: err?.message ? String(err.message).slice(0, 140) : '检查更新失败，请稍后重试',
      };
      deps.broadcastState();
    });

    if (app.isPackaged) {
      initialCheckTimer = setTimeout(() => {
        initialCheckTimer = null;
        autoUpdater.checkForUpdates().catch(() => {});
      }, INITIAL_CHECK_DELAY_MS);
      updateCheckInterval = setInterval(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, CHECK_INTERVAL_MS);
    }
  }

  function registerIpcHandlers(): void {
    if (ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle('update:check', async () => {
      if (!app.isPackaged) {
        updateState = {
          ...updateState,
          status: 'error',
          checkedAt: Date.now(),
          errorMessage: '当前为本地开发运行模式；打包安装 .exe 后将自动从 GitHub Releases 检查更新。',
        };
        deps.broadcastState();
        return deps.getRuntimeState();
      }
      try {
        await autoUpdater.checkForUpdates();
      } catch (err) {
        updateState = {
          ...updateState,
          status: 'error',
          checkedAt: Date.now(),
          errorMessage: err instanceof Error ? err.message : '检查更新失败',
        };
        deps.broadcastState();
      }
      return deps.getRuntimeState();
    });

    ipcMain.handle('update:download', async () => {
      if (!app.isPackaged) return deps.getRuntimeState();
      updateState = { ...updateState, status: 'downloading', progressPercent: 0 };
      deps.broadcastState();
      autoUpdater.downloadUpdate().catch((err) => {
        updateState = {
          ...updateState,
          status: 'error',
          errorMessage: err instanceof Error ? err.message : '下载更新失败',
        };
        deps.broadcastState();
      });
      return deps.getRuntimeState();
    });

    ipcMain.handle('update:install', () => {
      if (!app.isPackaged) return;
      deps.markQuitting();
      autoUpdater.quitAndInstall(false, true);
    });
  }

  function dispose(): void {
    if (initialCheckTimer !== null) {
      if (typeof clearTimeout === 'function') {
        clearTimeout(initialCheckTimer);
      }
      initialCheckTimer = null;
    }
    if (updateCheckInterval !== null) {
      clearInterval(updateCheckInterval);
      updateCheckInterval = null;
    }
  }

  return {
    getState: () => ({ ...updateState }),
    setup,
    registerIpcHandlers,
    dispose,
  };
}
