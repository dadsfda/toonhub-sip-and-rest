import { BreakIdle, PauseChoice, PauseState, resolveNextWorkStart, tomorrowMorning } from './activity';
import { DndWatcher } from './dnd';
import { pickLine } from './lines';
import type {
  CharacterPose,
  CustomCharacterImportInput,
  CustomCharacterMeta,
  CustomCharacterUpdateInput,
  DisplayInfo,
  Feedback,
  Preview,
  ReminderAction,
  ReminderRound,
} from '../shared/types';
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
  powerMonitor,
  protocol,
  screen,
  Tray,
} from 'electron';
import { autoUpdater } from 'electron-updater';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { CHARACTER_POSES, CHARACTERS, deriveThemeColors } from '../shared/characters';
import {
  AppSettings,
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  EventRuntimeStatus,
  OverlayState,
  PetSettings,
  PetSize,
  ReminderEvent,
  ReminderEventDraft,
  RuntimeState,
  ToastPayload,
  UpdateState,
} from '../shared/types';
import {
  ALL_WEEKDAYS,
  computeNextDailyOccurrence,
  isWithinWorkHours,
  normalizeHHMM,
  resolveEventCharacter,
} from '../shared/events';
import {
  avoidToastOverlap,
  clampAndSnapPetPosition,
  clampPetPosition,
  computeDefaultPetPosition,
  PET_SIZE_SPECS,
  reanchorPetForSizeChange,
  resolvePetQuickActions,
} from '../shared/pet';
import { formatDateKey, LocalStore } from './store';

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
const DAILY_GRACE_WINDOW_MS = 15 * 60 * 1000; // 15 min grace window after sleep/restart

let store: LocalStore;
let mainWindow: BrowserWindow | null = null;
let toastWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let petWindow: BrowserWindow | null = null;
let petReady = false;
let petDragAnchor: { offsetX: number; offsetY: number } | null = null;
let lastPetUrgentKey = '';
let lastPetCelebrating = false;
const overlayWindows = new Map<number, BrowserWindow>();
const overlayReadyIds = new Set<number>();
let primaryOverlayDisplayId: number | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let lastOutsideWorkHours = false;

const pause = new PauseState();
const idle = new BreakIdle();
const dndWatcher = new DndWatcher((active) => {
  if (pause.dnd === active) return;
  pause.dnd = active;
  syncPause();
  if (!pause.paused && !overlayState.active) checkDue(new Date(), false);
});
const snoozes = new Map<string, number>();
const intervalRemainingMap = new Map<string, number>();
const snoozedUntilMap = new Map<string, number>();
type QueuedToast = Omit<ToastPayload, 'displayId'>;
let activeToast: ToastPayload | null = null;
const pendingToastQueue: QueuedToast[] = [];
let celebrateUntil = 0;
let celebrateEventId: string | null = null;
let lastRolledCharId: CharacterId | null = null;

function getAutoCharacterPool(): CharacterId[] {
  const customIds = store
    ? store.getCustomCharacters().filter((c) => c.includeInAuto).map((c) => c.id)
    : [];
  return [...CHARACTERS.map((c) => c.id), ...customIds];
}

function pickRandomCharacterId(): CharacterId {
  const all = getAutoCharacterPool();
  const pool = all.length > 1 ? all.filter((id) => id !== lastRolledCharId) : all;
  const chosen = pool[Math.floor(Math.random() * pool.length)] ?? CHARACTERS[0].id;
  lastRolledCharId = chosen;
  return chosen;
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

const FEEDBACK_MS = 700;
let sequence = 0;
let preview: Preview | null = null;
let feedback: Feedback | null = null;
let celebration: RuntimeState['celebration'];

const rounds = new Map<string, ReminderRound>();
// Suppression lasts until resolution, even if the toast window becomes free again.
const warned = new Set<string>();
const postponed = new Set<string>();

function getPreviewSeconds(ev: ReminderEvent): number {
  return ev.presentation.previewSeconds ?? 30;
}

function isOutsideWorkHours(now: Date = new Date()): boolean {
  const settings = store.getSettings();
  if (!settings.workHoursEnabled) return false;
  return !isWithinWorkHours(now, settings.workHours);
}

function listDisplays(): DisplayInfo[] {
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

function promptFor(ev: ReminderEvent, id: CharacterId): string {
  if (ev.id === BUILTIN_WATER_ID) return pickLine(id, 'water');
  if (ev.id === BUILTIN_BREAK_ID) return pickLine(id, 'rest');
  return '';
}

function getRound(ev: ReminderEvent): ReminderRound {
  const existing = rounds.get(ev.id);
  if (existing) return existing;
  const characterId = ev.visual.characterId === 'auto' ? pickRandomCharacterId() : ev.visual.characterId;
  const round = {
    roundId: ++sequence,
    eventId: ev.id,
    characterId,
    quote: promptFor(ev, characterId),
  };
  rounds.set(ev.id, round);
  return round;
}

function cancelPreview(id: string, allowRepeat = false): void {
  if (allowRepeat) warned.delete(id);
  if (preview?.eventId !== id) return;
  preview = null;
  toastWindow?.hide();
}

function forgetRound(id: string): void {
  cancelPreview(id);
  rounds.delete(id);
  warned.delete(id);
  postponed.delete(id);
  snoozes.delete(id);
  if (feedback?.eventId === id) {
    feedback = null;
    toastWindow?.hide();
  }
}

function setUserPause(choice: PauseChoice): void {
  const settings = store.getSettings();
  const now = new Date();
  if (choice === 'next-work') {
    const nextStart = resolveNextWorkStart(now, settings.workHoursEnabled, settings.workHours);
    pause.set('next-work', nextStart?.getTime());
  } else {
    pause.set(choice);
  }
  syncPause();
  if (!pause.paused && !overlayState.active) checkDue(new Date(), false);
}

function syncPause(): void {
  if (!pause.system && overlayWaiting && (!pause.userPaused || overlayManual)) revealOverlay();
  if (pause.paused) {
    if (pause.system && feedback) {
      feedback = null;
      toastWindow?.hide();
    }
    if (preview) cancelPreview(preview.eventId, true);
    if (activeToast && (pause.system || !activeToast.shown)) {
      pendingToastQueue.unshift(activeToast);
      activeToast = null;
      toastWindow?.hide();
    }
    broadcastState();
    return;
  }
  updateIdle(Date.now(), true);
  flushToastQueue();
}

function onPower(key: 'locked' | 'suspended', value: boolean): void {
  if (pause[key] === value) return;
  pause[key] = value;
  if (!pause.system) {
    idle.afterWake(Date.now());
    if (store.getSettings().dndSyncEnabled) dndWatcher.pollNow();
  }
  pause.expire(Date.now());
  syncPause();
  // Resume is not a timer tick. Only wall-clock deadlines are eligible.
  if (!pause.paused && !overlayState.active) checkDue(new Date(), false);
}

const onLock = () => onPower('locked', true);
const onUnlock = () => onPower('locked', false);
const onSuspend = () => onPower('suspended', true);
const onResume = () => onPower('suspended', false);

function updateIdle(now: number, force = false): boolean {
  const settings = store.getSettings();
  if (!settings.idleBreakEnabled && !idle.frozen) return false;
  const ev = store.getEventById(BUILTIN_BREAK_ID);
  if (!settings.idleBreakEnabled || !ev?.enabled || ev.schedule.type !== 'interval' ||
      overlayState.eventId === ev.id || activeToast?.eventId === ev.id ||
      pendingToastQueue.some(item => item.eventId === ev.id && item.shown) ||
      snoozes.has(ev.id)) {
    idle.clear();
    return false;
  }
  if (pause.system || isOutsideWorkHours(new Date(now))) return false;
  const remaining = intervalRemainingMap.get(ev.id);
  const preSec = getPreviewSeconds(ev);
  idle.sample(settings, now, () => powerMonitor.getSystemIdleTime(),
    force || remaining === 1 || (preSec > 0 && remaining === preSec + 1));
  if (!pause.paused && idle.takeReturn()) {
    initEventTimer(ev);
    return true;
  }
  if (idle.frozen) {
    cancelPreview(ev.id, true);
    if (pendingToastQueue.some(item => item.eventId === ev.id)) removeEventFromQueue(ev.id);
    if (rounds.has(ev.id)) forgetRound(ev.id);
  }
  return false;
}

function canSnooze(id: string, preAlert = false): boolean {
  const limit = store.getEventById(id)?.presentation.snoozeLimit;
  return limit == null ? !preAlert || !postponed.has(id) : (snoozes.get(id) ?? 0) < limit;
}

function updatePreview(ev: ReminderEvent, seconds: number): void {
  if (ev.presentation.style !== 'overlay' || ev.completion.mode !== 'timed') return;
  if (getPreviewSeconds(ev) <= 0) return;
  if (preview?.eventId === ev.id) {
    preview.seconds = seconds;
    return;
  }
  if (warned.has(ev.id)) return;
  // A pre-alert never occupies the FIFO or stops the interval clock.
  warned.add(ev.id);
  if (activeToast || pendingToastQueue.length || preview || overlayState.active) return;
  feedback = null;
  preview = { ...getRound(ev), displayId: ++sequence, seconds, canSnooze: canSnooze(ev.id, true) };
  presentToastWindow();
}

function pauseEventForToday(eventId: string): void {
  if (eventId === BUILTIN_BREAK_ID) idle.clear();
  cancelPreview(eventId);
  warned.delete(eventId);
  postponed.delete(eventId);
  snoozes.delete(eventId);
  snoozedUntilMap.delete(eventId);
  intervalRemainingMap.delete(eventId);
  removeEventFromQueue(eventId);
}

function recordCompletion(ev: ReminderEvent, duration?: number) {
  const log = store.addEventLog(ev.id, 'completed', duration);
  if (!log) return undefined;
  const effectiveGoal = store.getEffectiveDailyGoal(ev);
  const wasStopped = store.isEventStoppedToday(ev);
  const reached =
    effectiveGoal > 0 && store.getTodayEventCount(ev.id) >= effectiveGoal && !wasStopped;
  if (reached) {
    store.stopEventToday(ev.id);
    pauseEventForToday(ev.id);
  }
  const characterId =
    rounds.get(ev.id)?.characterId ??
    resolveEventCharacter(ev, undefined, store.getCustomCharacters()).id;
  celebration = {
    characterId,
    kind: reached ? 'goal' : 'completed',
    quote: reached ? '今日目标达成，今日提醒已自动停止！' : pickLine(characterId, 'completed'),
  };
  celebrateUntil = Date.now() + 4500;
  celebrateEventId = ev.id;
  return { ...celebration, reached };
}

function showGoalReachedToast(ev: ReminderEvent, characterId?: CharacterId): void {
  const charId =
    characterId ??
    rounds.get(ev.id)?.characterId ??
    resolveEventCharacter(ev, undefined, store.getCustomCharacters()).id;
  const roundId = rounds.get(ev.id)?.roundId ?? ++sequence;
  preview = null;
  feedback = null;
  activeToast = {
    roundId,
    eventId: ev.id,
    characterId: charId,
    displayId: ++sequence,
    triggeredAt: Date.now(),
    manual: true,
    goalReached: true,
    quote: '今日目标达成，今日提醒已自动停止！',
  };
  presentToastWindow();
}

function showFeedback(payload: ReminderRound, kind: Feedback['kind'], quote: string): void {
  activeToast = null;
  if (pendingToastQueue.length || pause.paused) {
    closeToastWindow();
    return;
  }
  const displayId = ++sequence;
  const { roundId, eventId, characterId } = payload;
  feedback = { roundId, eventId, characterId, displayId, kind, quote };
  broadcastState();
  setTimeout(() => {
    if (feedback?.displayId === displayId) closeToastWindow();
  }, FEEDBACK_MS);
}

function triggerToast(eventId: string, slotKey?: string, scheduledAt?: number, manual = false): void {
  const ev = store.getEventById(eventId);
  if (!ev || isEventQueuedOrActive(eventId) || pause.system || ((pause.userPaused || pause.dnd) && !manual)) return;
  if (!manual && store.isEventStoppedToday(ev)) return;
  enqueueOrShowToast({ ...getRound(ev), triggeredAt: Date.now(), slotKey, scheduledAt, manual });
}

function initEventTimer(ev: ReminderEvent): void {
  if (ev.id === BUILTIN_BREAK_ID) idle.clear();
  if (!isEventQueuedOrActive(ev.id)) forgetRound(ev.id);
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
    const effectiveDailyGoal = store.getEffectiveDailyGoal(ev);
    const goalStoppedToday = store.isEventStoppedToday(ev);

    if (!ev.enabled) {
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: null,
        nextTriggerAt: null,
        nextTimeLabel: undefined,
        snoozedUntil: null,
        pending: false,
        goalStoppedToday: false,
        effectiveDailyGoal,
      };
      continue;
    }

    if (goalStoppedToday) {
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: null,
        nextTriggerAt: null,
        nextTimeLabel: '今日已达标 · 已停止',
        snoozedUntil: null,
        pending: false,
        goalStoppedToday: true,
        effectiveDailyGoal,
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
        goalStoppedToday: false,
        effectiveDailyGoal,
      };
      continue;
    }

    if (ev.schedule.type === 'interval') {
      const rem = intervalRemainingMap.get(ev.id) ?? ev.schedule.intervalMin * 60;
      const workPaused = isOutsideWorkHours(now);
      result[ev.id] = {
        eventId: ev.id,
        remainingSec: rem,
        idle: ev.id === BUILTIN_BREAK_ID && idle.frozen,
        workPaused,
        nextTriggerAt: pause.paused || workPaused || (ev.id === BUILTIN_BREAK_ID && idle.frozen) ? null : nowMs + rem * 1000,
        nextTimeLabel: undefined,
        snoozedUntil: null,
        pending,
        goalStoppedToday: false,
        effectiveDailyGoal,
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
          goalStoppedToday: false,
          effectiveDailyGoal,
        };
      } else {
        result[ev.id] = {
          eventId: ev.id,
          remainingSec: null,
          nextTriggerAt: null,
          nextTimeLabel: undefined,
          snoozedUntil: null,
          pending,
          goalStoppedToday: false,
          effectiveDailyGoal,
        };
      }
    }
  }

  return result;
}

