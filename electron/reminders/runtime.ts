import { powerMonitor } from 'electron';
import { CHARACTERS } from '../../shared/characters';
import {
  ALL_WEEKDAYS,
  computeNextDailyOccurrence,
  isWithinWorkHours,
  normalizeHHMM,
  resolveEventCharacter,
} from '../../shared/events';
import {
  AppSettings,
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  EventRuntimeStatus,
  Feedback,
  OverlayState,
  Preview,
  ReminderAction,
  ReminderEvent,
  ReminderEventDraft,
  ReminderRound,
  RuntimeState,
  ToastPayload,
} from '../../shared/types';
import { BreakIdle, PauseChoice, PauseState, resolveNextWorkStart } from '../activity';
import type { PetCountdownSignature } from '../desktopPet';
import { DndWatcher } from '../dnd';
import { pickLine } from '../lines';
import type { PauseSummary } from '../shell';
import { formatDateKey, LocalStore } from '../store';
import type { ReminderWindowsController } from './windows';

export type ReminderRuntimeSnapshot = Pick<
  RuntimeState,
  | 'paused'
  | 'pauseLabel'
  | 'userPaused'
  | 'pauseUntil'
  | 'dndActive'
  | 'outsideWorkHours'
  | 'nextWorkStartAt'
  | 'eventRuntime'
  | 'activeToast'
  | 'preview'
  | 'feedback'
  | 'celebration'
  | 'pendingToastCount'
  | 'overlay'
  | 'celebrateUntil'
  | 'celebrateEventId'
>;

export interface ReminderRuntimeDeps {
  getStore: () => LocalStore;
  windows: ReminderWindowsController;
  getTrayDay: () => string;
  broadcastState: (countdownOnly?: boolean) => void;
}

export interface ReminderRuntimeController {
  init(): void;
  startTimerLoop(): void;
  onPower(key: 'locked' | 'suspended', value: boolean): void;
  dispose(): void;

  revealToast(): void;
  revealOverlay(): void;
  abandonOverlay(): void;
  emergencyExitOverlay(): void;

  getSnapshot(now?: Date): ReminderRuntimeSnapshot;
  getPauseSummary(): PauseSummary;
  isOutsideWorkHours(now?: Date): boolean;
  isOverlayActive(): boolean;
  isOverlayStrictMode(): boolean;
  getPetCountdownSignature(now?: Date): PetCountdownSignature;

  setUserPause(choice: PauseChoice): void;
  toggleUserPause(requested?: boolean): void;
  handleSettingsChanged(prev: AppSettings, next: AppSettings): void;
  forgetCharacterRounds(characterId: string): void;

  createEvent(draft: ReminderEventDraft): void;
  updateEvent(id: string, patch: Partial<ReminderEventDraft>): void;
  deleteEvent(id: string): void;
  toggleEvent(id: string, enabled?: boolean): void;
  reorderEvents(orderedIds: string[]): void;
  resetBuiltInEvent(id: string): void;

  checkInEvent(eventId: string, allowGoalToast?: boolean): void;
  undoLastEventLogToday(eventId: string): void;
  increaseDailyGoalToday(eventId: string, delta: number): void;
  stopEventToday(eventId: string): void;
  resetEventTimer(eventId: string): void;
  startEventOverlay(eventId: string, manual?: boolean): void;
  triggerToast(eventId: string, slotKey?: string, scheduledAt?: number, manual?: boolean): void;
  actOnReminder(sender: Electron.WebContents, id: number, action: ReminderAction): boolean;

  deleteEventLog(logId: string): void;
  clearAllLogs(): void;
}

const DAILY_GRACE_WINDOW_MS = 15 * 60 * 1000; // 15 min grace window after sleep/restart
const FEEDBACK_MS = 700;

type QueuedToast = Omit<ToastPayload, 'displayId'>;

function getPreviewSeconds(ev: ReminderEvent): number {
  return ev.presentation.previewSeconds ?? 30;
}

function promptFor(ev: ReminderEvent, id: CharacterId): string {
  if (ev.id === BUILTIN_WATER_ID) return pickLine(id, 'water');
  if (ev.id === BUILTIN_BREAK_ID) return pickLine(id, 'rest');
  return '';
}

