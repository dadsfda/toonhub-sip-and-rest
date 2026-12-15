import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  MenuItemConstructorOptions,
  nativeImage,
  Notification,
  screen,
  Tray,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import fs from 'node:fs';
import path from 'node:path';
import { CHARACTERS } from '../shared/characters';
import {
  AppSettings,
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  EventRuntimeStatus,
  OverlayState,
  ReminderEvent,
  ReminderEventDraft,
  RuntimeState,
  ToastPayload,
  UpdateState,
} from '../shared/types';
import {
  ALL_WEEKDAYS,
  computeNextDailyOccurrence,
  normalizeHHMM,
} from '../shared/events';
import { formatDateKey, LocalStore } from './store';

const DEV_SERVER_URL = 'http://localhost:5178';
const isDev = process.env.VITE_DEV_SERVER === '1';
const DAILY_GRACE_WINDOW_MS = 15 * 60 * 1000; // 15 min grace window after sleep/restart

let store: LocalStore;
let mainWindow: BrowserWindow | null = null;
let toastWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;

let paused = false;
const intervalRemainingMap = new Map<string, number>();
const snoozedUntilMap = new Map<string, number>();
let activeToast: ToastPayload | null = null;
const pendingToastQueue: ToastPayload[] = [];
let celebrateUntil = 0;
let celebrateEventId: string | null = null;
let lastRolledCharId: CharacterId | null = null;

function pickRandomCharacterId(): CharacterId {
  const pool = CHARACTERS.filter((c) => c.id !== lastRolledCharId);
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? CHARACTERS[0];
  lastRolledCharId = chosen.id;
  return chosen.id;
}

let updateState: UpdateState = {
  status: 'idle',
  currentVersion: app.getVersion(),
};