function getRuntimeState(): RuntimeState {
  const data = store.getData();
  const now = new Date();
  const outside = isOutsideWorkHours(now);
  const nextWork = outside
    ? resolveNextWorkStart(now, data.settings.workHoursEnabled, data.settings.workHours)?.getTime() ?? null
    : null;
  return {
    paused: pause.paused,
    pauseLabel: pause.label(),
    userPaused: pause.userPaused,
    pauseUntil: pause.until,
    dndActive: pause.dnd,
    outsideWorkHours: outside,
    nextWorkStartAt: nextWork,
    eventRuntime: buildEventRuntimeMap(),
    activeToast: activeToast && { ...activeToast, canSnooze: canSnooze(activeToast.eventId) },
    preview: preview && { ...preview, canSnooze: canSnooze(preview.eventId, true) },
    feedback,
    celebration,
    pendingToastCount: pendingToastQueue.length,
    overlay: { ...overlayState, canSnooze: !!overlayState.eventId && !overlayState.strictMode && canSnooze(overlayState.eventId) },
    celebrateUntil,
    celebrateEventId,
    update: { ...updateState },
    settings: data.settings,
    events: data.events,
    eventLogs: data.eventLogs,
    dailyGoalOverrides: store.getDailyGoalOverrides(),
    customCharacters: data.customCharacters,
    displays: listDisplays(),
  };
}

function computePetCountdownSignature(now: Date = new Date()): {
  celebrating: boolean;
  urgentKey: string;
} {
  const nowMs = now.getTime();
  const celebrating = celebrateUntil > nowMs;
  if (pause.paused) {
    return { celebrating, urgentKey: '' };
  }
  const outsideWork = isOutsideWorkHours(now);
  const urgentIds: string[] = [];
  for (const ev of store.getEvents()) {
    if (!ev.enabled || store.isEventStoppedToday(ev)) continue;
    const snoozedUntil = snoozedUntilMap.get(ev.id);
    if (snoozedUntil && snoozedUntil > nowMs) {
      if (Math.ceil((snoozedUntil - nowMs) / 1000) <= 30) urgentIds.push(ev.id);
      continue;
    }
    if (ev.schedule.type === 'interval') {
      if (outsideWork || (ev.id === BUILTIN_BREAK_ID && idle.frozen)) continue;
      const rem = intervalRemainingMap.get(ev.id) ?? ev.schedule.intervalMin * 60;
      if (rem <= 30) urgentIds.push(ev.id);
    } else {
      const next = computeNextDailyOccurrence(
        ev.schedule.times,
        ev.schedule.weekdays,
        now,
        store.getTriggeredSlotsForEvent(ev.id)
      );
      if (next && Math.ceil((next.triggerAt - nowMs) / 1000) <= 30) {
        urgentIds.push(ev.id);
      }
    }
  }
  return { celebrating, urgentKey: urgentIds.join(',') };
}

