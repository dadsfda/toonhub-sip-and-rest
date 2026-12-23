import { app, dialog, globalShortcut, powerMonitor, protocol, screen } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { BUILTIN_BREAK_ID, BUILTIN_WATER_ID } from '../shared/types';
import { createAppIpc } from './appIpc';
import { createCustomCharacters } from './characters';
import { createDesktopPet } from './desktopPet';
import { createReminderIpc } from './reminders/ipc';
import { createReminderRuntime } from './reminders/runtime';
import { createReminderWindows } from './reminders/windows';
import { createRuntimeState } from './runtimeState';
import { createShell } from './shell';
import { LocalStore } from './store';
import { createUpdater } from './updater';

// Select the profile before Chromium initializes its session and single-instance lock.
if (!app.isPackaged && !app.commandLine.hasSwitch('user-data-dir')) {
  const devDir = path.join(app.getPath('appData'), 'toonhub-sip-and-rest-dev');
  fs.mkdirSync(devDir, { recursive: true });
  app.setPath('userData', devDir);
  app.setPath('sessionData', devDir);
}

if (protocol?.registerSchemesAsPrivileged) {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: 'sip-asset',
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: false },
    },
  ]);
}

const DEV_SERVER_URL = 'http://localhost:5178';
const isDev = process.env.VITE_DEV_SERVER === '1';

let store: LocalStore;
let isQuitting = false;

function getRendererUrl(hash: string): string {
  if (isDev) {
    return `${DEV_SERVER_URL}/#${hash}`;
  }
  const indexPath = path.join(__dirname, '../dist/index.html');
  return `file://${indexPath.replace(/\\/g, '/')}#${hash}`;
}

function getPreloadPath(): string {
  return path.join(__dirname, 'preload.cjs');
}

const getRuntimeState = () => runtimeState.getRuntimeState();
const broadcastState = (countdownOnly = false) => runtimeState.broadcastState(countdownOnly);

const shell = createShell({
  getStore: () => store,
  getRendererUrl,
  getPreloadPath,
  isQuitting: () => isQuitting,
  markQuitting: () => {
    isQuitting = true;
  },
  broadcastState,
  getPauseSummary: () => reminders.getPauseSummary(),
  isOutsideWorkHours: () => reminders.isOutsideWorkHours(),
  togglePet: () => {
    desktopPet.updateSettings({ enabled: !store.getSettings().pet.enabled });
  },
  checkInEvent: (eventId, allowGoalToast) => {
    reminders.checkInEvent(eventId, allowGoalToast);
  },
  startTimedEvent: (eventId) => {
    reminders.startEventOverlay(eventId);
  },
  setUserPause: (choice) => {
    reminders.setUserPause(choice);
  },
});

const updater = createUpdater({
  getRuntimeState,
  broadcastState,
  showMainWindow: () => shell.showMainWindow(),
  markQuitting: () => {
    isQuitting = true;
  },
});

const customCharacters = createCustomCharacters({
  getStore: () => store,
  getRuntimeState,
  broadcastState,
  onCharacterDeleted: (id) => reminders.forgetCharacterRounds(id),
});

const desktopPet = createDesktopPet({
  getStore: () => store,
  getRendererUrl,
  getPreloadPath,
  getRuntimeState,
  getCountdownSignature: () => reminders.getPetCountdownSignature(),
  isOverlayActive: () => reminders.isOverlayActive(),
  isMainWebContents: (sender) => shell.isMainWebContents(sender),
  broadcastState,
  showMainWindow: () => shell.showMainWindow(),
  checkInEvent: (eventId, allowGoalToast) => {
    reminders.checkInEvent(eventId, allowGoalToast);
  },
  startTimedEvent: (eventId) => {
    reminders.startEventOverlay(eventId);
  },
});

const reminderWindows = createReminderWindows({
  getSettings: () => store.getSettings(),
  getRendererUrl,
  getPreloadPath,
  isQuitting: () => isQuitting,
  isOverlayActive: () => reminders.isOverlayActive(),
  isOverlayStrictMode: () => reminders.isOverlayStrictMode(),
  getVisiblePetRectOnDisplay: (display) => desktopPet.getVisibleRectOnDisplay(display),
  onToastReady: () => reminders.revealToast(),
  onOverlayReady: () => reminders.revealOverlay(),
  onOverlayVisibilityChanged: () => desktopPet.syncVisibility(),
  onOverlayAbandoned: () => reminders.abandonOverlay(),
  broadcastState,
});

