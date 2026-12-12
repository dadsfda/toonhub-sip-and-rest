import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  Notification,
  screen,
  Tray,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';
import {
  AppSettings,
  OverlayState,
  RuntimeState,
  ToastPayload,
  UpdateState,
} from '../shared/types';
import { LocalStore } from './store';

const DEV_SERVER_URL = 'http://localhost:5178';
const isDev = process.env.VITE_DEV_SERVER === '1';

let store: LocalStore;
let mainWindow: BrowserWindow | null = null;
let toastWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

let paused = false;
let waterRemainingSec = 45 * 60;
let breakRemainingSec = 60 * 60;
let activeToast: ToastPayload | null = null;
let pendingWaterToast = false;
let pendingBreakToast = false;
let celebrateUntil = 0;
let updateState: UpdateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
};
let overlayState: OverlayState = {
  active: false,
  remainingSec: 0,
  totalSec: 5 * 60,
  strictMode: false,
};

let tickInterval: NodeJS.Timeout | null = null;
let updateCheckInterval: NodeJS.Timeout | null = null;

function getRendererUrl(hash: string): string {
  if (isDev) {
    return `${DEV_SERVER_URL}/#${hash}`;
  }
  const indexPath = path.join(__dirname, '../dist/index.html');
  return `file://${indexPath.replace(/\\/g, '/')}#${hash}`;
}