// Countdown ticks need neither hidden-window IPC nor a rebuilt native menu.
let trayDay = '';
function broadcastState(countdownOnly = false): void {
  let state: RuntimeState | undefined;
  const targets = new Set<BrowserWindow>();
  if (mainWindow && !mainWindow.isDestroyed()) targets.add(mainWindow);
  if (toastWindow && !toastWindow.isDestroyed()) targets.add(toastWindow);
  if (overlayWindow && !overlayWindow.isDestroyed()) targets.add(overlayWindow);
  for (const w of overlayWindows.values()) {
    if (!w.isDestroyed()) targets.add(w);
  }
  if (petWindow && !petWindow.isDestroyed()) {
    if (!countdownOnly) {
      const sig = computePetCountdownSignature();
      lastPetCelebrating = sig.celebrating;
      lastPetUrgentKey = sig.urgentKey;
      targets.add(petWindow);
    } else if (petWindow.isVisible()) {
      const sig = computePetCountdownSignature();
      if (sig.celebrating !== lastPetCelebrating || sig.urgentKey !== lastPetUrgentKey) {
        lastPetCelebrating = sig.celebrating;
        lastPetUrgentKey = sig.urgentKey;
        targets.add(petWindow);
      }
    }
  }
  for (const win of targets) {
    if (!countdownOnly || win.isVisible()) {
      state ??= getRuntimeState();
      win.webContents.send('state:update', state);
    }
  }
  if (!countdownOnly) updateTrayMenu();
}