let overlayState: OverlayState = {
  active: false,
  eventId: null,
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

// Pre-rendered 32x32 PNG of the droplet tray icon (Electron nativeImage does not support SVG data URLs)
const TRAY_ICON_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAABFhJREFUWEe1V/1rW1UYfs65rV/VdtTVxc7UjRZcxj60la6jaqsyZdAllLLBUGQg+g/shzpREUREpOBk4th0WhNX1iyGSEVkuibOSp123eq6Urclju4j+2CrobW63HuO3JvcNvfmfpz4cX+55NyT8z7nfZ/n/SCweF6JZfyEyZsJ5FbKuVfiShnlCigYtDfPv9XfbGFdAgNhCtS3uk8CkwlTpiiUIYmT8NZtT3xhNkcKF16KTjdRih6Js7YiQ+qBnIHkDi4GYgZmvT/BibJ9y7aOEd3uPIAdsVk/RTZCmFL2LwzkgJkAGoEzmYJ3BZ4PaN7QAKg3lygZpjauVg+wDUHBzbUQ5G/utF/iTAZXWjpe2DKiAXg5Nh2nTGkTPUDngOapAg4YuGECZhHSxMYXt7YTjXBcjv1PMbcOSd5T5WAB8mr0epBCedYKgPlGZhJW3lEGwhnmZucMpNT2IUdal3ND5LXolaQEvlyTjc5y9Y8okJsNBzo2+ABwHPr6hCNH7NWjpMjrn1/O/hOdr2v0YpWvVlPTxKkpHP9pcj4/iHJJJSN5I3KR67IR1fky7yI8+dgDhpwyNHgcl86lBWRoTGTkzYNT8wDcYq5+v0UCOjc9iDsrbjUA+GNmDt9EE2DZm8ZM6SJT8tbBc7wUnTc31mGlb6lVBsfZ8STGfxwzhMKN3OTtcJI76rdA59VVtyGwqdHSuL6YiBzC7I1pS/ZbhZi803+Gi6beR1oaUN/gcQRw/tcUxr87asyINirSyNpzYFKIhJUV5ejsXOdoXP94pC+GvzIZrWi5pWby7oEJxxDoB6xdU4fVa5cJAUiNjOG3n0eLi5KpXKuhJzv7Ti54wGKDXlSeee5xIeP6pvjufULlm+zqG3OV4eLqCjzd0VwSgGPhKOauXTWmaIuQkPf3j7qScIXvPjzUvKIkAKnvf0B6LJ+inUi4e//IPAfsSFPfUIum1lUlATg7OIhrE6e0cu2kMrIndNQ2BHp+qKq8HU91tZcE4MRnIdy8cd29SH0YGhaS4aMb1+Nuz2IhEJkLFzAZjYjJcF9wqMgDVvW8tm4JHt6wXgjA6S8HkEmetpahqWUjvcEjWcqZfdtd0Cesbm2E11fvCOLKyV9wPv6tWyOSa9vVcvxpbzxJwbSGpLDXs8tgnuVLcf+alahaUmMAMpNOIz16DL+fmSyeH/INjqHh4QoIWIqEegeDkktLZlVE7qquwqJ77wHhHDOXLuLPq5eFYm66aIj0fXLYT3k2JjJwiOR2UU/mJice0Nry8MdfxSlX2ooGCpEJyEXnhfOByZMJT/d77RqA/r0DTeVUGRYlo2j5tuuKVfJJPNtSs+OD3GCiPrGPYn6JyxHCc6OZgYROqVRgEjIMMlyRJbCumu5dC6OZDmJgb3+TxJUemh9O/+uYU7BEGctuV2+u2zRMx/ri4T1BP2dss6SO54x5KXJ5wjx+27VyBV22TLgyJYENUc7Cnu6dReP535eE9SY8Sp4tAAAAAElFTkSuQmCC';

function createTrayIcon(): Electron.NativeImage {
  return nativeImage.createFromDataURL(TRAY_ICON_PNG_DATA_URL);
}

function initEventTimer(ev: ReminderEvent): void {
  if (ev.schedule.type === 'interval') {
    intervalRemainingMap.set(ev.id, ev.schedule.intervalMin * 60);
  } else {
    intervalRemainingMap.delete(ev.id);
  }
  snoozedUntilMap.delete(ev.id);
}

function syncAllEventTimers(): void {
  const events = store.getEvents();
  const validIds = new Set(events.map((e) => e.id));
  for (const id of Array.from(intervalRemainingMap.keys())) {
    if (!validIds.has(id)) intervalRemainingMap.delete(id);
  }
  for (const id of Array.from(snoozedUntilMap.keys())) {
    if (!validIds.has(id)) snoozedUntilMap.delete(id);
  }
  for (const ev of events) {
    if (ev.schedule.type === 'interval') {
      if (!intervalRemainingMap.has(ev.id)) {
        intervalRemainingMap.set(ev.id, ev.schedule.intervalMin * 60);
      }
    } else {
      intervalRemainingMap.delete(ev.id);
    }
  }
}

function isEventQueuedOrActive(eventId: string): boolean {
  if (activeToast?.eventId === eventId) return true;
  if (overlayState.active && overlayState.eventId === eventId) return true;
  return pendingToastQueue.some((t) => t.eventId === eventId);
}

function removeEventFromQueue(eventId: string): void {
  for (let i = pendingToastQueue.length - 1; i >= 0; i--) {
    if (pendingToastQueue[i].eventId === eventId) {
      pendingToastQueue.splice(i, 1);
    }
  }
}

function buildEventRuntimeMap(): Record<string, EventRuntimeStatus> {
  const now = new Date();
  const nowMs = now.getTime();
  const result: Record<string, EventRuntimeStatus> = {};

  for (const ev of store.getEvents()) {
    const pending = pendingToastQueue.some((t) => t.eventId === ev.id);
    const snoozedUntil = snoozedUntilMap.get(ev.id) ?? null;

    if (!ev.enabled) {
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: null,
        nextTriggerAt: null,
        nextTimeLabel: undefined,
        snoozedUntil: null,
        pending: false,
      };
      continue;
    }

    if (snoozedUntil && snoozedUntil > nowMs) {
      const rem = Math.max(0, Math.ceil((snoozedUntil - nowMs) / 1000));
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: rem,
        nextTriggerAt: snoozedUntil,
        nextTimeLabel: '推迟中',
        snoozedUntil,
        pending,
      };
      continue;
    }

    if (ev.schedule.type === 'interval') {
      const rem = intervalRemainingMap.get(ev.id) ?? ev.schedule.intervalMin * 60;
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: rem,
        nextTriggerAt: nowMs + rem * 1000,
        nextTimeLabel: undefined,
        snoozedUntil: null,
        pending,
      };
    } else {
      const triggeredSet = store.getTriggeredSlotsForEvent(ev.id);
      const next = computeNextDailyOccurrence(
        ev.schedule.times,
        ev.schedule.weekdays,
        now,
        triggeredSet
      );
      if (next) {
        const rem = Math.max(0, Math.ceil((next.triggerAt - nowMs) / 1000));
        result[ev.id] = {
          eventId: ev.id,
          remainingSec: rem,
          nextTriggerAt: next.triggerAt,
          nextTimeLabel: next.label,
          snoozedUntil: null,
          pending,
        };
      } else {
        result[ev.id] = {
          eventId: ev.id,
          remainingSec: null,
          nextTriggerAt: null,
          nextTimeLabel: undefined,
          snoozedUntil: null,
          pending,
        };
      }
    }
  }

  return result;
}