const reminders = createReminderRuntime({
  getStore: () => store,
  windows: reminderWindows,
  getTrayDay: () => shell.getTrayDay(),
  broadcastState,
});

const runtimeState = createRuntimeState({
  getStore: () => store,
  getReminderSnapshot: (now) => reminders.getSnapshot(now),
  getUpdateState: () => updater.getState(),
  listDisplays: () => shell.listDisplays(),
  getMainWindow: () => shell.getMainWindow(),
  getReminderBroadcastWindows: () => reminderWindows.getBroadcastWindows(),
  pushPetState: (countdownOnly, getState) => desktopPet.pushState(countdownOnly, getState),
  updateTrayMenu: () => shell.updateTrayMenu(),
});

const reminderIpc = createReminderIpc({
  getStore: () => store,
  runtime: reminders,
  getRuntimeState,
  isMainWebContents: (sender) => shell.isMainWebContents(sender),
  isPetWebContents: (sender) => desktopPet.isPetWebContents(sender),
});

const appIpc = createAppIpc({
  getStore: () => store,
  getRuntimeState,
  listDisplays: () => shell.listDisplays(),
  preparePetSettingsUpdate: (prevPet, patch) => desktopPet.prepareSettingsUpdate(prevPet, patch),
  applyPetSettingsChange: (prevPet, nextPet) => desktopPet.applySettingsChange(prevPet, nextPet),
  onReminderSettingsChanged: (prev, next) => reminders.handleSettingsChanged(prev, next),
  applyLaunchAtStartup: (enabled) => shell.applyLaunchAtStartup(enabled),
  broadcastState,
});

const onLock = () => reminders.onPower('locked', true);
const onUnlock = () => reminders.onPower('locked', false);
const onSuspend = () => reminders.onPower('suspended', true);
const onResume = () => reminders.onPower('suspended', false);

const onDisplayChange = () => {
  desktopPet.keepOnScreen();
  reminderWindows.keepToastOnScreen();
  if (reminders.isOverlayActive()) {
    reminderWindows.syncOverlayDisplays(reminders.isOverlayStrictMode());
  } else {
    broadcastState();
  }
};

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--test-water')) {
      reminders.triggerToast(BUILTIN_WATER_ID);
      return;
    }
    if (argv.includes('--test-break')) {
      reminders.triggerToast(BUILTIN_BREAK_ID);
      return;
    }
    shell.showMainWindow();
  });

  app.whenReady().then(() => {
    try {
      store = new LocalStore();
    } catch (error) {
      dialog.showErrorBox(
        '无法安全打开提醒数据',
        '为保护原始数据，应用已停止启动。请检查数据文件及目录权限。\\n' + String(error)
      );
      app.quit();
      return;
    }

    powerMonitor.on('lock-screen', onLock);
    powerMonitor.on('unlock-screen', onUnlock);
    powerMonitor.on('suspend', onSuspend);
    powerMonitor.on('resume', onResume);
    screen.on('display-added', onDisplayChange);
    screen.on('display-removed', onDisplayChange);
    screen.on('display-metrics-changed', onDisplayChange);

    customCharacters.registerProtocol();
    reminders.init();
    shell.initTray();

    appIpc.registerIpcHandlers();
    customCharacters.registerIpcHandlers();
    reminderIpc.registerIpcHandlers();
    updater.registerIpcHandlers();
    desktopPet.registerIpcHandlers();

    updater.setup();
    shell.createMainWindow();
    if (store.getSettings().pet.enabled) {
      desktopPet.syncVisibility();
    }
    reminders.startTimerLoop();

    if (process.argv.includes('--test-water')) {
      setTimeout(() => reminders.triggerToast(BUILTIN_WATER_ID), 1200);
    } else if (process.argv.includes('--test-break')) {
      setTimeout(() => reminders.triggerToast(BUILTIN_BREAK_ID), 1200);
    }

    // Emergency escape shortcut for strict fullscreen overlay
    globalShortcut.register('CommandOrControl+Shift+Alt+E', () => {
      reminders.emergencyExitOverlay();
    });
  });

  app.on('before-quit', () => {
    isQuitting = true;
    powerMonitor.off('lock-screen', onLock);
    powerMonitor.off('unlock-screen', onUnlock);
    powerMonitor.off('suspend', onSuspend);
    powerMonitor.off('resume', onResume);
    screen.off('display-added', onDisplayChange);
    screen.off('display-removed', onDisplayChange);
    screen.off('display-metrics-changed', onDisplayChange);
    reminders.dispose();
    desktopPet.dispose();
    updater.dispose();
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && isQuitting) {
      app.quit();
    }
  });
}