function updateTrayMenu(): void {
  if (!tray) return;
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
  tray.setToolTip(`TOONHUB Sip & Rest | ${tooltipSummary}${pause.paused ? ' (' + pause.label() + ')' : ''}`);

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
        click: () => handleCheckInEvent(ev.id, true),
      };
    }
    return {
      label: `${ev.name}${goalPart} · ${ev.completion.actionLabel}`,
      click: () => startEventOverlay(ev.id),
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
      label: `TOONHUB · ${pause.paused ? pause.label() : isOutsideWorkHours() ? '非工作时段（间隔已冻结）' : `运行中 (${enabledEvents.length} 项)`}`,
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
      click: () => {
        const prevPet = store.getSettings().pet;
        const next = store.updateSettings({ pet: { ...prevPet, enabled: !prevPet.enabled } });
        applyPetSettingsChange(prevPet, next.pet);
        broadcastState();
      },
    },
    ...(eventItems.length > 0 ? [{ type: 'separator' as const }, ...eventItems] : []),
    { type: 'separator' },
    ...(pause.userPaused ? [{ label: '立即恢复', click: () => setUserPause(null) }] : []),
    {
      label: pause.userPaused ? '更改暂停时长' : '暂停提醒',
      submenu: [
        ...([15, 30, 60, 120] as const).map(minutes => ({
          label: minutes < 60 ? minutes + ' 分钟' : minutes / 60 + ' 小时',
          click: () => setUserPause(minutes),
        })),
        { label: '暂停至明天 ' + formatDateTime(tomorrow),
          click: () => setUserPause('tomorrow') },
        ...(nextWorkDiffers && nextWork
          ? [{ label: '暂停至下个工作时段 ' + formatDateTime(nextWork), click: () => setUserPause('next-work' as PauseChoice) }]
          : []),
        { label: '一直暂停（本次运行）', click: () => setUserPause('indefinite') },
      ],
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

  mainWindow.on('show', () => broadcastState(true));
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

function showToastWindow(payload: QueuedToast): void {
  const ev = store.getEventById(payload.eventId);
  if (!ev) return;

  preview = null;
  feedback = null;
  activeToast = { ...payload, displayId: ++sequence };
  presentToastWindow();
}

const toastW = 430;
const toastH = 264;
let toastReady = false;
let toastScreen: number | undefined;

function getVisiblePetRectOnDisplay(display: Electron.Display) {
  if (!petWindow || petWindow.isDestroyed() || !petWindow.isVisible()) return null;
  const b = petWindow.getBounds();
  const area = display.workArea;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  if (cx < area.x || cx > area.x + area.width || cy < area.y || cy > area.y + area.height) {
    return null;
  }
  return { x: b.x, y: b.y, width: b.width, height: b.height };
}

function toastPosition(display: Electron.Display) {
  const { width, height, x, y } = display.workArea;
  const base = { x: x + Math.max(0, width - toastW - 18), y: y + Math.max(0, height - toastH - 16) };
  return avoidToastOverlap(base, { width: toastW, height: toastH }, getVisiblePetRectOnDisplay(display), display.workArea);
}

function resolvePetDisplayAndBounds(pet: PetSettings = store.getSettings().pet) {
  const spec = PET_SIZE_SPECS[pet.size];
  const allDisplays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();
  if (pet.position) {
    const matched = allDisplays.find((d) => d.id === pet.position!.displayId);
    if (matched) {
      const clamped = clampPetPosition(pet.position, pet.size, matched.workArea);
      return { display: matched, x: clamped.x, y: clamped.y, width: spec.width, height: spec.height };
    }
  }
  const fallback = computeDefaultPetPosition(pet.size, primary.workArea);
  return { display: primary, x: fallback.x, y: fallback.y, width: spec.width, height: spec.height };
}

function keepPetOnScreen(forceDefault = false): void {
  if (!petWindow || petWindow.isDestroyed()) return;
  const pet = store.getSettings().pet;
  const target = forceDefault
    ? resolvePetDisplayAndBounds({ ...pet, position: null })
    : resolvePetDisplayAndBounds(pet);
  petWindow.setBounds({
    x: target.x,
    y: target.y,
    width: target.width,
    height: target.height,
  });
}

function destroyPetWindow(): void {
  petDragAnchor = null;
  petReady = false;
  if (petWindow && !petWindow.isDestroyed()) {
    const win = petWindow;
    petWindow = null;
    win.destroy();
  } else {
    petWindow = null;
  }
}

function syncPetWindowVisibility(): void {
  const pet = store.getSettings().pet;
  if (!pet.enabled) {
    destroyPetWindow();
    return;
  }
  ensurePetWindow();
  if (!petWindow || petWindow.isDestroyed() || !petReady) return;
  if (overlayState.active) {
    if (petWindow.isVisible()) petWindow.hide();
    return;
  }
  petWindow.setAlwaysOnTop(pet.alwaysOnTop, 'floating');
  if (!petWindow.isVisible()) {
    keepPetOnScreen();
    petWindow.showInactive();
    const sig = computePetCountdownSignature();
    lastPetCelebrating = sig.celebrating;
    lastPetUrgentKey = sig.urgentKey;
    petWindow.webContents.send('state:update', getRuntimeState());
  }
}

function ensurePetWindow(): void {
  if (petWindow && !petWindow.isDestroyed()) return;
  const pet = store.getSettings().pet;
  const bounds = resolvePetDisplayAndBounds(pet);
  petReady = false;
  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    hasShadow: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: pet.alwaysOnTop,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  petWindow = win;
  win.setIgnoreMouseEvents(true, { forward: true });
  win.once('ready-to-show', () => {
    if (petWindow !== win) return;
    petReady = true;
    syncPetWindowVisibility();
  });
  win.on('closed', () => {
    if (petWindow === win) {
      petWindow = null;
      petReady = false;
      petDragAnchor = null;
    }
  });
  win.loadURL(getRendererUrl('pet'));
}

function applyPetSettingsChange(prevPet: PetSettings, nextPet: PetSettings): void {
  if (!nextPet.enabled) {
    destroyPetWindow();
    return;
  }
  if (!prevPet.enabled && nextPet.enabled) {
    ensurePetWindow();
    syncPetWindowVisibility();
    return;
  }
  if (petWindow && !petWindow.isDestroyed()) {
    if (prevPet.size !== nextPet.size) {
      const spec = PET_SIZE_SPECS[nextPet.size];
      const bounds = resolvePetDisplayAndBounds(nextPet);
      petWindow.setBounds({
        x: bounds.x,
        y: bounds.y,
        width: spec.width,
        height: spec.height,
      });
    } else if (nextPet.position === null && prevPet.position !== null) {
      keepPetOnScreen(true);
    }
    if (prevPet.alwaysOnTop !== nextPet.alwaysOnTop) {
      petWindow.setAlwaysOnTop(nextPet.alwaysOnTop, 'floating');
    }
  }
  syncPetWindowVisibility();
}

function updatePetSetting(patch: Partial<PetSettings>): RuntimeState {
  const prevPet = store.getSettings().pet;
  const nextPartial: Partial<PetSettings> = { ...prevPet, ...patch };
  if (patch.size && patch.size !== prevPet.size && petWindow && !petWindow.isDestroyed()) {
    const b = petWindow.getBounds();
    const display = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const reanchored = reanchorPetForSizeChange({ x: b.x, y: b.y }, prevPet.size, patch.size, display.workArea);
    nextPartial.position = { x: reanchored.x, y: reanchored.y, displayId: display.id };
  }
  const next = store.updateSettings({ pet: nextPartial as PetSettings });
  applyPetSettingsChange(prevPet, next.pet);
  broadcastState();
  return getRuntimeState();
}

function showPetContextMenu(): void {
  const state = getRuntimeState();
  const pet = state.settings.pet;
  const { checkInEvent, timedEvent } = resolvePetQuickActions(state);
  const quickItems: MenuItemConstructorOptions[] = [];

  if (checkInEvent) {
    const todayCnt = store.getTodayEventCount(checkInEvent.id);
    const goal = store.getEffectiveDailyGoal(checkInEvent);
    const goalPart = goal > 0 ? ` (${todayCnt}/${goal}${checkInEvent.completion.unit})` : '';
    quickItems.push({
      label: `${checkInEvent.name}${goalPart} · ${checkInEvent.completion.actionLabel}`,
      click: () => handleCheckInEvent(checkInEvent.id, true),
    });
  }
  if (timedEvent) {
    quickItems.push({
      label: `${timedEvent.name} · ${timedEvent.completion.actionLabel}`,
      click: () => startEventOverlay(timedEvent.id),
    });
  }

  const customChars = store.getCustomCharacters();
  const characterItems: MenuItemConstructorOptions[] = [
    {
      label: '跟随今日焦点事件',
      type: 'radio',
      checked: pet.characterId === 'follow-focus',
      click: () => updatePetSetting({ characterId: 'follow-focus' }),
    },
    { type: 'separator' },
    ...CHARACTERS.map((c) => ({
      label: c.zhName,
      type: 'radio' as const,
      checked: pet.characterId === c.id,
      click: () => updatePetSetting({ characterId: c.id }),
    })),
    ...(customChars.length > 0
      ? [
          { type: 'separator' as const },
          ...customChars.map((c) => ({
            label: `${c.zhName}（自定义）`,
            type: 'radio' as const,
            checked: pet.characterId === c.id,
            click: () => updatePetSetting({ characterId: c.id }),
          })),
        ]
      : []),
  ];

  const sizeItems: MenuItemConstructorOptions[] = (['sm', 'md', 'lg'] as PetSize[]).map((sz) => ({
    label: PET_SIZE_SPECS[sz].label,
    type: 'radio',
    checked: pet.size === sz,
    click: () => updatePetSetting({ size: sz }),
  }));

  const template: MenuItemConstructorOptions[] = [
    ...quickItems,
    ...(quickItems.length > 0 ? [{ type: 'separator' as const }] : []),
    { label: '切换桌宠角色', submenu: characterItems },
    { label: '桌宠尺寸', submenu: sizeItems },
    {
      label: '窗口置顶',
      type: 'checkbox',
      checked: pet.alwaysOnTop,
      click: () => updatePetSetting({ alwaysOnTop: !pet.alwaysOnTop }),
    },
    {
      label: '重置桌宠位置',
      click: () => updatePetSetting({ position: null }),
    },
    { type: 'separator' },
    { label: '打开主界面', click: () => showMainWindow() },
    { label: '隐藏轻桌宠', click: () => updatePetSetting({ enabled: false }) },
  ];

  const menu = Menu.buildFromTemplate(template);
  menu.popup({ window: petWindow && !petWindow.isDestroyed() ? petWindow : undefined });
}

function targetDisplay() {
  const settings = store.getSettings();
  if (settings.toastPlacement === 'cursor') {
    try {
      return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    } catch {
      // The cursor's display may have been unplugged during the query.
    }
  } else if (settings.toastPlacement === 'display' && settings.toastDisplayId !== null) {
    const matched = screen.getAllDisplays().find((d) => d.id === settings.toastDisplayId);
    if (matched) return matched;
  }
  return screen.getPrimaryDisplay();
}

function keepToastOnScreen(): void {
  if (!toastWindow?.isVisible()) return;
  const display = screen.getAllDisplays().find(d => d.id === toastScreen) ?? screen.getPrimaryDisplay();
  const area = display.workArea;
  const bounds = toastWindow.getBounds();
  if (display.id === toastScreen && bounds.x >= area.x && bounds.y >= area.y &&
      bounds.x + bounds.width <= area.x + area.width && bounds.y + bounds.height <= area.y + area.height) return;
  const { x, y } = toastPosition(display);
  toastScreen = display.id;
  toastWindow.setPosition(x, y);
}

function revealToast(): void {
  if (!toastReady || !toastWindow || (!activeToast && !preview) || overlayState.active || pause.system) return;
  if ((pause.userPaused || pause.dnd) && !activeToast?.manual) return;
  if (activeToast?.slotKey && !validQueuedToast(activeToast, Date.now())) {
    forgetRound(activeToast.eventId);
    closeToastWindow();
    return;
  }
  const display = targetDisplay();
  const { x, y } = toastPosition(display);
  toastScreen = display.id;
  toastWindow.setPosition(x, y);
  toastWindow.setAlwaysOnTop(true, 'floating');
  if (activeToast) activeToast.shown = true;
  toastWindow.showInactive();
  toastWindow.moveTop();
  broadcastState();
}

function presentToastWindow(): void {
  if (!toastWindow || toastWindow.isDestroyed()) {
    toastReady = false;
    toastWindow = new BrowserWindow({
      width: toastW,
      height: toastH,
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

    const win = toastWindow;
    win.once('ready-to-show', () => {
      if (toastWindow !== win) return;
      toastReady = true;
      revealToast();
    });
    win.on('closed', () => {
      if (toastWindow === win) {
        toastWindow = null;
        toastReady = false;
      }
    });
    win.loadURL(getRendererUrl('toast'));
  } else {
    revealToast();
  }
}

function validQueuedToast(item: QueuedToast, now: number): boolean {
  const ev = store.getEventById(item.eventId);
  if (!ev?.enabled || rounds.get(item.eventId)?.roundId !== item.roundId) return false;
  if (!item.slotKey || item.shown) return true;
  if (ev.schedule.type !== 'daily' || item.scheduledAt === undefined) return false;
  const time = item.slotKey.split('@')[1];
  const age = now - item.scheduledAt;
  const { times, weekdays } = ev.schedule;
  return age >= 0 && age <= DAILY_GRACE_WINDOW_MS &&
    times.some(value => normalizeHHMM(value) === time) &&
    (!weekdays.length || weekdays.includes(new Date(item.scheduledAt).getDay()));
}

function flushToastQueue(): void {
  if (!pause.paused && !overlayState.active && !activeToast) {
    const now = Date.now();
    while (pendingToastQueue.length) {
      const next = pendingToastQueue.shift()!;
      if (validQueuedToast(next, now)) {
        showToastWindow(next);
        return;
      }
      forgetRound(next.eventId);
    }
  }
  broadcastState();
}

function closeToastWindow(showQueued = true): void {
  activeToast = null;
  preview = null;
  feedback = null;
  if (toastWindow && !toastWindow.isDestroyed()) {
    toastWindow.hide();
  }
  if (showQueued) {
    flushToastQueue();
  } else {
    broadcastState();
  }
}

function enqueueOrShowToast(payload: QueuedToast): void {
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

let overlayReady = false;
let overlayWaiting = false;
let overlayManual = false;

function getControlOverlayWindow(): BrowserWindow | null {
  if (primaryOverlayDisplayId !== null) {
    const win = overlayWindows.get(primaryOverlayDisplayId);
    if (win && !win.isDestroyed()) return win;
  }
  return overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : null;
}

function getTargetOverlayDisplays(): Electron.Display[] {
  const primary = screen.getPrimaryDisplay();
  if (store.getSettings().overlayScope !== 'all') return [primary];
  const all = screen.getAllDisplays();
  return all.length > 0 ? all : [primary];
}

function hideAllOverlayWindows(): void {
  for (const win of overlayWindows.values()) {
    if (!win.isDestroyed()) {
      win.setClosable(true);
      win.setFullScreen(false);
      win.hide();
    }
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setClosable(true);
    overlayWindow.setFullScreen(false);
    overlayWindow.hide();
  }
  syncPetWindowVisibility();
}

function ensureOverlayWindowForDisplay(display: Electron.Display, isControl: boolean, strictMode: boolean): BrowserWindow {
  const { x, y, width, height } = display.bounds ?? display.workArea;
  const hash = isControl ? 'overlay' : 'overlay-mirror';
  let win = overlayWindows.get(display.id);
  if (!win || win.isDestroyed()) {
    win = new BrowserWindow({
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
    const createdWin = win;
    const displayId = display.id;
    overlayReadyIds.delete(displayId);
    overlayWindows.set(displayId, createdWin);
    if (isControl) {
      overlayWindow = createdWin;
      overlayReady = false;
    }
    createdWin.once('ready-to-show', () => {
      if (overlayWindows.get(displayId) !== createdWin) return;
      overlayReadyIds.add(displayId);
      if (primaryOverlayDisplayId === displayId) overlayReady = true;
      revealOverlay();
    });
    createdWin.loadURL(getRendererUrl(hash));
    createdWin.on('close', (e) => {
      if (overlayState.active && overlayState.strictMode && !isQuitting) {
        e.preventDefault();
      }
    });
    createdWin.on('closed', () => {
      if (overlayWindows.get(displayId) === createdWin) {
        overlayWindows.delete(displayId);
        overlayReadyIds.delete(displayId);
      }
      if (overlayWindow === createdWin) {
        overlayWindow = null;
        overlayReady = false;
      }
      if (!isQuitting && overlayState.active && primaryOverlayDisplayId === displayId) {
        const remaining = Array.from(overlayWindows.keys());
        if (remaining.length > 0) {
          migrateOverlayControl(remaining[0]);
        } else {
          endEventOverlay('skipped');
        }
      }
    });
  } else {
    win.setBounds({ x, y, width, height });
    win.setClosable(!strictMode);
    win.setFullScreen(true);
    if (isControl) {
      overlayWindow = win;
      overlayReady = overlayReadyIds.has(display.id);
    }
  }
  return win;
}

function migrateOverlayControl(newDisplayId: number): void {
  primaryOverlayDisplayId = newDisplayId;
  const win = overlayWindows.get(newDisplayId);
  if (!win || win.isDestroyed()) return;
  overlayWindow = win;
  overlayReady = overlayReadyIds.has(newDisplayId);
  win.loadURL(getRendererUrl('overlay'));
  win.focus();
  broadcastState();
}

function syncOverlayDisplays(): void {
  if (!overlayState.active) {
    keepPetOnScreen();
    keepToastOnScreen();
    broadcastState();
    return;
  }
  keepPetOnScreen();
  keepToastOnScreen();
  const displays = getTargetOverlayDisplays();
  const activeIds = new Set(displays.map((d) => d.id));
  const strictMode = overlayState.strictMode;

  // Remove windows for disconnected displays
  for (const [id, win] of Array.from(overlayWindows.entries())) {
    if (!activeIds.has(id)) {
      overlayWindows.delete(id);
      overlayReadyIds.delete(id);
      if (overlayWindow === win) {
        overlayWindow = null;
        overlayReady = false;
      }
      if (!win.isDestroyed()) {
        win.setClosable(true);
        win.setFullScreen(false);
        win.hide();
      }
    }
  }

  // Ensure control display exists
  const primaryId = screen.getPrimaryDisplay().id;
  if (primaryOverlayDisplayId === null || !activeIds.has(primaryOverlayDisplayId)) {
    primaryOverlayDisplayId = activeIds.has(primaryId) ? primaryId : displays[0].id;
  }

  for (const d of displays) {
    const isControl = d.id === primaryOverlayDisplayId;
    ensureOverlayWindowForDisplay(d, isControl, strictMode);
  }
  const controlWin = getControlOverlayWindow();
  if (controlWin && overlayReadyIds.has(primaryOverlayDisplayId)) {
    controlWin.loadURL(getRendererUrl('overlay'));
  }
  revealOverlay();
}

function revealOverlay(): void {
  if (!overlayState.active) return;
  const control = getControlOverlayWindow();
  if (!control || !overlayReady) return;
  overlayWaiting = pause.system || ((pause.userPaused || pause.dnd) && !overlayManual);
  if (overlayWaiting) return;
  for (const [id, win] of overlayWindows.entries()) {
    if (win.isDestroyed() || !overlayReadyIds.has(id)) continue;
    win.setAlwaysOnTop(true, 'screen-saver');
    win.show();
  }
  syncPetWindowVisibility();
  control.focus();
  broadcastState();
}

function startEventOverlay(eventId: string, manual = true): void {
  const ev = store.getEventById(eventId);
  if (!ev) return;

  if (overlayState.active || pause.system || (!manual && (pause.userPaused || pause.dnd))) return;
  overlayManual = manual;
  overlayWaiting = true;
  if (ev.id === BUILTIN_BREAK_ID) idle.clear();
  const round = getRound(ev);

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
    remainingSec: totalSec,
    totalSec,
    strictMode,
    ...round,
    displayId: ++sequence,
  };

  const displays = getTargetOverlayDisplays();
  const primary = screen.getPrimaryDisplay();
  const controlDisplay = displays.find((d) => d.id === primary.id) ?? displays[0];
  primaryOverlayDisplayId = controlDisplay.id;

  // Hide any leftover windows not in current display set
  const wantedIds = new Set(displays.map((d) => d.id));
  for (const [id, win] of overlayWindows.entries()) {
    if (!wantedIds.has(id) && !win.isDestroyed()) {
      win.setClosable(true);
      win.setFullScreen(false);
      win.hide();
    }
  }

  for (const d of displays) {
    ensureOverlayWindowForDisplay(d, d.id === controlDisplay.id, strictMode);
  }
  revealOverlay();
}

function resetEventAfterResolution(ev: ReminderEvent, snoozeMinutes?: number): void {
  if (snoozeMinutes && snoozeMinutes > 0) {
    snoozes.set(ev.id, (snoozes.get(ev.id) ?? 0) + 1);
    const preSec = getPreviewSeconds(ev);
    if (preSec > 0 && snoozeMinutes * 60 > preSec) warned.delete(ev.id);
    else warned.add(ev.id);
    if (ev.schedule.type === 'interval') {
      intervalRemainingMap.set(ev.id, snoozeMinutes * 60);
      snoozedUntilMap.delete(ev.id);
    } else {
      snoozedUntilMap.set(ev.id, Date.now() + snoozeMinutes * 60 * 1000);
    }
    return;
  }

  forgetRound(ev.id);
  snoozedUntilMap.delete(ev.id);
  if (ev.schedule.type === 'interval') {
    if (store.isEventStoppedToday(ev)) {
      intervalRemainingMap.delete(ev.id);
    } else {
      intervalRemainingMap.set(ev.id, ev.schedule.intervalMin * 60);
    }
  }
}

function endEventOverlay(
  status: 'completed' | 'skipped',
  snoozeMinutes?: number,
  allowGoalToast = true
): boolean {
  const eventId = overlayState.eventId;
  const ev = eventId ? store.getEventById(eventId) : undefined;
  const elapsedSec =
    overlayState.totalSec > 0
      ? Math.max(1, overlayState.totalSec - overlayState.remainingSec)
      : undefined;

  let goalReachedEv: ReminderEvent | undefined;
  let goalReachedCharId: CharacterId | undefined;

  if (ev) {
    if (snoozeMinutes && snoozeMinutes > 0) {
      resetEventAfterResolution(ev, snoozeMinutes);
    } else {
      const saved = status === 'completed'
        ? recordCompletion(ev, overlayState.totalSec || undefined)
        : ev.completion.mode !== 'timed' || store.addEventLog(ev.id, 'skipped', elapsedSec ?? 0);
      // A failed write must never keep a timed overlay locked after its deadline.
      if (!saved && status === 'completed' && !overlayState.totalSec) return false;
      if (saved && typeof saved === 'object' && 'reached' in saved && saved.reached) {
        goalReachedEv = ev;
        goalReachedCharId = saved.characterId;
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
  primaryOverlayDisplayId = null;

  hideAllOverlayWindows();

  if (
    goalReachedEv &&
    allowGoalToast &&
    !pause.paused &&
    !activeToast &&
    !preview &&
    !pendingToastQueue.length
  ) {
    showGoalReachedToast(goalReachedEv, goalReachedCharId);
    return true;
  }

  flushToastQueue();
  return true;
}

function dispatchEventTrigger(ev: ReminderEvent, slotKey?: string, scheduledAt?: number): void {
  if (store.isEventStoppedToday(ev)) return;
  if (slotKey) {
    store.markSlotTriggered(ev.id, slotKey);
  }
  snoozedUntilMap.delete(ev.id);

  if (ev.presentation.style === 'overlay') {
    startEventOverlay(ev.id, false);
    return;
  }

  triggerToast(ev.id, slotKey, scheduledAt);
}

function handleCheckInEvent(eventId: string, allowGoalToast = false): RuntimeState {
  const ev = store.getEventById(eventId);
  if (!ev || (overlayState.strictMode && overlayState.eventId === eventId)) return getRuntimeState();
  if (overlayState.eventId === eventId) {
    endEventOverlay('completed', undefined, allowGoalToast);
  } else {
    const result = recordCompletion(ev);
    if (!result) return getRuntimeState();
    resetEventAfterResolution(ev);
    removeEventFromQueue(ev.id);
    if (
      result.reached &&
      allowGoalToast &&
      !pause.paused &&
      !overlayState.active &&
      (!activeToast || activeToast.eventId === ev.id) &&
      !preview &&
      !pendingToastQueue.length
    ) {
      showGoalReachedToast(ev, result.characterId);
    } else if (activeToast?.eventId === ev.id) {
      closeToastWindow();
    } else {
      broadcastState();
    }
  }
  return getRuntimeState();
}

// Synchronous transitions invalidate the display before another IPC can be handled.
function actOnReminder(sender: Electron.WebContents, id: number, action: ReminderAction): boolean {
  if (!Number.isSafeInteger(id) || pause.system) return false;
  const control = getControlOverlayWindow();
  if (sender === control?.webContents) {
    if (overlayWaiting || !overlayState.active || overlayState.displayId !== id || overlayState.strictMode) return false;
    const ev = store.getEventById(overlayState.eventId!);
    if (!ev) return false;
    if (action === 'snooze' && canSnooze(ev.id)) endEventOverlay('skipped', ev.presentation.snoozeMinutes);
    else if (action === 'dismiss') endEventOverlay('skipped');
    else if (action === 'complete' && !overlayState.totalSec) return endEventOverlay('completed');
    else return false;
    return true;
  }
  if (sender !== toastWindow?.webContents || overlayState.active) return false;
  if (preview?.displayId === id && !pause.paused) {
    const ev = store.getEventById(preview.eventId);
    if (!ev?.enabled) return false;
    if (action === 'start') startEventOverlay(ev.id);
    else if (action === 'snooze' && canSnooze(ev.id, true)) {
      const round = getRound(ev);
      postponed.add(ev.id);
      const minutes = ev.presentation.snoozeMinutes;
      preview = null;
      resetEventAfterResolution(ev, minutes);
      showFeedback(round, 'snooze', pickLine(round.characterId, 'snooze', minutes));
    } else return false;
    return true;
  }
  const toast = activeToast;
  if (!toast?.shown || toast.displayId !== id) return false;
  const ev = store.getEventById(toast.eventId);
  if (!ev) return false;
  if (toast.goalReached) {
    if (action === 'dismiss') {
      forgetRound(ev.id);
      closeToastWindow();
      return true;
    }
    if (action === 'add_goal_1' || action === 'add_goal_2') {
      const delta = action === 'add_goal_1' ? 1 : 2;
      const res = store.increaseDailyGoalToday(ev.id, delta);
      if (!res.ok) return false;
      if (ev.enabled) initEventTimer(ev);
      showFeedback(toast, 'completed', `今日目标已增至 ${res.effectiveGoal} ${ev.completion.unit}`);
      return true;
    }
    return false;
  }
  const timed = ev.completion.mode === 'timed';
  if (action === 'start' && timed) {
    startEventOverlay(ev.id);
  } else if (action === 'complete') {
    const result = recordCompletion(ev, ev.completion.mode === 'timed' ? ev.completion.durationMin * 60 : undefined);
    if (!result) return false;
    resetEventAfterResolution(ev);
    if (result.reached) {
      showGoalReachedToast(ev, toast.characterId);
    } else {
      showFeedback(toast, result.kind, result.quote);
    }
  } else if (action === 'snooze' && canSnooze(ev.id)) {
    const minutes = ev.presentation.snoozeMinutes;
    resetEventAfterResolution(ev, minutes);
    showFeedback(toast, 'snooze', pickLine(toast.characterId, 'snooze', minutes));
  } else if (action === 'dismiss') {
    if (timed && !store.addEventLog(ev.id, 'skipped', 0)) return false;
    resetEventAfterResolution(ev);
    showFeedback(toast, 'dismiss', '下次见！');
  } else return false;
  return true;
}

function startTimerLoop(): void {
  if (tickInterval) clearInterval(tickInterval);
  lastOutsideWorkHours = isOutsideWorkHours();
  tickInterval = setInterval(() => {
    const now = new Date();
    const nowMs = now.getTime();

    const expired = pause.expire(nowMs);
    if (expired) syncPause();
    const outsideNow = isOutsideWorkHours(now);
    const workChanged = outsideNow !== lastOutsideWorkHours;
    if (workChanged) {
      lastOutsideWorkHours = outsideNow;
      if (outsideNow && preview) cancelPreview(preview.eventId, true);
      broadcastState();
    }
    const todayKey = formatDateKey(now);
    if (trayDay !== todayKey) {
      const expiredIds = store.pruneStaleDailyGoalOverrides(todayKey);
      for (const id of expiredIds) {
        const ev = store.getEventById(id);
        if (ev?.enabled && ev.schedule.type === 'interval') {
          initEventTimer(ev);
        }
      }
      broadcastState();
    }
    if (pause.system) return;
    const resetBreak = updateIdle(nowMs);
    if (overlayState.active) {
      if (!overlayWaiting && overlayState.totalSec > 0) {
        overlayState.remainingSec -= 1;
        if (overlayState.remainingSec <= 0) {
          endEventOverlay('completed');
          return;
        }
        broadcastState(true);
      }
      return;
    }
    if (!pause.paused) checkDue(now, !expired, resetBreak);
  }, 1000);
}

function checkDue(now: Date, tick: boolean, resetBreak = false): void {
  const nowMs = now.getTime();
  let changed = resetBreak;
  const todayKey = formatDateKey(now);
  const todayDow = now.getDay();
  const outsideWork = isOutsideWorkHours(now);

  const alerts: { ev: ReminderEvent; seconds: number }[] = [];
  for (const ev of store.getEvents()) {
    if (!ev.enabled) continue;
    if (store.isEventStoppedToday(ev)) continue;
    if (isEventQueuedOrActive(ev.id)) continue;
    if (ev.id === BUILTIN_BREAK_ID && (idle.frozen || resetBreak)) {
      changed = true;
      continue;
    }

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

    // 2. Interval schedule (frozen during non-work hours when enabled)
    if (ev.schedule.type === 'interval') {
      if (outsideWork) {
        cancelPreview(ev.id, true);
        continue;
      }
      const cur = intervalRemainingMap.get(ev.id) ?? ev.schedule.intervalMin * 60;
      const next = Math.max(0, cur - (tick ? 1 : 0));
      intervalRemainingMap.set(ev.id, next);
      changed = true;
      const preSec = getPreviewSeconds(ev);
      if (preSec > 0 && next > 0 && next <= preSec) alerts.push({ ev, seconds: next });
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
          dispatchEventTrigger(ev, slotKey, slotTimeMs);
          changed = true;
          if (overlayState.active) return;
          break;
        }
      }
    }
    // Keep daily countdown labels updating smoothly every second
    changed = true;
  }

  alerts.sort((a, b) => a.seconds - b.seconds);
  for (const { ev, seconds } of alerts) updatePreview(ev, seconds);

  if (celebrateUntil > 0 && nowMs > celebrateUntil) {
    celebration = undefined;
    celebrateUntil = 0;
    celebrateEventId = null;
    changed = true;
  }

  if (changed) {
    broadcastState(true);
  }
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
  if (eventId === BUILTIN_BREAK_ID) idle.clear();
  forgetRound(eventId);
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
    primaryOverlayDisplayId = null;
    hideAllOverlayWindows();
  }

  if (activeToast?.eventId === eventId) closeToastWindow();
  else flushToastQueue();
}

const MAX_CHAR_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_CHAR_IMAGE_DIM = 1024;
const ALLOWED_IMAGE_EXTS = new Set(['.png', '.webp', '.jpg', '.jpeg']);

function getCharactersRootDir(): string {
  return path.join(app.getPath('userData'), 'characters');
}

function sniffImageExt(buf: Buffer): '.png' | '.webp' | '.jpg' | null {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return '.png';
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return '.jpg';
  }
  if (
    buf.length >= 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

function parseWebpSize(buf: Buffer): { width: number; height: number } | null {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const riffSize = buf.readUInt32LE(4) + 8;
  if (riffSize > buf.length) return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function saveValidatedCharacterImage(charId: string, pose: CharacterPose, srcPath: string): { filename?: string; error?: string } {
  if (!srcPath || typeof srcPath !== 'string') return { error: '无效的图片路径' };
  const ext = path.extname(srcPath).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) return { error: '仅支持 PNG / WebP / JPEG 图片' };
  let raw: Buffer;
  try {
    const stat = fs.statSync(srcPath);
    if (!stat.isFile() || stat.size === 0) return { error: '文件为空或不存在' };
    if (stat.size > MAX_CHAR_IMAGE_BYTES) return { error: '单张图片不能超过 2 MB' };
    raw = fs.readFileSync(srcPath);
  } catch {
    return { error: '无法读取所选图片文件' };
  }
  const sniffed = sniffImageExt(raw);
  if (!sniffed) return { error: '文件内容不是有效的 PNG / WebP / JPEG 图片' };

  let outputBuf = raw;
  let outExt: string = sniffed;
  if (sniffed === '.webp') {
    // Electron's nativeImage only decodes PNG/JPEG, while Chromium renders WebP natively.
    const size = parseWebpSize(raw);
    if (!size) return { error: 'WebP 图片头无效或已损坏，请更换文件' };
    if (size.width > 4096 || size.height > 4096) return { error: 'WebP 图片分辨率过大（请 ≤ 4096px）' };
  } else {
    try {
      const img = nativeImage.createFromBuffer(raw);
      if (img.isEmpty()) return { error: '图片无法解码，请更换文件' };
      const size = img.getSize();
      if (size.width > MAX_CHAR_IMAGE_DIM || size.height > MAX_CHAR_IMAGE_DIM) {
        const resized =
          size.width >= size.height
            ? img.resize({ width: MAX_CHAR_IMAGE_DIM, quality: 'good' })
            : img.resize({ height: MAX_CHAR_IMAGE_DIM, quality: 'good' });
        outputBuf = resized.toPNG();
        outExt = '.png';
      }
    } catch {
      return { error: '图片解析失败，请更换文件' };
    }
  }

  const root = path.resolve(getCharactersRootDir());
  const dir = path.resolve(root, charId);
  if (!dir.startsWith(root + path.sep)) return { error: '非法角色目录' };
  fs.mkdirSync(dir, { recursive: true });
  const filename = `${pose}${outExt}`;
  const dest = path.resolve(dir, filename);
  if (!dest.startsWith(dir + path.sep)) return { error: '非法目标路径' };
  fs.writeFileSync(dest, outputBuf);
  return { filename };
}

function registerCustomAssetProtocol(): void {
  if (!protocol?.handle) return;
  protocol.handle('sip-asset', (req) => {
    try {
      const url = new URL(req.url);
      if (url.hostname !== 'character') return new Response('Not Found', { status: 404 });
      const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
      if (parts.length !== 2) return new Response('Bad Request', { status: 400 });
      const [charId, filename] = parts;
      if (!/^[a-zA-Z0-9_-]{2,48}$/.test(charId) || !/^[a-zA-Z0-9_.-]+\.(png|webp|jpg|jpeg)$/i.test(filename) || filename.includes('..')) {
        return new Response('Forbidden', { status: 403 });
      }
      const root = path.resolve(getCharactersRootDir());
      const target = path.resolve(root, charId, filename);
      if (!target.startsWith(root + path.sep) || !fs.existsSync(target)) {
        return new Response('Not Found', { status: 404 });
      }
      const ext = path.extname(target).toLowerCase();
      const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
      const data = fs.readFileSync(target);
      return new Response(data, { headers: { 'Content-Type': mime } });
    } catch {
      return new Response('Internal Error', { status: 500 });
    }
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('state:get', () => getRuntimeState());
  ipcMain.handle('displays:list', () => listDisplays());

  ipcMain.handle('timer:toggle-pause', (_e, requested?: boolean) => {
    const shouldPause = typeof requested === 'boolean' ? requested : !pause.userPaused;
    setUserPause(shouldPause ? 'indefinite' : null);
    return getRuntimeState();
  });

  ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
    const prev = store.getSettings();
    let adjustedPartial = partial;
    const positionUnchanged =
      partial.pet?.position === undefined ||
      JSON.stringify(partial.pet.position) === JSON.stringify(prev.pet.position);
    if (
      partial.pet?.size &&
      partial.pet.size !== prev.pet.size &&
      positionUnchanged &&
      petWindow &&
      !petWindow.isDestroyed()
    ) {
      const b = petWindow.getBounds();
      const display = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
      const reanchored = reanchorPetForSizeChange(
        { x: b.x, y: b.y },
        prev.pet.size,
        partial.pet.size,
        display.workArea
      );
      adjustedPartial = {
        ...partial,
        pet: {
          ...prev.pet,
          ...partial.pet,
          position: { x: reanchored.x, y: reanchored.y, displayId: display.id },
        },
      };
    }
    const next = store.updateSettings(adjustedPartial);
    if (prev.idleBreakEnabled !== next.idleBreakEnabled || prev.idleBreakMinutes !== next.idleBreakMinutes) {
      idle.clear();
      updateIdle(Date.now(), true);
    }
    if (prev.dndSyncEnabled !== next.dndSyncEnabled) {
      dndWatcher.setEnabled(next.dndSyncEnabled);
    }
    if (prev.workHoursEnabled !== next.workHoursEnabled || JSON.stringify(prev.workHours) !== JSON.stringify(next.workHours)) {
      lastOutsideWorkHours = isOutsideWorkHours();
      if (lastOutsideWorkHours && preview) cancelPreview(preview.eventId, true);
    }
    if (partial.launchAtStartup !== undefined && partial.launchAtStartup !== prev.launchAtStartup) {
      applyLaunchAtStartup(next.launchAtStartup);
    }
    if (JSON.stringify(prev.pet) !== JSON.stringify(next.pet)) {
      applyPetSettingsChange(prev.pet, next.pet);
    }
    broadcastState();
    return getRuntimeState();
  });

  // Custom Characters
  ipcMain.handle('character:pick-image', async () => {
    const res = await dialog.showOpenDialog({
      title: '选择角色图片（PNG / WebP / JPEG，≤ 2 MB）',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'webp', 'jpg', 'jpeg'] }],
    });
    if (res.canceled || !res.filePaths?.[0]) return { canceled: true };
    const fp = res.filePaths[0];
    try {
      const stat = fs.statSync(fp);
      if (stat.size > MAX_CHAR_IMAGE_BYTES) {
        return { canceled: false, error: '单张图片不能超过 2 MB' };
      }
      const raw = fs.readFileSync(fp);
      if (!sniffImageExt(raw)) {
        return { canceled: false, error: '文件内容不是有效的 PNG / WebP / JPEG 图片' };
      }
    } catch {
      return { canceled: false, error: '无法读取所选文件' };
    }
    return { canceled: false, filePath: fp };
  });

  ipcMain.handle('character:import', (_e, input: CustomCharacterImportInput) => {
    const zhName = (input?.zhName ?? '').trim().slice(0, 16);
    if (!zhName) return { ok: false, error: '请填写角色名称', state: getRuntimeState() };
    const idlePath = input?.poseFiles?.idle;
    if (!idlePath) return { ok: false, error: '请先选择待机图（idle）', state: getRuntimeState() };

    const id = 'custom-' + crypto.randomUUID().slice(0, 8);
    const savedPoses: Partial<Record<CharacterPose, string>> = {};
    const charDir = path.resolve(getCharactersRootDir(), id);
    try {
      for (const pose of CHARACTER_POSES) {
        const srcPath = input.poseFiles?.[pose];
        if (!srcPath) continue;
        const result = saveValidatedCharacterImage(id, pose, srcPath);
        if (result.error || !result.filename) {
          throw new Error(`${pose}: ${result.error ?? '保存失败'}`);
        }
        savedPoses[pose] = result.filename;
      }
      if (!savedPoses.idle) throw new Error('待机图保存失败');
      const colors = deriveThemeColors(input.bg);
      const meta: CustomCharacterMeta = {
        id,
        name: (input.name ?? '').trim().slice(0, 24) || zhName,
        zhName,
        ...colors,
        includeInAuto: input.includeInAuto !== false,
        poses: savedPoses,
        createdAt: Date.now(),
      };
      store.addCustomCharacter(meta);
      broadcastState();
      return { ok: true, state: getRuntimeState() };
    } catch (err) {
      if (fs.existsSync(charDir)) {
        try { fs.rmSync(charDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
      return { ok: false, error: err instanceof Error ? err.message : '导入失败', state: getRuntimeState() };
    }
  });

  ipcMain.handle('character:update', (_e, id: string, patch: CustomCharacterUpdateInput) => {
    const existing = store.getCustomCharacterById(id);
    if (!existing) return { ok: false, error: '未找到该自定义角色', state: getRuntimeState() };
    const poseUpdates: Partial<Record<CharacterPose, string>> = {};
    if (patch.poseFiles) {
      for (const pose of CHARACTER_POSES) {
        const srcPath = patch.poseFiles[pose];
        if (!srcPath) continue;
        const res = saveValidatedCharacterImage(id, pose, srcPath);
        if (res.error || !res.filename) {
          return { ok: false, error: res.error ?? '图片更新失败', state: getRuntimeState() };
        }
        poseUpdates[pose] = res.filename;
      }
    }
    const colorPatch = patch.bg ? deriveThemeColors(patch.bg) : {};
    store.updateCustomCharacter(id, {
      zhName: patch.zhName ? patch.zhName.trim().slice(0, 16) : existing.zhName,
      name: patch.name ? patch.name.trim().slice(0, 24) : existing.name,
      includeInAuto: patch.includeInAuto !== undefined ? patch.includeInAuto : existing.includeInAuto,
      ...colorPatch,
      poses: Object.keys(poseUpdates).length ? poseUpdates : undefined,
    });
    broadcastState();
    return { ok: true, state: getRuntimeState() };
  });

  ipcMain.handle('character:delete', (_e, id: string, fallbackToAuto = false) => {
    const referenced = store.getEventsReferencingCharacter(id);
    if (referenced.length > 0 && !fallbackToAuto) {
      return { ok: false, referencedEvents: referenced, state: getRuntimeState() };
    }
    const result = store.deleteCustomCharacter(id, fallbackToAuto);
    if (result.removed) {
      for (const [eventId, round] of Array.from(rounds.entries())) {
        if (round.characterId === id) forgetRound(eventId);
      }
      const root = path.resolve(getCharactersRootDir());
      const charDir = path.resolve(root, id);
      if (charDir.startsWith(root + path.sep) && fs.existsSync(charDir)) {
        try { fs.rmSync(charDir, { recursive: true, force: true }); } catch { /* ignore */ }
      }
      broadcastState();
    }
    return { ok: result.removed, referencedEvents: result.referencedEvents, state: getRuntimeState() };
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

    cancelPreview(id, true);
    if (prev?.visual.characterId !== updated.visual.characterId && !isEventQueuedOrActive(id)) {
      const round = rounds.get(id);
      if (round) {
        round.characterId = updated.visual.characterId === 'auto' ? pickRandomCharacterId() : updated.visual.characterId;
        round.quote = promptFor(updated, round.characterId);
      }
    }
    const scheduleChanged = JSON.stringify(prev?.schedule) !== JSON.stringify(updated.schedule);
    const goalChanged =
      prev?.completion.dailyGoal !== updated.completion.dailyGoal ||
      prev?.completion.mode !== updated.completion.mode;
    if (scheduleChanged || goalChanged || !prev?.enabled) {
      removeEventFromQueue(id);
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
      removeEventFromQueue(id);
      initEventTimer(reset);
      broadcastState();
    }
    return getRuntimeState();
  });

  // Event Runtime Actions
  ipcMain.handle('event:check-in', (e, eventId: string) => {
    if (e.sender === mainWindow?.webContents) return handleCheckInEvent(eventId, false);
    if (e.sender === petWindow?.webContents) return handleCheckInEvent(eventId, true);
    return getRuntimeState();
  });

  ipcMain.handle('event:undo-last', (_e, eventId: string) => {
    const wasStopped = (() => {
      const ev = store.getEventById(eventId);
      return ev ? store.isEventStoppedToday(ev) : false;
    })();
    store.undoLastEventLogToday(eventId);
    const ev = store.getEventById(eventId);
    if (ev && wasStopped && !store.isEventStoppedToday(ev) && ev.enabled) {
      if (activeToast?.eventId === ev.id && activeToast.goalReached) {
        closeToastWindow(true);
      }
      initEventTimer(ev);
    }
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('event:increase-goal-today', (_e, eventId: string, delta: number) => {
    const res = store.increaseDailyGoalToday(eventId, delta);
    if (res.ok) {
      const ev = store.getEventById(eventId);
      if (ev?.enabled) {
        initEventTimer(ev);
      }
      if (activeToast?.eventId === eventId && activeToast.goalReached) {
        closeToastWindow(true);
      }
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:stop-today', (_e, eventId: string) => {
    const ok = store.stopEventToday(eventId);
    if (ok) {
      pauseEventForToday(eventId);
      if (activeToast?.eventId === eventId) {
        closeToastWindow(true);
      } else {
        broadcastState();
      }
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:reset-timer', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) {
      removeEventFromQueue(eventId);
      initEventTimer(ev);
      broadcastState();
    }
    return getRuntimeState();
  });

  ipcMain.handle('event:start-timed', (e, eventId: string) => {
    if (e.sender === mainWindow?.webContents || e.sender === petWindow?.webContents) {
      startEventOverlay(eventId);
    }
    return getRuntimeState();
  });

  ipcMain.handle('reminder:action', (e, id: number, action: ReminderAction) =>
    actOnReminder(e.sender, id, action));

  ipcMain.handle('test:event-toast', (_e, eventId: string) => {
    triggerToast(eventId, undefined, undefined, true);
  });

  ipcMain.handle('test:event-overlay', (_e, eventId: string) => {
    const ev = store.getEventById(eventId);
    if (ev) startEventOverlay(ev.id);
  });

  // Logs & Data
  ipcMain.handle('log:delete', (_e, logId: string) => {
    const eventId = store.deleteEventLog(logId);
    if (eventId) {
      const ev = store.getEventById(eventId);
      if (ev?.enabled && !store.isEventStoppedToday(ev)) {
        if (activeToast?.eventId === ev.id && activeToast.goalReached) {
          closeToastWindow(true);
        }
        if (ev.schedule.type === 'interval' && !intervalRemainingMap.has(eventId)) {
          initEventTimer(ev);
        }
      }
    }
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('logs:clear', () => {
    store.clearAllLogs();
    for (const ev of store.getEvents()) {
      if (ev.enabled && ev.schedule.type === 'interval' && !intervalRemainingMap.has(ev.id)) {
        initEventTimer(ev);
      }
    }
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

  // Desktop Pet (#pet)
  ipcMain.on('pet:set-ignore-mouse', (e, ignore: boolean) => {
    if (e.sender !== petWindow?.webContents || !petWindow || petWindow.isDestroyed()) return;
    if (ignore) {
      petWindow.setIgnoreMouseEvents(true, { forward: true });
    } else {
      petWindow.setIgnoreMouseEvents(false);
    }
  });

  ipcMain.on('pet:drag-start', (e) => {
    if (e.sender !== petWindow?.webContents || !petWindow || petWindow.isDestroyed()) return;
    const cursor = screen.getCursorScreenPoint();
    const [wx, wy] = petWindow.getPosition();
    petDragAnchor = { offsetX: cursor.x - wx, offsetY: cursor.y - wy };
  });

  ipcMain.on('pet:drag-move', (e) => {
    if (e.sender !== petWindow?.webContents || !petWindow || petWindow.isDestroyed() || !petDragAnchor) return;
    const cursor = screen.getCursorScreenPoint();
    petWindow.setPosition(
      Math.round(cursor.x - petDragAnchor.offsetX),
      Math.round(cursor.y - petDragAnchor.offsetY)
    );
  });

  ipcMain.handle('pet:drag-end', (e) => {
    if (e.sender !== petWindow?.webContents || !petWindow || petWindow.isDestroyed()) {
      return getRuntimeState();
    }
    petDragAnchor = null;
    const b = petWindow.getBounds();
    const display = screen.getDisplayNearestPoint({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const pet = store.getSettings().pet;
    const snapped = clampAndSnapPetPosition({ x: b.x, y: b.y }, pet.size, display.workArea);
    petWindow.setPosition(snapped.x, snapped.y);
    store.updateSettings({
      pet: { ...pet, position: { x: snapped.x, y: snapped.y, displayId: display.id } },
    });
    broadcastState();
    return getRuntimeState();
  });

  ipcMain.handle('pet:context-menu', (e) => {
    if (e.sender !== petWindow?.webContents) return;
    showPetContextMenu();
  });

  ipcMain.handle('pet:open-main', () => {
    showMainWindow();
  });

  ipcMain.handle('pet:reset-position', () => {
    return updatePetSetting({ position: null });
  });
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    if (argv.includes('--test-water')) {
      triggerToast(BUILTIN_WATER_ID);
      return;
    }
    if (argv.includes('--test-break')) {
      triggerToast(BUILTIN_BREAK_ID);
      return;
    }
    showMainWindow();
  });

  app.whenReady().then(() => {
    try {
      store = new LocalStore();
    } catch (error) {
      dialog.showErrorBox('无法安全打开提醒数据', '为保护原始数据，应用已停止启动。请检查数据文件及目录权限。\\n' + String(error));
      app.quit();
      return;
    }
    powerMonitor.on('lock-screen', onLock);
    powerMonitor.on('unlock-screen', onUnlock);
    powerMonitor.on('suspend', onSuspend);
    powerMonitor.on('resume', onResume);
    screen.on('display-added', syncOverlayDisplays);
    screen.on('display-removed', syncOverlayDisplays);
    screen.on('display-metrics-changed', syncOverlayDisplays);
    registerCustomAssetProtocol();
    dndWatcher.setEnabled(store.getSettings().dndSyncEnabled);
    syncAllEventTimers();

    tray = new Tray(createTrayIcon());
    tray.on('double-click', () => showMainWindow());
    tray.on('click', () => showMainWindow());
    updateTrayMenu();

    registerIpcHandlers();
    setupAutoUpdater();
    createMainWindow();
    if (store.getSettings().pet.enabled) {
      syncPetWindowVisibility();
    }
    startTimerLoop();

    if (process.argv.includes('--test-water')) {
      setTimeout(() => triggerToast(BUILTIN_WATER_ID), 1200);
    } else if (process.argv.includes('--test-break')) {
      setTimeout(() => triggerToast(BUILTIN_BREAK_ID), 1200);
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
    powerMonitor.off('lock-screen', onLock);
    powerMonitor.off('unlock-screen', onUnlock);
    powerMonitor.off('suspend', onSuspend);
    powerMonitor.off('resume', onResume);
    screen.off('display-added', syncOverlayDisplays);
    screen.off('display-removed', syncOverlayDisplays);
    screen.off('display-metrics-changed', syncOverlayDisplays);
    dndWatcher.dispose();
    destroyPetWindow();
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