function getRuntimeState(): RuntimeState {
  const data = store.getData();
  return {
    paused,
    eventRuntime: buildEventRuntimeMap(),
    activeToast,
    pendingToastCount: pendingToastQueue.length,
    overlay: { ...overlayState },
    celebrateUntil,
    celebrateEventId,
    update: { ...updateState },
    settings: data.settings,
    events: data.events,
    eventLogs: data.eventLogs,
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
  const events = store.getEvents();
  const enabledEvents = events
    .filter((e) => e.enabled)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);

  const focused =
    store.getEventById(store.getSettings().focusedEventId) ?? enabledEvents[0] ?? events[0];
  let tooltipSummary = `已启用 ${enabledEvents.length} 个提醒`;
  if (focused) {
    const todayCnt = store.getTodayEventCount(focused.id);
    if (focused.completion.dailyGoal > 0) {
      tooltipSummary = `${focused.name} ${todayCnt}/${focused.completion.dailyGoal} ${focused.completion.unit}`;
    } else {
      tooltipSummary = `${focused.name} 今日 ${todayCnt} ${focused.completion.unit}`;
    }
  }
  tray.setToolTip(`TOONHUB Sip & Rest | ${tooltipSummary}${paused ? ' (已暂停)' : ''}`);

  const eventItems: MenuItemConstructorOptions[] = enabledEvents.slice(0, 5).map((ev) => {
    const todayCnt = store.getTodayEventCount(ev.id);
    const goalPart =
      ev.completion.dailyGoal > 0
        ? ` (${todayCnt}/${ev.completion.dailyGoal}${ev.completion.unit})`
        : todayCnt > 0
        ? ` (今日${todayCnt}${ev.completion.unit})`
        : '';

    if (ev.completion.mode === 'check_in') {
      return {
        label: `${ev.name}${goalPart} · ${ev.completion.actionLabel}`,
        click: () => handleCheckInEvent(ev.id),
      };
    }
    return {
      label: `${ev.name}${goalPart} · ${ev.completion.actionLabel}`,
      click: () => startEventOverlay(ev.id),
    };
  });

  const template: MenuItemConstructorOptions[] = [
    {
      label: `TOONHUB · ${paused ? '提醒已暂停' : `运行中 (${enabledEvents.length} 项)`}`,
      enabled: false,
    },
    { type: 'separator' },
    {
      label: '打开主界面',
      click: () => showMainWindow(),
    },
    ...(eventItems.length > 0 ? [{ type: 'separator' as const }, ...eventItems] : []),
    { type: 'separator' },
    {
      label: paused ? '恢复全部提醒' : '暂停全部提醒',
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
  ];

  tray.setContextMenu(Menu.buildFromTemplate(template));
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

function showToastWindow(payload: ToastPayload): void {
  const ev = store.getEventById(payload.eventId);
  if (!ev) return;

  activeToast = payload;
  const display = screen.getPrimaryDisplay();
  const { width: workWidth, height: workHeight, x: workX, y: workY } = display.workArea;
  const toastW = 430;
  const toastH = 264;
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

function flushToastQueue(): void {
  if (overlayState.active || activeToast) {
    broadcastState();
    return;
  }
  while (pendingToastQueue.length > 0) {
    const next = pendingToastQueue.shift()!;
    const ev = store.getEventById(next.eventId);
    if (ev && ev.enabled) {
      showToastWindow(next);
      return;
    }
  }
  broadcastState();
}

function closeToastWindow(showQueued = true): void {
  activeToast = null;
  if (toastWindow && !toastWindow.isDestroyed()) {
    toastWindow.hide();
  }
  if (showQueued) {
    flushToastQueue();
  } else {
    broadcastState();
  }
}

function enqueueOrShowToast(payload: ToastPayload): void {
  if (overlayState.active || activeToast) {
    if (
      activeToast?.eventId !== payload.eventId &&
      !pendingToastQueue.some((t) => t.eventId === payload.eventId)
    ) {
      pendingToastQueue.push(payload);
    }
    broadcastState();
    return;
  }
  showToastWindow(payload);
}

function startEventOverlay(eventId: string): void {
  const ev = store.getEventById(eventId);
  if (!ev) return;

  // If a different toast is currently displayed, put it back at the front of the queue so it isn't lost
  if (activeToast && activeToast.eventId !== eventId) {
    if (!pendingToastQueue.some((t) => t.eventId === activeToast!.eventId)) {
      pendingToastQueue.unshift(activeToast);
    }
  }
  removeEventFromQueue(eventId);
  closeToastWindow(false);

  const isTimed = ev.completion.mode === 'timed';
  const totalSec =
    ev.completion.mode === 'timed' ? Math.max(10, ev.completion.durationMin * 60) : 0;
  const strictMode = isTimed && ev.presentation.style === 'overlay' && ev.presentation.strictMode;

  overlayState = {
    active: true,
    eventId: ev.id,
    remainingSec: totalSec,
    totalSec,
    strictMode,
    characterId: pickRandomCharacterId(),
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

function resetEventAfterResolution(ev: ReminderEvent, snoozeMinutes?: number): void {
  if (snoozeMinutes && snoozeMinutes > 0) {
    if (ev.schedule.type === 'interval') {
      intervalRemainingMap.set(ev.id, snoozeMinutes * 60);
      snoozedUntilMap.delete(ev.id);
    } else {
      snoozedUntilMap.set(ev.id, Date.now() + snoozeMinutes * 60 * 1000);
    }
    return;
  }

  snoozedUntilMap.delete(ev.id);
  if (ev.schedule.type === 'interval') {
    intervalRemainingMap.set(ev.id, ev.schedule.intervalMin * 60);
  }
}

function endEventOverlay(status: 'completed' | 'skipped', snoozeMinutes?: number): void {
  const eventId = overlayState.eventId;
  const ev = eventId ? store.getEventById(eventId) : undefined;
  const elapsedSec =
    overlayState.totalSec > 0
      ? Math.max(1, overlayState.totalSec - overlayState.remainingSec)
      : undefined;

  if (ev) {
    if (snoozeMinutes && snoozeMinutes > 0) {
      resetEventAfterResolution(ev, snoozeMinutes);
    } else {
      if (ev.completion.mode === 'timed') {
        store.addEventLog(
          ev.id,
          status,
          status === 'completed' ? overlayState.totalSec : elapsedSec ?? 0
        );
      } else if (status === 'completed') {
        store.addEventLog(ev.id, 'completed');
      }
      if (status === 'completed') {
        celebrateUntil = Date.now() + 4500;
        celebrateEventId = ev.id;
      }
      resetEventAfterResolution(ev);
    }
  }

  overlayState = {
    active: false,
    eventId: null,
    remainingSec: 0,
    totalSec: 5 * 60,
    strictMode: false,
  };

  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setClosable(true);
    overlayWindow.setFullScreen(false);
    overlayWindow.hide();
  }

  flushToastQueue();
}

function dispatchEventTrigger(ev: ReminderEvent, slotKey?: string): void {
  if (slotKey) {
    store.markSlotTriggered(ev.id, slotKey);
  }
  snoozedUntilMap.delete(ev.id);

  if (ev.presentation.style === 'overlay') {
    startEventOverlay(ev.id);
    return;
  }

  enqueueOrShowToast({
    eventId: ev.id,
    triggeredAt: Date.now(),
    slotKey,
    characterId: pickRandomCharacterId(),
  });
}

function handleCheckInEvent(eventId: string): RuntimeState {
  const ev = store.getEventById(eventId);
  if (!ev) return getRuntimeState();

  store.addEventLog(ev.id, 'completed');
  resetEventAfterResolution(ev);
  removeEventFromQueue(ev.id);
  celebrateUntil = Date.now() + 4500;
  celebrateEventId = ev.id;

  if (overlayState.active && overlayState.eventId === ev.id) {
    overlayState = {
      active: false,
      eventId: null,
      remainingSec: 0,
      totalSec: 5 * 60,
      strictMode: false,
    };
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setClosable(true);
      overlayWindow.setFullScreen(false);
      overlayWindow.hide();
    }
    flushToastQueue();
  } else if (activeToast?.eventId === ev.id) {
    closeToastWindow(true);
  } else {
    broadcastState();
  }
  return getRuntimeState();
}

function startTimerLoop(): void {
  if (tickInterval) clearInterval(tickInterval);
  tickInterval = setInterval(() => {
    const now = new Date();
    const nowMs = now.getTime();

    if (overlayState.active) {
      if (overlayState.totalSec > 0) {
        overlayState.remainingSec -= 1;
        if (overlayState.remainingSec <= 0) {
          endEventOverlay('completed');
          return;
        }
        broadcastState();
      }
      return;
    }

    if (paused) return;

    let changed = false;
    const todayKey = formatDateKey(now);
    const todayDow = now.getDay();

    for (const ev of store.getEvents()) {
      if (!ev.enabled) continue;
      if (isEventQueuedOrActive(ev.id)) continue;

      // 1. Check snooze timer first (applies to daily snoozes)
      const snoozeTarget = snoozedUntilMap.get(ev.id);
      if (snoozeTarget !== undefined) {
        changed = true;
        if (nowMs >= snoozeTarget) {
          snoozedUntilMap.delete(ev.id);
          dispatchEventTrigger(ev);
          if (overlayState.active) return;
        }
        continue;
      }

      // 2. Interval schedule
      if (ev.schedule.type === 'interval') {
        const cur = intervalRemainingMap.get(ev.id) ?? ev.schedule.intervalMin * 60;
        const next = Math.max(0, cur - 1);
        intervalRemainingMap.set(ev.id, next);
        changed = true;
        if (next <= 0) {
          dispatchEventTrigger(ev);
          if (overlayState.active) return;
        }
        continue;
      }

      // 3. Daily fixed-time schedule (15-min grace window against wake-from-sleep storms)
      const validDays = ev.schedule.weekdays.length > 0 ? ev.schedule.weekdays : ALL_WEEKDAYS;
      if (validDays.includes(todayDow)) {
        for (const rawTime of ev.schedule.times) {
          const normalized = normalizeHHMM(rawTime);
          if (!normalized) continue;
          const slotKey = `${todayKey}@${normalized}`;
          if (store.hasSlotTriggered(ev.id, slotKey)) continue;

          const [hh, mm] = normalized.split(':').map(Number);
          const slotTimeMs = new Date(
            now.getFullYear(),
            now.getMonth(),
            now.getDate(),
            hh,
            mm,
            0,
            0
          ).getTime();
          const diffMs = nowMs - slotTimeMs;

          if (diffMs >= 0 && diffMs <= DAILY_GRACE_WINDOW_MS) {
            dispatchEventTrigger(ev, slotKey);
            changed = true;
            if (overlayState.active) return;
            break;
          }
        }
      }
      // Keep daily countdown labels updating smoothly every second
      changed = true;
    }

    if (celebrateUntil > 0 && nowMs > celebrateUntil) {
      celebrateUntil = 0;
      celebrateEventId = null;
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
    updateState = { ...updateState, status: 'checking', errorMessage: undefined };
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
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 12_000);
    updateCheckInterval = setInterval(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 2 * 60 * 60 * 1000);
  }
}

function cleanupDisabledOrDeletedEvent(eventId: string): void {
  intervalRemainingMap.delete(eventId);
  snoozedUntilMap.delete(eventId);
  removeEventFromQueue(eventId);

  if (overlayState.active && overlayState.eventId === eventId) {
    overlayState = {
      active: false,
      eventId: null,
      remainingSec: 0,
      totalSec: 5 * 60,
      strictMode: false,
    };
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setClosable(true);
      overlayWindow.setFullScreen(false);
      overlayWindow.hide();
    }
  }

  if (activeToast?.eventId === eventId) {
    closeToastWindow(true);
    return;
  }
  broadcastState();
}

function registerIpcHandlers(): void {
  ipcMain.handle('state:get', () => getRuntimeState());

  ipcMain.handle('timer:toggle-pause', () => {
    paused = !paused;
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
    const prev = store.getSettings();
    const next = store.updateSettings(partial);
    if (partial.launchAtStartup !== undefined && partial.launchAtStartup !== prev.launchAtStartup) {
      applyLaunchAtStartup(next.launchAtStartup);
    }
    broadcastState();
    return getRuntimeState();
  });

  // Event CRUD
  ipcMain.handle('event:create', (_e, draft: ReminderEventDraft) => {
    const created = store.createEvent(draft);
    initEventTimer(created);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:update', (_e, id: string, patch: Partial<ReminderEventDraft>) => {
    const prev = store.getEventById(id);
    const updated = store.updateEvent(id, patch);
    if (!updated) return getRuntimeState();

    if (!updated.enabled) {
      cleanupDisabledOrDeletedEvent(updated.id);
      return getRuntimeState();
    }

    const scheduleChanged =
      !prev ||
      prev.schedule.type !== updated.schedule.type ||
      (prev.schedule.type === 'interval' &&
        updated.schedule.type === 'interval' &&
        prev.schedule.intervalMin !== updated.schedule.intervalMin);

    if (scheduleChanged || (prev && !prev.enabled && updated.enabled)) {
      initEventTimer(updated);
    }

    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:delete', (_e, id: string) => {
    if (store.deleteEvent(id)) {
      cleanupDisabledOrDeletedEvent(id);
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:toggle', (_e, id: string, enabled?: boolean) => {
    const prev = store.getEventById(id);
    if (!prev) return getRuntimeState();
    const targetEnabled = enabled !== undefined ? enabled : !prev.enabled;
    const updated = store.updateEvent(id, { enabled: targetEnabled });
    if (!updated) return getRuntimeState();

    if (!updated.enabled) {
      cleanupDisabledOrDeletedEvent(updated.id);
      return getRuntimeState();
    }
    initEventTimer(updated);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:reorder', (_e, orderedIds: string[]) => {
    store.reorderEvents(orderedIds);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:reset-builtin', (_e, id: string) => {
    const reset = store.resetBuiltInEvent(id);
    if (reset) {
      initEventTimer(reset);
      broadcastState();
    }
    return getRuntimeState();
  });

  // Event Runtime Actions
  ipcMain.handle('event:check-in', (_e, eventId: string) => handleCheckInEvent(eventId));

  ipcMain.handle('event:undo-last', (_e, eventId: string) => {
    store.undoLastEventLogToday(eventId);
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:reset-timer', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      initEventTimer(ev);
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:start-timed', (_e, eventId: string) => {
    startEventOverlay(eventId);
    return getRuntimeState();
  });

  ipcMain.handle('event:complete-timed', (_e, eventId: string) => {
    if (overlayState.active && overlayState.eventId === eventId) {
      endEventOverlay('completed');
      return getRuntimeState();
    }
    const ev = store.getEventById(eventId);
    if (ev) {
      const durationSec = ev.completion.mode === 'timed' ? ev.completion.durationMin * 60 : undefined;
      store.addEventLog(ev.id, 'completed', durationSec);
      resetEventAfterResolution(ev);
      removeEventFromQueue(ev.id);
      celebrateUntil = Date.now() + 4500;
      celebrateEventId = ev.id;
      if (activeToast?.eventId === ev.id) {
        closeToastWindow(true);
      } else {
        broadcastState();
      }
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:skip-timed', (_e, eventId: string) => {
    if (overlayState.active && overlayState.eventId === eventId) {
      if (overlayState.strictMode) return getRuntimeState();
      endEventOverlay('skipped');
      return getRuntimeState();
    }
    const ev = store.getEventById(eventId);
    if (ev) {
      if (ev.completion.mode === 'timed') {
        store.addEventLog(ev.id, 'skipped', 0);
      }
      resetEventAfterResolution(ev);
      removeEventFromQueue(ev.id);
      if (activeToast?.eventId === ev.id) {
        closeToastWindow(true);
      } else {
        broadcastState();
      }
    }
    return getRuntimeState();
  });

  // Toast & Overlay Actions
  ipcMain.handle('toast:snooze', (_e, eventId: string, minutes?: number) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      const snoozeMin = minutes ?? ev.presentation.snoozeMinutes ?? 5;
      resetEventAfterResolution(ev, snoozeMin);
    }
    if (activeToast?.eventId === eventId) {
      closeToastWindow(true);
    } else {
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('toast:dismiss', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      if (ev.completion.mode === 'timed') {
        store.addEventLog(ev.id, 'skipped', 0);
      }
      resetEventAfterResolution(ev);
    }
    if (activeToast?.eventId === eventId) {
      closeToastWindow(true);
    } else {
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('overlay:snooze', (_e, minutes?: number) => {
    if (overlayState.strictMode) return getRuntimeState();
    const ev = overlayState.eventId ? store.getEventById(overlayState.eventId) : undefined;
    const snoozeMin = minutes ?? ev?.presentation.snoozeMinutes ?? 5;
    endEventOverlay('skipped', snoozeMin);
    return getRuntimeState();
  });

  // Preview / Testing
  ipcMain.handle('test:event-toast', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      showToastWindow({
        eventId: ev.id,
        triggeredAt: Date.now(),
        characterId: pickRandomCharacterId(),
      });
    }
  });

  ipcMain.handle('test:event-overlay', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      startEventOverlay(ev.id);
    }
  });

  // Logs & Data
  ipcMain.handle('log:delete', (_e, logId: string) => {
    store.deleteEventLog(logId);
    broadcastState();
    return getRuntimeState();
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

  // Auto-Updater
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
    updateState = { ...updateState, status: 'downloading', progressPercent: 0 };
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
      showToastWindow({
        eventId: BUILTIN_WATER_ID,
        triggeredAt: Date.now(),
        characterId: pickRandomCharacterId(),
      });
      return;
    }
    if (argv.includes('--test-break')) {
      showToastWindow({
        eventId: BUILTIN_BREAK_ID,
        triggeredAt: Date.now(),
        characterId: pickRandomCharacterId(),
      });
      return;
    }
    showMainWindow();
  });

  app.whenReady().then(() => {
    store = new LocalStore();
    syncAllEventTimers();

    tray = new Tray(createTrayIcon());
    tray.on('double-click', () => showMainWindow());
    tray.on('click', () => showMainWindow());
    updateTrayMenu();

    registerIpcHandlers();
    setupAutoUpdater();
    createMainWindow();
    startTimerLoop();

    if (process.argv.includes('--test-water')) {
      setTimeout(
        () =>
          showToastWindow({
            eventId: BUILTIN_WATER_ID,
            triggeredAt: Date.now(),
            characterId: pickRandomCharacterId(),
          }),
        1200
      );
    } else if (process.argv.includes('--test-break')) {
      setTimeout(
        () =>
          showToastWindow({
            eventId: BUILTIN_BREAK_ID,
            triggeredAt: Date.now(),
            characterId: pickRandomCharacterId(),
          }),
        1200
      );
    }

    // Emergency escape shortcut for strict fullscreen overlay
    globalShortcut.register('CommandOrControl+Shift+Alt+E', () => {
      if (overlayState.active) {
        overlayState.strictMode = false;
        endEventOverlay('skipped');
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