export function createReminderRuntime(deps: ReminderRuntimeDeps): ReminderRuntimeController {
  const { windows } = deps;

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
  const pendingToastQueue: QueuedToast[] = [];
  const rounds = new Map<string, ReminderRound>();
  // Suppression lasts until resolution, even if the toast window becomes free again.
  const warned = new Set<string>();
  const postponed = new Set<string>();

  let sequence = 0;
  let activeToast: ToastPayload | null = null;
  let preview: Preview | null = null;
  let feedback: Feedback | null = null;
  let celebration: RuntimeState['celebration'];
  let celebrateUntil = 0;
  let celebrateEventId: string | null = null;
  let lastRolledCharId: CharacterId | null = null;
  let lastOutsideWorkHours = false;
  let overlayWaiting = false;
  let overlayManual = false;
  let tickInterval: NodeJS.Timeout | null = null;

  let overlayState: OverlayState = {
    active: false,
    eventId: null,
    remainingSec: 0,
    totalSec: 5 * 60,
    strictMode: false,
  };

  function getAutoCharacterPool(): CharacterId[] {
    const store = deps.getStore();
    const customIds = store
      .getCustomCharacters()
      .filter((c) => c.includeInAuto)
      .map((c) => c.id);
    return [...CHARACTERS.map((c) => c.id), ...customIds];
  }

  function pickRandomCharacterId(): CharacterId {
    const all = getAutoCharacterPool();
    const pool = all.length > 1 ? all.filter((id) => id !== lastRolledCharId) : all;
    const chosen = pool[Math.floor(Math.random() * pool.length)] ?? CHARACTERS[0].id;
    lastRolledCharId = chosen;
    return chosen;
  }

  function isOutsideWorkHours(now: Date = new Date()): boolean {
    const settings = deps.getStore().getSettings();
    if (!settings.workHoursEnabled) return false;
    return !isWithinWorkHours(now, settings.workHours);
  }

  function getRound(ev: ReminderEvent): ReminderRound {
    const existing = rounds.get(ev.id);
    if (existing) return existing;
    const characterId =
      ev.visual.characterId === 'auto' ? pickRandomCharacterId() : ev.visual.characterId;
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
    windows.hideToastWindow();
  }

  function forgetRound(id: string): void {
    cancelPreview(id);
    rounds.delete(id);
    warned.delete(id);
    postponed.delete(id);
    snoozes.delete(id);
    if (feedback?.eventId === id) {
      feedback = null;
      windows.hideToastWindow();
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
    const events = deps.getStore().getEvents();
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

  function canSnooze(id: string, preAlert = false): boolean {
    const limit = deps.getStore().getEventById(id)?.presentation.snoozeLimit;
    return limit == null ? !preAlert || !postponed.has(id) : (snoozes.get(id) ?? 0) < limit;
  }

  function updateIdle(now: number, force = false): boolean {
    const store = deps.getStore();
    const settings = store.getSettings();
    if (!settings.idleBreakEnabled && !idle.frozen) return false;
    const ev = store.getEventById(BUILTIN_BREAK_ID);
    if (
      !settings.idleBreakEnabled ||
      !ev?.enabled ||
      ev.schedule.type !== 'interval' ||
      overlayState.eventId === ev.id ||
      activeToast?.eventId === ev.id ||
      pendingToastQueue.some((item) => item.eventId === ev.id && item.shown) ||
      snoozes.has(ev.id)
    ) {
      idle.clear();
      return false;
    }
    if (pause.system || isOutsideWorkHours(new Date(now))) return false;
    const remaining = intervalRemainingMap.get(ev.id);
    const preSec = getPreviewSeconds(ev);
    idle.sample(
      settings,
      now,
      () => powerMonitor.getSystemIdleTime(),
      force || remaining === 1 || (preSec > 0 && remaining === preSec + 1)
    );
    if (!pause.paused && idle.takeReturn()) {
      initEventTimer(ev);
      return true;
    }
    if (idle.frozen) {
      cancelPreview(ev.id, true);
      if (pendingToastQueue.some((item) => item.eventId === ev.id)) removeEventFromQueue(ev.id);
      if (rounds.has(ev.id)) forgetRound(ev.id);
    }
    return false;
  }

  function validQueuedToast(item: QueuedToast, now: number): boolean {
    const ev = deps.getStore().getEventById(item.eventId);
    if (!ev?.enabled || rounds.get(item.eventId)?.roundId !== item.roundId) return false;
    if (!item.slotKey || item.shown) return true;
    if (ev.schedule.type !== 'daily' || item.scheduledAt === undefined) return false;
    const time = item.slotKey.split('@')[1];
    const age = now - item.scheduledAt;
    const { times, weekdays } = ev.schedule;
    return (
      age >= 0 &&
      age <= DAILY_GRACE_WINDOW_MS &&
      times.some((value) => normalizeHHMM(value) === time) &&
      (!weekdays.length || weekdays.includes(new Date(item.scheduledAt).getDay()))
    );
  }

  function showToastWindow(payload: QueuedToast): void {
    const ev = deps.getStore().getEventById(payload.eventId);
    if (!ev) return;

    preview = null;
    feedback = null;
    activeToast = { ...payload, displayId: ++sequence };
    windows.presentToast();
  }

  function revealToast(): void {
    if (!windows.isToastReady() || (!activeToast && !preview) || overlayState.active || pause.system) return;
    if ((pause.userPaused || pause.dnd) && !activeToast?.manual) return;
    if (activeToast?.slotKey && !validQueuedToast(activeToast, Date.now())) {
      forgetRound(activeToast.eventId);
      closeToastWindow();
      return;
    }
    if (activeToast) activeToast.shown = true;
    if (windows.revealToastWindow()) {
      deps.broadcastState();
    }
  }

  function flushToastQueue(): void {
    if (!pause.paused && !overlayState.active && !activeToast) {
      const now = Date.now();
      while (pendingToastQueue.length) {
        const next = pendingToastQueue.shift();
        if (!next) break;
        if (validQueuedToast(next, now)) {
          showToastWindow(next);
          return;
        }
        forgetRound(next.eventId);
      }
    }
    deps.broadcastState();
  }

  function closeToastWindow(showQueued = true): void {
    activeToast = null;
    preview = null;
    feedback = null;
    windows.hideToastWindow();
    if (showQueued) {
      flushToastQueue();
    } else {
      deps.broadcastState();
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
      deps.broadcastState();
      return;
    }
    showToastWindow(payload);
  }

  function revealOverlay(): void {
    if (!overlayState.active || !windows.isControlOverlayReady()) return;
    overlayWaiting = pause.system || ((pause.userPaused || pause.dnd) && !overlayManual);
    if (overlayWaiting) return;
    if (windows.showOverlayWindows()) {
      deps.broadcastState();
    }
  }

  function syncPause(): void {
    if (!pause.system && overlayWaiting && (!pause.userPaused || overlayManual)) revealOverlay();
    if (pause.paused) {
      if (pause.system && feedback) {
        feedback = null;
        windows.hideToastWindow();
      }
      if (preview) cancelPreview(preview.eventId, true);
      if (activeToast && (pause.system || !activeToast.shown)) {
        pendingToastQueue.unshift(activeToast);
        activeToast = null;
        windows.hideToastWindow();
      }
      deps.broadcastState();
      return;
    }
    updateIdle(Date.now(), true);
    flushToastQueue();
  }

  function setUserPause(choice: PauseChoice): void {
    const settings = deps.getStore().getSettings();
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

  function toggleUserPause(requested?: boolean): void {
    const shouldPause = typeof requested === 'boolean' ? requested : !pause.userPaused;
    setUserPause(shouldPause ? 'indefinite' : null);
  }

  function onPower(key: 'locked' | 'suspended', value: boolean): void {
    if (pause[key] === value) return;
    pause[key] = value;
    if (!pause.system) {
      idle.afterWake(Date.now());
      if (deps.getStore().getSettings().dndSyncEnabled) dndWatcher.pollNow();
    }
    pause.expire(Date.now());
    syncPause();
    // Resume is not a timer tick. Only wall-clock deadlines are eligible.
    if (!pause.paused && !overlayState.active) checkDue(new Date(), false);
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
    windows.presentToast();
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
    const store = deps.getStore();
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
    const store = deps.getStore();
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
    windows.presentToast();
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
    deps.broadcastState();
    setTimeout(() => {
      if (feedback?.displayId === displayId) closeToastWindow();
    }, FEEDBACK_MS);
  }

  function triggerToast(
    eventId: string,
    slotKey?: string,
    scheduledAt?: number,
    manual = false
  ): void {
    const store = deps.getStore();
    const ev = store.getEventById(eventId);
    if (
      !ev ||
      isEventQueuedOrActive(eventId) ||
      pause.system ||
      ((pause.userPaused || pause.dnd) && !manual)
    ) {
      return;
    }
    if (!manual && store.isEventStoppedToday(ev)) return;
    enqueueOrShowToast({ ...getRound(ev), triggeredAt: Date.now(), slotKey, scheduledAt, manual });
  }

  function startEventOverlay(eventId: string, manual = true): void {
    const ev = deps.getStore().getEventById(eventId);
    if (!ev) return;

    if (overlayState.active || pause.system || (!manual && (pause.userPaused || pause.dnd))) return;
    overlayManual = manual;
    overlayWaiting = true;
    if (ev.id === BUILTIN_BREAK_ID) idle.clear();
    const round = getRound(ev);

    // If a different toast is currently displayed, put it back at the front of the queue so it isn't lost
    if (activeToast && activeToast.eventId !== eventId) {
      const displaced = activeToast;
      if (!pendingToastQueue.some((t) => t.eventId === displaced.eventId)) {
        pendingToastQueue.unshift(displaced);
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

    windows.prepareOverlay(strictMode);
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
      if (deps.getStore().isEventStoppedToday(ev)) {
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
    const store = deps.getStore();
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
        const saved =
          status === 'completed'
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

    windows.hideAllOverlayWindows();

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
    const store = deps.getStore();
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

  function checkInEvent(eventId: string, allowGoalToast = false): void {
    const ev = deps.getStore().getEventById(eventId);
    if (!ev || (overlayState.strictMode && overlayState.eventId === eventId)) return;
    if (overlayState.eventId === eventId) {
      endEventOverlay('completed', undefined, allowGoalToast);
    } else {
      const result = recordCompletion(ev);
      if (!result) return;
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
        deps.broadcastState();
      }
    }
  }

  // Synchronous transitions invalidate the display before another IPC can be handled.
  function actOnReminder(sender: Electron.WebContents, id: number, action: ReminderAction): boolean {
    if (!Number.isSafeInteger(id) || pause.system) return false;
    const store = deps.getStore();
    if (windows.isControlOverlayWebContents(sender)) {
      if (
        overlayWaiting ||
        !overlayState.active ||
        overlayState.displayId !== id ||
        overlayState.strictMode ||
        !overlayState.eventId
      ) {
        return false;
      }
      const ev = store.getEventById(overlayState.eventId);
      if (!ev) return false;
      if (action === 'snooze' && canSnooze(ev.id)) {
        endEventOverlay('skipped', ev.presentation.snoozeMinutes);
      } else if (action === 'dismiss') {
        endEventOverlay('skipped');
      } else if (action === 'complete' && !overlayState.totalSec) {
        return endEventOverlay('completed');
      } else {
        return false;
      }
      return true;
    }
    if (!windows.isToastWebContents(sender) || overlayState.active) return false;
    if (preview?.displayId === id && !pause.paused) {
      const ev = store.getEventById(preview.eventId);
      if (!ev?.enabled) return false;
      if (action === 'start') {
        startEventOverlay(ev.id);
      } else if (action === 'snooze' && canSnooze(ev.id, true)) {
        const round = getRound(ev);
        postponed.add(ev.id);
        const minutes = ev.presentation.snoozeMinutes;
        preview = null;
        resetEventAfterResolution(ev, minutes);
        showFeedback(round, 'snooze', pickLine(round.characterId, 'snooze', minutes));
      } else {
        return false;
      }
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
      const result = recordCompletion(
        ev,
        ev.completion.mode === 'timed' ? ev.completion.durationMin * 60 : undefined
      );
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
    } else {
      return false;
    }
    return true;
  }

  function checkDue(now: Date, tick: boolean, resetBreak = false): void {
    const store = deps.getStore();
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
      deps.broadcastState(true);
    }
  }

  function startTimerLoop(): void {
    if (tickInterval) clearInterval(tickInterval);
    lastOutsideWorkHours = isOutsideWorkHours();
    tickInterval = setInterval(() => {
      const store = deps.getStore();
      const now = new Date();
      const nowMs = now.getTime();

      const expired = pause.expire(nowMs);
      if (expired) syncPause();
      const outsideNow = isOutsideWorkHours(now);
      const workChanged = outsideNow !== lastOutsideWorkHours;
      if (workChanged) {
        lastOutsideWorkHours = outsideNow;
        if (outsideNow && preview) cancelPreview(preview.eventId, true);
        deps.broadcastState();
      }
      const todayKey = formatDateKey(now);
      if (deps.getTrayDay() !== todayKey) {
        const expiredIds = store.pruneStaleDailyGoalOverrides(todayKey);
        for (const id of expiredIds) {
          const ev = store.getEventById(id);
          if (ev?.enabled && ev.schedule.type === 'interval') {
            initEventTimer(ev);
          }
        }
        deps.broadcastState();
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
          deps.broadcastState(true);
        }
        return;
      }
      if (!pause.paused) checkDue(now, !expired, resetBreak);
    }, 1000);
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
      windows.hideAllOverlayWindows();
    }

    if (activeToast?.eventId === eventId) closeToastWindow();
    else flushToastQueue();
  }

  function buildEventRuntimeMap(now: Date): Record<string, EventRuntimeStatus> {
    const store = deps.getStore();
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
          nextTriggerAt:
            pause.paused || workPaused || (ev.id === BUILTIN_BREAK_ID && idle.frozen)
              ? null
              : nowMs + rem * 1000,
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

  function getSnapshot(now: Date = new Date()): ReminderRuntimeSnapshot {
    const settings = deps.getStore().getSettings();
    const outside = isOutsideWorkHours(now);
    const nextWork = outside
      ? resolveNextWorkStart(now, settings.workHoursEnabled, settings.workHours)?.getTime() ?? null
      : null;
    return {
      paused: pause.paused,
      pauseLabel: pause.label(),
      userPaused: pause.userPaused,
      pauseUntil: pause.until,
      dndActive: pause.dnd,
      outsideWorkHours: outside,
      nextWorkStartAt: nextWork,
      eventRuntime: buildEventRuntimeMap(now),
      activeToast: activeToast && { ...activeToast, canSnooze: canSnooze(activeToast.eventId) },
      preview: preview && { ...preview, canSnooze: canSnooze(preview.eventId, true) },
      feedback,
      celebration,
      pendingToastCount: pendingToastQueue.length,
      overlay: {
        ...overlayState,
        canSnooze: !!overlayState.eventId && !overlayState.strictMode && canSnooze(overlayState.eventId),
      },
      celebrateUntil,
      celebrateEventId,
    };
  }

  function getPetCountdownSignature(now: Date = new Date()): PetCountdownSignature {
    const store = deps.getStore();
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

  function handleSettingsChanged(prev: AppSettings, next: AppSettings): void {
    if (
      prev.idleBreakEnabled !== next.idleBreakEnabled ||
      prev.idleBreakMinutes !== next.idleBreakMinutes
    ) {
      idle.clear();
      updateIdle(Date.now(), true);
    }
    if (prev.dndSyncEnabled !== next.dndSyncEnabled) {
      dndWatcher.setEnabled(next.dndSyncEnabled);
    }
    if (
      prev.workHoursEnabled !== next.workHoursEnabled ||
      JSON.stringify(prev.workHours) !== JSON.stringify(next.workHours)
    ) {
      lastOutsideWorkHours = isOutsideWorkHours();
      if (lastOutsideWorkHours && preview) cancelPreview(preview.eventId, true);
    }
  }

  function forgetCharacterRounds(characterId: string): void {
    for (const [eventId, round] of Array.from(rounds.entries())) {
      if (round.characterId === characterId) forgetRound(eventId);
    }
  }

  function createEvent(draft: ReminderEventDraft): void {
    const created = deps.getStore().createEvent(draft);
    initEventTimer(created);
    deps.broadcastState();
  }

  function updateEvent(id: string, patch: Partial<ReminderEventDraft>): void {
    const store = deps.getStore();
    const prev = store.getEventById(id);
    const updated = store.updateEvent(id, patch);
    if (!updated) return;

    if (!updated.enabled) {
      cleanupDisabledOrDeletedEvent(updated.id);
      return;
    }

    cancelPreview(id, true);
    if (prev?.visual.characterId !== updated.visual.characterId && !isEventQueuedOrActive(id)) {
      const round = rounds.get(id);
      if (round) {
        round.characterId =
          updated.visual.characterId === 'auto'
            ? pickRandomCharacterId()
            : updated.visual.characterId;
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

    deps.broadcastState();
  }

  function deleteEvent(id: string): void {
    if (deps.getStore().deleteEvent(id)) {
      cleanupDisabledOrDeletedEvent(id);
    }
  }

  function toggleEvent(id: string, enabled?: boolean): void {
    const store = deps.getStore();
    const prev = store.getEventById(id);
    if (!prev) return;
    const targetEnabled = enabled !== undefined ? enabled : !prev.enabled;
    const updated = store.updateEvent(id, { enabled: targetEnabled });
    if (!updated) return;

    if (!updated.enabled) {
      cleanupDisabledOrDeletedEvent(updated.id);
      return;
    }
    initEventTimer(updated);
    deps.broadcastState();
  }

  function reorderEvents(orderedIds: string[]): void {
    deps.getStore().reorderEvents(orderedIds);
    deps.broadcastState();
  }

  function resetBuiltInEvent(id: string): void {
    const reset = deps.getStore().resetBuiltInEvent(id);
    if (reset) {
      removeEventFromQueue(id);
      initEventTimer(reset);
      deps.broadcastState();
    }
  }

  function undoLastEventLogToday(eventId: string): void {
    const store = deps.getStore();
    const prevEv = store.getEventById(eventId);
    const wasStopped = prevEv ? store.isEventStoppedToday(prevEv) : false;
    store.undoLastEventLogToday(eventId);
    const ev = store.getEventById(eventId);
    if (ev && wasStopped && !store.isEventStoppedToday(ev) && ev.enabled) {
      if (activeToast?.eventId === ev.id && activeToast.goalReached) {
        closeToastWindow(true);
      }
      initEventTimer(ev);
    }
    deps.broadcastState();
  }

  function increaseDailyGoalToday(eventId: string, delta: number): void {
    const store = deps.getStore();
    const res = store.increaseDailyGoalToday(eventId, delta);
    if (res.ok) {
      const ev = store.getEventById(eventId);
      if (ev?.enabled) {
        initEventTimer(ev);
      }
      if (activeToast?.eventId === eventId && activeToast.goalReached) {
        closeToastWindow(true);
      }
      deps.broadcastState();
    }
  }

  function stopEventToday(eventId: string): void {
    const ok = deps.getStore().stopEventToday(eventId);
    if (ok) {
      pauseEventForToday(eventId);
      if (activeToast?.eventId === eventId) {
        closeToastWindow(true);
      } else {
        deps.broadcastState();
      }
    }
  }

  function resetEventTimer(eventId: string): void {
    const ev = deps.getStore().getEventById(eventId);
    if (ev) {
      removeEventFromQueue(eventId);
      initEventTimer(ev);
      deps.broadcastState();
    }
  }

  function deleteEventLog(logId: string): void {
    const store = deps.getStore();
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
    deps.broadcastState();
  }

  function clearAllLogs(): void {
    const store = deps.getStore();
    store.clearAllLogs();
    for (const ev of store.getEvents()) {
      if (ev.enabled && ev.schedule.type === 'interval' && !intervalRemainingMap.has(ev.id)) {
        initEventTimer(ev);
      }
    }
    deps.broadcastState();
  }

  function init(): void {
    dndWatcher.setEnabled(deps.getStore().getSettings().dndSyncEnabled);
    syncAllEventTimers();
  }

  function emergencyExitOverlay(): void {
    if (overlayState.active) {
      overlayState.strictMode = false;
      endEventOverlay('skipped');
    }
  }

  function dispose(): void {
    dndWatcher.dispose();
    if (tickInterval) {
      clearInterval(tickInterval);
      tickInterval = null;
    }
  }

  return {
    init,
    startTimerLoop,
    onPower,
    dispose,
    revealToast,
    revealOverlay,
    abandonOverlay: () => {
      endEventOverlay('skipped');
    },
    emergencyExitOverlay,
    getSnapshot,
    getPauseSummary: () => ({
      paused: pause.paused,
      userPaused: pause.userPaused,
      label: pause.label(),
    }),
    isOutsideWorkHours,
    isOverlayActive: () => overlayState.active,
    isOverlayStrictMode: () => overlayState.strictMode,
    getPetCountdownSignature,
    setUserPause,
    toggleUserPause,
    handleSettingsChanged,
    forgetCharacterRounds,
    createEvent,
    updateEvent,
    deleteEvent,
    toggleEvent,
    reorderEvents,
    resetBuiltInEvent,
    checkInEvent,
    undoLastEventLogToday,
    increaseDailyGoalToday,
    stopEventToday,
    resetEventTimer,
    startEventOverlay,
    triggerToast,
    actOnReminder,
    deleteEventLog,
    clearAllLogs,
  };
}
