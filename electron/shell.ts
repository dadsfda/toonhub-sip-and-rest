import {
  app,
  BrowserWindow,
  Menu,
  MenuItemConstructorOptions,
  nativeImage,
  screen,
  Tray,
} from 'electron';
import { DisplayInfo } from '../shared/types';
import { PauseChoice, resolveNextWorkStart, tomorrowMorning } from './activity';
import { formatDateKey, LocalStore } from './store';

export interface PauseSummary {
  paused: boolean;
  userPaused: boolean;
  label: string;
}

export interface ShellDeps {
  getStore: () => LocalStore;
  getRendererUrl: (hash: string) => string;
  getPreloadPath: () => string;
  isQuitting: () => boolean;
  markQuitting: () => void;
  broadcastState: (countdownOnly?: boolean) => void;
  getPauseSummary: () => PauseSummary;
  isOutsideWorkHours: () => boolean;
  togglePet: () => void;
  checkInEvent: (eventId: string, allowGoalToast?: boolean) => void;
  startTimedEvent: (eventId: string) => void;
  setUserPause: (choice: PauseChoice) => void;
}

export interface ShellController {
  createMainWindow(): void;
  showMainWindow(): void;
  getMainWindow(): BrowserWindow | null;
  isMainWebContents(sender: Electron.WebContents): boolean;
  initTray(): void;
  updateTrayMenu(): void;
  getTrayDay(): string;
  listDisplays(): DisplayInfo[];
  applyLaunchAtStartup(enabled: boolean): void;
}

// Pre-rendered 32x32 PNG of the droplet tray icon (Electron nativeImage does not support SVG data URLs)
const TRAY_ICON_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAABFhJREFUWEe1V/1rW1UYfs65rV/VdtTVxc7UjRZcxj60la6jaqsyZdAllLLBUGQg+g/shzpREUREpOBk4th0WhNX1iyGSEVkuibOSp123eq6Urclju4j+2CrobW63HuO3JvcNvfmfpz4cX+55NyT8z7nfZ/n/SCweF6JZfyEyZsJ5FbKuVfiShnlCigYtDfPv9XfbGFdAgNhCtS3uk8CkwlTpiiUIYmT8NZtT3xhNkcKF16KTjdRih6Js7YiQ+qBnIHkDi4GYgZmvT/BibJ9y7aOEd3uPIAdsVk/RTZCmFL2LwzkgJkAGoEzmYJ3BZ4PaN7QAKg3lygZpjauVg+wDUHBzbUQ5G/utF/iTAZXWjpe2DKiAXg5Nh2nTGkTPUDngOapAg4YuGECZhHSxMYXt7YTjXBcjv1PMbcOSd5T5WAB8mr0epBCedYKgPlGZhJW3lEGwhnmZucMpNT2IUdal3ND5LXolaQEvlyTjc5y9Y8okJsNBzo2+ABwHPr6hCNH7NWjpMjrn1/O/hOdr2v0YpWvVlPTxKkpHP9pcj4/iHJJJSN5I3KR67IR1fky7yI8+dgDhpwyNHgcl86lBWRoTGTkzYNT8wDcYq5+v0UCOjc9iDsrbjUA+GNmDt9EE2DZm8ZM6SJT8tbBc7wUnTc31mGlb6lVBsfZ8STGfxwzhMKN3OTtcJI76rdA59VVtyGwqdHSuL6YiBzC7I1pS/ZbhZi803+Gi6beR1oaUN/gcQRw/tcUxr87asyINirSyNpzYFKIhJUV5ejsXOdoXP94pC+GvzIZrWi5pWby7oEJxxDoB6xdU4fVa5cJAUiNjOG3n0eLi5KpXKuhJzv7Ti54wGKDXlSeee5xIeP6pvjufULlm+zqG3OV4eLqCjzd0VwSgGPhKOauXTWmaIuQkPf3j7qScIXvPjzUvKIkAKnvf0B6LJ+inUi4e//IPAfsSFPfUIum1lUlATg7OIhrE6e0cu2kMrIndNQ2BHp+qKq8HU91tZcE4MRnIdy8cd29SH0YGhaS4aMb1+Nuz2IhEJkLFzAZjYjJcF9wqMgDVvW8tm4JHt6wXgjA6S8HkEmetpahqWUjvcEjWcqZfdtd0Cesbm2E11fvCOLKyV9wPv6tWyOSa9vVcvxpbzxJwbSGpLDXs8tgnuVLcf+alahaUmMAMpNOIz16DL+fmSyeH/INjqHh4QoIWIqEegeDkktLZlVE7qquwqJ77wHhHDOXLuLPq5eFYm66aIj0fXLYT3k2JjJwiOR2UU/mJice0Nry8MdfxSlX2ooGCpEJyEXnhfOByZMJT/d77RqA/r0DTeVUGRYlo2j5tuuKVfJJPNtSs+OD3GCiPrGPYn6JyxHCc6OZgYROqVRgEjIMMlyRJbCumu5dC6OZDmJgb3+TxJUemh9O/+uYU7BEGctuV2+u2zRMx/ri4T1BP2dss6SO54x5KXJ5wjx+27VyBV22TLgyJYENUc7Cnu6dReP535eE9SY8Sp4tAAAAAElFTkSuQmCC';