function createTrayIcon(): Electron.NativeImage {
  // Crisp 32x32 droplet/signal icon SVG rendered as data URL for zero external file dependencies
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#6EB5FF"/>
        <stop offset="100%" stop-color="#F4845F"/>
      </linearGradient>
    </defs>
    <rect width="32" height="32" rx="9" fill="url(#g)"/>
    <path d="M16 6.5C16 6.5 9.5 14.3 9.5 18.8C9.5 22.5 12.4 25.5 16 25.5C19.6 25.5 22.5 22.5 22.5 18.8C22.5 14.3 16 6.5 16 6.5Z" fill="#FFFFFF"/>
    <circle cx="13.8" cy="18.2" r="1.4" fill="#2A2A2A"/>
    <circle cx="18.2" cy="18.2" r="1.4" fill="#2A2A2A"/>
    <path d="M14.2 21.1C15.1 22 16.9 22 17.8 21.1" stroke="#2A2A2A" stroke-width="1.3" stroke-linecap="round" fill="none"/>
  </svg>`;
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
  return nativeImage.createFromDataURL(dataUrl).resize({ width: 20, height: 20 });
}

function getRuntimeState(): RuntimeState {
  const data = store.getData();
  return {
    paused,
    waterRemainingSec,
    breakRemainingSec,
    activeToast,
    overlay: { ...overlayState },
    celebrateUntil,
    update: { ...updateState },
    settings: data.settings,
    waterLogs: data.waterLogs,
    breakLogs: data.breakLogs,
  };
}

function broadcastState(): void {
  const state = getRuntimeState();
  for (const win of [mainWindow, toastWindow, overlayWindow]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('state:update', state);
    }
  }
  updateTrayMenu();
}

function updateTrayMenu(): void {
  if (!tray) return;
  const settings = store.getSettings();
  const todayCups = store.getTodayWaterCount();
  tray.setToolTip(
    `TOONHUB Sip & Rest | 今日 ${todayCups}/${settings.dailyWaterGoalCups} 杯${paused ? ' (已暂停)' : ''}`
  );
  const menu = Menu.buildFromTemplate([
    {
      label: `今日饮水：${todayCups} / ${settings.dailyWaterGoalCups} 杯`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: '打开主界面',
      click: () => showMainWindow(),
    },
    {
      label: '喝了一杯 (+1)',
      click: () => {
        handleDrinkCup();
      },
    },
    {
      label: '立即开始休息',
      click: () => {
        startBreakOverlay();
      },
    },
    {
      label: paused ? '恢复提醒' : '暂停全部提醒',
      click: () => {
        paused = !paused;
        broadcastState();
      },
    },
    { type: 'separator' },
    {
      label: '退出应用',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function showMainWindow(): void {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 940,
    minHeight: 640,
    show: false,
    backgroundColor: '#F4845F',
    title: 'TOONHUB Sip & Rest',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: '#ffffff',
      height: 36,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.loadURL(getRendererUrl('main'));

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('close', (event) => {
    const settings = store.getSettings();
    if (!isQuitting && settings.minimizeToTray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function showToastWindow(kind: 'water' | 'break'): void {
  activeToast = { kind, triggeredAt: Date.now() };
  const display = screen.getPrimaryDisplay();
  const { width: workWidth, height: workHeight, x: workX, y: workY } = display.workArea;
  const toastW = 420;
  const toastH = 260;
  const posX = workX + workWidth - toastW - 18;
  const posY = workY + workHeight - toastH - 16;

  if (!toastWindow || toastWindow.isDestroyed()) {
    toastWindow = new BrowserWindow({
      width: toastW,
      height: toastH,
      x: posX,
      y: posY,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      alwaysOnTop: true,
      skipTaskbar: true,
      focusable: true,
      show: false,
      hasShadow: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    toastWindow.loadURL(getRendererUrl('toast'));
    toastWindow.once('ready-to-show', () => {
      toastWindow?.setAlwaysOnTop(true, 'floating');
      toastWindow?.showInactive();
      broadcastState();
    });
    toastWindow.on('closed', () => {
      toastWindow = null;
    });
  } else {
    toastWindow.setPosition(posX, posY);
    toastWindow.setAlwaysOnTop(true, 'floating');
    toastWindow.showInactive();
    broadcastState();
  }
}

function closeToastWindow(showQueued = true): void {
  activeToast = null;
  if (toastWindow && !toastWindow.isDestroyed()) {
    toastWindow.hide();
  }
  if (showQueued) {
    if (pendingWaterToast) {
      pendingWaterToast = false;
      showToastWindow('water');
      return;
    }
    if (pendingBreakToast) {
      pendingBreakToast = false;
      showToastWindow('break');
      return;
    }
  }
  broadcastState();
}

function startBreakOverlay(): void {
  pendingBreakToast = false;
  closeToastWindow(false);
  const settings = store.getSettings();
  const totalSec = Math.max(10, settings.breakDurationMin * 60);
  const strictMode = settings.useFullscreenOverlay && settings.strictMode;

  overlayState = {
    active: true,
    remainingSec: totalSec,
    totalSec,
    strictMode,
  };

  const display = screen.getPrimaryDisplay();
  const { x, y, width, height } = display.bounds;

  if (!overlayWindow || overlayWindow.isDestroyed()) {
    overlayWindow = new BrowserWindow({
      x,
      y,
      width,
      height,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      fullscreen: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      closable: !strictMode,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    overlayWindow.loadURL(getRendererUrl('overlay'));
    overlayWindow.once('ready-to-show', () => {
      overlayWindow?.setAlwaysOnTop(true, 'screen-saver');
      overlayWindow?.show();
      overlayWindow?.focus();
      broadcastState();
    });
    overlayWindow.on('close', (e) => {
      if (overlayState.active && overlayState.strictMode && !isQuitting) {
        e.preventDefault();
      }
    });
    overlayWindow.on('closed', () => {
      overlayWindow = null;
    });
  } else {
    overlayWindow.setBounds({ x, y, width, height });
    overlayWindow.setClosable(!strictMode);
    overlayWindow.setAlwaysOnTop(true, 'screen-saver');
    overlayWindow.setFullScreen(true);
    overlayWindow.show();
    overlayWindow.focus();
    broadcastState();
  }
}

function endBreakOverlay(status: 'completed' | 'skipped', snoozeMinutes?: number): void {
  const settings = store.getSettings();
  const elapsedSec = Math.max(1, overlayState.totalSec - overlayState.remainingSec);

  if (snoozeMinutes && snoozeMinutes > 0) {
    breakRemainingSec = snoozeMinutes * 60;
  } else {
    store.addBreakLog(status, status === 'completed' ? overlayState.totalSec : elapsedSec);
    breakRemainingSec = settings.breakIntervalMin * 60;
  }

  overlayState = {
    active: false,
    remainingSec: 0,
    totalSec: settings.breakDurationMin * 60,
    strictMode: false,
  };

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setClosable(true);
    overlayWindow.setFullScreen(false);
    overlayWindow.hide();
  }

  broadcastState();
}

function handleDrinkCup(): RuntimeState {
  const settings = store.getSettings();
  store.addWaterLog();
  waterRemainingSec = settings.waterIntervalMin * 60;
  pendingWaterToast = false;
  celebrateUntil = Date.now() + 4500;
  if (activeToast?.kind === 'water') {
    closeToastWindow();
  } else {
    broadcastState();
  }
  return getRuntimeState();
}

function startTimerLoop(): void {
  if (tickInterval) clearInterval(tickInterval);
  tickInterval = setInterval(() => {
    const settings = store.getSettings();

    if (overlayState.active) {
      overlayState.remainingSec -= 1;
      if (overlayState.remainingSec <= 0) {
        endBreakOverlay('completed');
        return;
      }
      broadcastState();
      return;
    }

    if (paused) return;

    let changed = false;

    if (settings.waterEnabled && !pendingWaterToast && activeToast?.kind !== 'water') {
      waterRemainingSec = Math.max(0, waterRemainingSec - 1);
      changed = true;
      if (waterRemainingSec <= 0) {
        if (!activeToast) {
          showToastWindow('water');
        } else {
          pendingWaterToast = true;
        }
      }
    }

    if (settings.breakEnabled && !pendingBreakToast && activeToast?.kind !== 'break') {
      breakRemainingSec = Math.max(0, breakRemainingSec - 1);
      changed = true;
      if (breakRemainingSec <= 0) {
        if (settings.useFullscreenOverlay) {
          startBreakOverlay();
          return;
        } else if (!activeToast) {
          showToastWindow('break');
        } else {
          pendingBreakToast = true;
        }
      }
    }

    if (celebrateUntil > 0 && Date.now() > celebrateUntil) {
      celebrateUntil = 0;
      changed = true;
    }

    if (changed) {
      broadcastState();
    }
  }, 1000);
}

function applyLaunchAtStartup(enabled: boolean): void {
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
    });
  }
}

function setupAutoUpdater(): void {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    updateState = {
      ...updateState,
      status: 'checking',
      errorMessage: undefined,
    };
    broadcastState();
  });

  autoUpdater.on('update-available', (info) => {
    updateState = {
      ...updateState,
      status: 'available',
      latestVersion: info.version,
      checkedAt: Date.now(),
      errorMessage: undefined,
    };
    broadcastState();

    if (Notification.isSupported()) {
      const notif = new Notification({
        title: 'TOONHUB Sip & Rest 发现新版本',
        body: `新版本 v${info.version} 已发布，点击打开主界面一键更新。`,
      });
      notif.on('click', () => showMainWindow());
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
    broadcastState();
  });

  autoUpdater.on('download-progress', (progress) => {
    updateState = {
      ...updateState,
      status: 'downloading',
      progressPercent: Math.round(progress.percent),
    };
    broadcastState();
  });

  autoUpdater.on('update-downloaded', (info) => {
    updateState = {
      ...updateState,
      status: 'downloaded',
      latestVersion: info.version,
      progressPercent: 100,
    };
    broadcastState();

    if (Notification.isSupported()) {
      const notif = new Notification({
        title: '新版本已下载完成',
        body: `v${info.version} 已准备就绪，打开主界面点击「立即重启安装」即可升级。`,
      });
      notif.on('click', () => showMainWindow());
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
    broadcastState();
  });

  if (app.isPackaged) {
    // Check 12 seconds after launch, then every 2 hours
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 12_000);
    updateCheckInterval = setInterval(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 2 * 60 * 60 * 1000);
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('state:get', () => getRuntimeState());

  ipcMain.handle('water:drink', () => handleDrinkCup());

  ipcMain.handle('water:undo', () => {
    store.undoLastWaterLogToday();
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('water:delete', (_e, id: string) => {
    store.deleteWaterLog(id);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('break:delete', (_e, id: string) => {
    store.deleteBreakLog(id);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('timer:toggle-pause', () => {
    paused = !paused;
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('timer:reset-water', () => {
    waterRemainingSec = store.getSettings().waterIntervalMin * 60;
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('timer:reset-break', () => {
    breakRemainingSec = store.getSettings().breakIntervalMin * 60;
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('break:start-now', () => {
    startBreakOverlay();
    return getRuntimeState();
  });

  ipcMain.handle('break:complete-now', () => {
    if (overlayState.active) {
      endBreakOverlay('completed');
    } else {
      const settings = store.getSettings();
      store.addBreakLog('completed', settings.breakDurationMin * 60);
      breakRemainingSec = settings.breakIntervalMin * 60;
      closeToastWindow();
    }
    return getRuntimeState();
  });

  ipcMain.handle('break:skip', () => {
    if (overlayState.active) {
      if (overlayState.strictMode) return getRuntimeState();
      endBreakOverlay('skipped');
    } else {
      const settings = store.getSettings();
      store.addBreakLog('skipped', 0);
      breakRemainingSec = settings.breakIntervalMin * 60;
      closeToastWindow();
    }
    return getRuntimeState();
  });

  ipcMain.handle('toast:snooze', (_e, kind: 'water' | 'break', minutes = 5) => {
    if (kind === 'water') {
      waterRemainingSec = minutes * 60;
    } else {
      breakRemainingSec = minutes * 60;
    }
    closeToastWindow();
    return getRuntimeState();
  });

  ipcMain.handle('toast:dismiss', (_e, kind: 'water' | 'break') => {
    const settings = store.getSettings();
    if (kind === 'water') {
      waterRemainingSec = settings.waterIntervalMin * 60;
    } else {
      store.addBreakLog('skipped', 0);
      breakRemainingSec = settings.breakIntervalMin * 60;
    }
    closeToastWindow();
    return getRuntimeState();
  });

  ipcMain.handle('overlay:snooze', (_e, minutes = 5) => {
    if (overlayState.strictMode) return getRuntimeState();
    endBreakOverlay('skipped', minutes);
    return getRuntimeState();
  });

  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const next = store.updateSettings(partial);

    if (partial.waterIntervalMin !== undefined && partial.waterIntervalMin !== prev.waterIntervalMin) {
      waterRemainingSec = next.waterIntervalMin * 60;
    }
    if (partial.breakIntervalMin !== undefined && partial.breakIntervalMin !== prev.breakIntervalMin) {
      breakRemainingSec = next.breakIntervalMin * 60;
    }
    if (partial.launchAtStartup !== undefined && partial.launchAtStartup !== prev.launchAtStartup) {
      applyLaunchAtStartup(next.launchAtStartup);
    }

    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('test:toast', (_e, kind: 'water' | 'break') => {
    showToastWindow(kind);
  });

  ipcMain.handle('test:overlay', () => {
    startBreakOverlay();
  });

  ipcMain.handle('logs:clear', () => {
    store.clearAllLogs();
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('logs:export', async () => {
    const res = await dialog.showSaveDialog({
      title: '导出健康打卡数据',
      defaultPath: `toonhub-sip-and-rest-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    fs.writeFileSync(res.filePath, JSON.stringify(store.getData(), null, 2), 'utf-8');
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('update:check', async () => {
    if (!app.isPackaged) {
      updateState = {
        ...updateState,
        status: 'error',
        checkedAt: Date.now(),
        errorMessage: '当前为本地开发运行模式；打包安装 .exe 后将自动从 GitHub Releases 检查更新。',
      };
      broadcastState();
      return getRuntimeState();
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
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('update:download', async () => {
    if (!app.isPackaged) return getRuntimeState();
    updateState = {
      ...updateState,
      status: 'downloading',
      progressPercent: 0,
    };
    broadcastState();
    autoUpdater.downloadUpdate().catch((err) => {
      updateState = {
        ...updateState,
        status: 'error',
        errorMessage: err instanceof Error ? err.message : '下载更新失败',
      };
      broadcastState();
    });
    return getRuntimeState();
  });

  ipcMain.handle('update:install', () => {
    if (!app.isPackaged) return;
    isQuitting = true;
    autoUpdater.quitAndInstall(false, true);
  });
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--test-water')) {
      showToastWindow('water');
      return;
    }
    if (argv.includes('--test-break')) {
      showToastWindow('break');
      return;
    }
    showMainWindow();
  });

  app.whenReady().then(() => {
    store = new LocalStore();
    const settings = store.getSettings();
    waterRemainingSec = settings.waterIntervalMin * 60;
    breakRemainingSec = settings.breakIntervalMin * 60;

    tray = new Tray(createTrayIcon());
    tray.on('double-click', () => showMainWindow());
    tray.on('click', () => showMainWindow());
    updateTrayMenu();

    registerIpcHandlers();
    setupAutoUpdater();
    createMainWindow();
    startTimerLoop();

    if (process.argv.includes('--test-water')) {
      setTimeout(() => showToastWindow('water'), 1200);
    } else if (process.argv.includes('--test-break')) {
      setTimeout(() => showToastWindow('break'), 1200);
    }

    // Emergency escape shortcut for strict fullscreen overlay
    globalShortcut.register('CommandOrControl+Shift+Alt+E', () => {
      if (overlayState.active) {
        overlayState.strictMode = false;
        endBreakOverlay('skipped');
      }
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (tickInterval) clearInterval(tickInterval);
    if (updateCheckInterval) clearInterval(updateCheckInterval);
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