function createTrayIcon(): Electron.NativeImage {
  return nativeImage.createFromDataURL(TRAY_ICON_PNG_DATA_URL);
}

export function listDisplays(): DisplayInfo[] {
  const primaryId = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d, idx) => {
    const isPrimary = d.id === primaryId;
    const { width, height } = d.bounds ?? d.workArea;
    const scale = d.scaleFactor ?? 1;
    return {
      id: d.id,
      isPrimary,
      width,
      height,
      scaleFactor: scale,
      label: `${isPrimary ? '主屏' : `副屏 ${idx + 1}`}（${width}×${height}${scale !== 1 ? ` · ${Math.round(scale * 100)}%` : ''}）`,
    };
  });
}

export function applyLaunchAtStartup(enabled: boolean): void {
  if (process.platform === 'win32') {
    app.setLoginItemSettings({
      openAtLogin: enabled,
    });
  }
}

export function createShell(deps: ShellDeps): ShellController {
  let mainWindow: BrowserWindow | null = null;
  let tray: Tray | null = null;
  let trayDay = '';

  function getMainWindow(): BrowserWindow | null {
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
  }

  function isMainWebContents(sender: Electron.WebContents): boolean {
    const win = getMainWindow();
    return Boolean(win && sender === win.webContents);
  }

  function createMainWindow(): void {
    const win = new BrowserWindow({
      width: 1140,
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
        preload: deps.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    mainWindow = win;

    win.on('show', () => deps.broadcastState(true));
    win.loadURL(deps.getRendererUrl('main'));

    win.once('ready-to-show', () => {
      if (mainWindow === win && !win.isDestroyed()) {
        win.show();
      }
    });

    win.on('close', (event) => {
      const settings = deps.getStore().getSettings();
      if (!deps.isQuitting() && settings.minimizeToTray) {
        event.preventDefault();
        win.hide();
      }
    });

    win.on('closed', () => {
      if (mainWindow === win) {
        mainWindow = null;
      }
    });
  }

  function showMainWindow(): void {
    const win = getMainWindow();
    if (!win) {
      createMainWindow();
      return;
    }
    if (win.isMinimized()) {
      win.restore();
    }
    win.show();
    win.focus();
  }

  function initTray(): void {
    if (tray) return;
    tray = new Tray(createTrayIcon());
    tray.on('double-click', () => showMainWindow());
    tray.on('click', () => showMainWindow());
    updateTrayMenu();
  }

  function updateTrayMenu(): void {
    if (!tray) return;
    const store = deps.getStore();
    const pause = deps.getPauseSummary();
    trayDay = formatDateKey();
    const events = store.getEvents();
    const enabledEvents = events
      .filter((e) => e.enabled)
      .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);

    const focused =
      store.getEventById(store.getSettings().focusedEventId) ?? enabledEvents[0] ?? events[0];
    let tooltipSummary = `已启用 ${enabledEvents.length} 个提醒`;
    if (focused) {
      const todayCnt = store.getTodayEventCount(focused.id);
      const effectiveGoal = store.getEffectiveDailyGoal(focused);
      const stoppedSuffix = store.isEventStoppedToday(focused) ? ' · 今日已停' : '';
      if (effectiveGoal > 0) {
        tooltipSummary = `${focused.name} ${todayCnt}/${effectiveGoal} ${focused.completion.unit}${stoppedSuffix}`;
      } else {
        tooltipSummary = `${focused.name} 今日 ${todayCnt} ${focused.completion.unit}`;
      }
    }
    tray.setToolTip(`TOONHUB Sip & Rest | ${tooltipSummary}${pause.paused ? ' (' + pause.label + ')' : ''}`);

    const eventItems: MenuItemConstructorOptions[] = enabledEvents.slice(0, 5).map((ev) => {
      const todayCnt = store.getTodayEventCount(ev.id);
      const effectiveGoal = store.getEffectiveDailyGoal(ev);
      const stoppedTag = store.isEventStoppedToday(ev) ? ' · 今日已停' : '';
      const goalPart =
        effectiveGoal > 0
          ? ` (${todayCnt}/${effectiveGoal}${ev.completion.unit}${stoppedTag})`
          : todayCnt > 0
          ? ` (今日${todayCnt}${ev.completion.unit})`
          : '';

      if (ev.completion.mode === 'check_in') {
        return {
          label: `${ev.name}${goalPart} · ${ev.completion.actionLabel}`,
          click: () => deps.checkInEvent(ev.id, true),
        };
      }
      return {
        label: `${ev.name}${goalPart} · ${ev.completion.actionLabel}`,
        click: () => deps.startTimedEvent(ev.id),
      };
    });

    const settings = store.getSettings();
    const nextWork = resolveNextWorkStart(new Date(), settings.workHoursEnabled, settings.workHours);
    const tomorrow = tomorrowMorning();
    const nextWorkDiffers = nextWork && nextWork.getTime() !== tomorrow.getTime();
    const formatDateTime = (d: Date) =>
      `${d.toLocaleDateString('zh-CN')} ${d.toTimeString().slice(0, 5)}`;

    const template: MenuItemConstructorOptions[] = [
      {
        label: `TOONHUB · ${pause.paused ? pause.label : deps.isOutsideWorkHours() ? '非工作时段（间隔已冻结）' : `运行中 (${enabledEvents.length} 项)`}`,
        enabled: false,
      },
      { type: 'separator' },
      {
        label: '打开主界面',
        click: () => showMainWindow(),
      },
      {
        label: '显示轻桌宠',
        type: 'checkbox',
        checked: settings.pet.enabled,
        click: () => deps.togglePet(),
      },
      ...(eventItems.length > 0 ? [{ type: 'separator' as const }, ...eventItems] : []),
      { type: 'separator' },
      ...(pause.userPaused ? [{ label: '立即恢复', click: () => deps.setUserPause(null) }] : []),
      {
        label: pause.userPaused ? '更改暂停时长' : '暂停提醒',
        submenu: [
          ...([15, 30, 60, 120] as const).map((minutes) => ({
            label: minutes < 60 ? minutes + ' 分钟' : minutes / 60 + ' 小时',
            click: () => deps.setUserPause(minutes),
          })),
          {
            label: '暂停至明天 ' + formatDateTime(tomorrow),
            click: () => deps.setUserPause('tomorrow'),
          },
          ...(nextWorkDiffers && nextWork
            ? [
                {
                  label: '暂停至下个工作时段 ' + formatDateTime(nextWork),
                  click: () => deps.setUserPause('next-work' as PauseChoice),
                },
              ]
            : []),
          { label: '一直暂停（本次运行）', click: () => deps.setUserPause('indefinite') },
        ],
      },
      { type: 'separator' },
      {
        label: '退出应用',
        click: () => {
          deps.markQuitting();
          app.quit();
        },
      },
    ];

    tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  return {
    createMainWindow,
    showMainWindow,
    getMainWindow,
    isMainWebContents,
    initTray,
    updateTrayMenu,
    getTrayDay: () => trayDay,
    listDisplays,
    applyLaunchAtStartup,
  };
}
