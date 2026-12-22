import { getCharacterById } from '../../shared/characters';
import {
  getEffectiveDailyGoal,
  isEventStoppedToday,
  resolveEventCharacter,
} from '../../shared/events';
import {
  BUILTIN_WATER_ID,
  CharacterPose,
  CharacterProfile,
  EventLog,
  ReminderEvent,
  RuntimeState,
} from '../../shared/types';

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMMSS(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatCountdown(totalSec: number | null | undefined): string {
  if (totalSec === null || totalSec === undefined) return '--:--';
  const safe = Math.max(0, Math.floor(totalSec));
  if (safe >= 3600) {
    const hrs = Math.floor(safe / 3600);
    const mins = Math.floor((safe % 3600) / 60);
    const secs = safe % 60;
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return formatMMSS(safe);
}

export function formatTimeHM(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function getTodayLogs(eventLogs: EventLog[]): EventLog[] {
  const today = formatDateKey();
  return eventLogs.filter((l) => l.dateKey === today);
}

export function getTodayLogsForEvent(eventLogs: EventLog[], eventId: string): EventLog[] {
  const today = formatDateKey();
  return eventLogs.filter((l) => l.eventId === eventId && l.dateKey === today);
}

export function getTodayCompletedCount(eventLogs: EventLog[], eventId: string): number {
  return getTodayLogsForEvent(eventLogs, eventId).filter((l) => l.status === 'completed').length;
}

export function computeEventStreak(eventLogs: EventLog[], event: ReminderEvent): number {
  const threshold = Math.max(1, event.completion.dailyGoal || 1);
  const countsByDate = new Map<string, number>();
  for (const log of eventLogs) {
    if (log.eventId !== event.id || log.status !== 'completed') continue;
    countsByDate.set(log.dateKey, (countsByDate.get(log.dateKey) ?? 0) + 1);
  }

  let streak = 0;
  const cursor = new Date();
  const todayKey = formatDateKey(cursor);
  const todayMet = (countsByDate.get(todayKey) ?? 0) >= threshold;

  if (!todayMet) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = formatDateKey(cursor);
    if ((countsByDate.get(key) ?? 0) >= threshold) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  return streak;
}

export interface DailyEventChartPoint {
  dateKey: string;
  label: string;
  completed: number;
  skipped: number;
  goal: number;
  completionRate: number;
}

export function buildEventDailySeries(
  eventLogs: EventLog[],
  event: ReminderEvent,
  days: number
): DailyEventChartPoint[] {
  const map = new Map<string, { completed: number; skipped: number }>();
  for (const log of eventLogs) {
    if (log.eventId !== event.id) continue;
    const cur = map.get(log.dateKey) ?? { completed: 0, skipped: 0 };
    if (log.status === 'completed') cur.completed += 1;
    else cur.skipped += 1;
    map.set(log.dateKey, cur);
  }

  const points: DailyEventChartPoint[] = [];
  const now = new Date();
  const goal = event.completion.dailyGoal;

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatDateKey(d);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    const entry = map.get(key) ?? { completed: 0, skipped: 0 };
    const total = entry.completed + entry.skipped;
    const completionRate = total > 0 ? Math.round((entry.completed / total) * 100) : 0;

    points.push({
      dateKey: key,
      label,
      completed: entry.completed,
      skipped: entry.skipped,
      goal,
      completionRate,
    });
  }
  return points;
}

export interface DailyOverviewChartPoint {
  dateKey: string;
  label: string;
  completed: number;
  skipped: number;
}

export function buildOverviewDailySeries(
  eventLogs: EventLog[],
  days: number
): DailyOverviewChartPoint[] {
  const map = new Map<string, { completed: number; skipped: number }>();
  for (const log of eventLogs) {
    const cur = map.get(log.dateKey) ?? { completed: 0, skipped: 0 };
    if (log.status === 'completed') cur.completed += 1;
    else cur.skipped += 1;
    map.set(log.dateKey, cur);
  }

  const points: DailyOverviewChartPoint[] = [];
  const now = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatDateKey(d);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    const entry = map.get(key) ?? { completed: 0, skipped: 0 };
    points.push({
      dateKey: key,
      label,
      completed: entry.completed,
      skipped: entry.skipped,
    });
  }
  return points;
}

export function resolveFocusedEvent(state: RuntimeState): ReminderEvent | undefined {
  const byId = state.events.find((e) => e.id === state.settings.focusedEventId);
  if (byId) return byId;
  return state.events.find((e) => e.enabled) ?? state.events[0];
}

export interface ActiveHeroContext {
  character: CharacterProfile;
  focusedEvent: ReminderEvent | undefined;
  urgentEvent: ReminderEvent | undefined;
  urgentEventIds: string[];
  backdropWord: string;
  quote: string;
  statusLabel: string;
  isCelebrating: boolean;
  pose: CharacterPose;
  effectiveDailyGoal: number;
  goalStoppedToday: boolean;
}

export function resolveActiveHero(state: RuntimeState, nowMs: number): ActiveHeroContext {
  const focusedEvent = resolveFocusedEvent(state);
  const todayCount = focusedEvent ? getTodayCompletedCount(state.eventLogs, focusedEvent.id) : 0;
  const goal = focusedEvent ? getEffectiveDailyGoal(focusedEvent, state.dailyGoalOverrides) : 0;
  const goalStoppedToday = focusedEvent
    ? isEventStoppedToday(focusedEvent, state.dailyGoalOverrides)
    : false;
  const goalReached = goal > 0 && todayCount >= goal;
  const isCelebrating = state.celebrateUntil > nowMs;
  const celebratedEvent = state.celebrateEventId
    ? state.events.find((e) => e.id === state.celebrateEventId)
    : focusedEvent;

  // Find enabled events genuinely close to firing (within 30s), excluding paused/idle/work-hours-frozen states
  const urgentEventIds: string[] = [];
  let urgentEvent: ReminderEvent | undefined;
  let minUrgentSec = Infinity;
  if (!state.paused) {
    for (const ev of state.events) {
      if (!ev.enabled) continue;
      const rt = state.eventRuntime[ev.id];
      if (!rt || rt.idle || rt.workPaused || rt.remainingSec === null) continue;
      if (rt.remainingSec <= 30) {
        urgentEventIds.push(ev.id);
        if (rt.remainingSec < minUrgentSec) {
          minUrgentSec = rt.remainingSec;
          urgentEvent = ev;
        }
      }
    }
  }
  const focusedIsUrgent = Boolean(focusedEvent && urgentEventIds.includes(focusedEvent.id));

  const custom = state.customCharacters ?? [];
  let character: CharacterProfile = resolveEventCharacter(focusedEvent, undefined, custom);
  let statusLabel = '专注护航中';
  let backdropWord = 'TOONHUB';
  let pose: CharacterPose = 'idle';

  if (focusedEvent) {
    if (goal > 0) {
      backdropWord = `${todayCount}/${goal} ${focusedEvent.completion.unit}`;
    } else if (focusedEvent.completion.mode === 'timed') {
      const rt = state.eventRuntime[focusedEvent.id];
      backdropWord = focusedEvent.enabled ? formatCountdown(rt?.remainingSec) : 'STANDBY';
    } else {
      backdropWord = `${todayCount} ${focusedEvent.completion.unit}`;
    }
  }

  if (state.paused) {
    // Keep the currently selected event's character instead of forcing bubble-chief
    character = resolveEventCharacter(focusedEvent, undefined, custom);
    statusLabel = state.pauseLabel;
    backdropWord = 'PAUSED';
    pose = 'resting';
  } else if (isCelebrating) {
    character = state.celebration
      ? getCharacterById(state.celebration.characterId, custom)
      : resolveEventCharacter(celebratedEvent, undefined, custom);
    statusLabel = `${celebratedEvent?.name ?? '习惯'} 打卡成功`;
    backdropWord = 'DONE +1!';
    const celebratedToday = celebratedEvent
      ? getTodayCompletedCount(state.eventLogs, celebratedEvent.id)
      : 0;
    const celebratedGoal = celebratedEvent
      ? getEffectiveDailyGoal(celebratedEvent, state.dailyGoalOverrides)
      : 0;
    const celebratedGoalMet =
      state.celebration?.kind === 'goal' ||
      (celebratedGoal > 0 && celebratedToday >= celebratedGoal);
    pose =
      celebratedEvent?.id === BUILTIN_WATER_ID && !celebratedGoalMet
        ? 'drinking'
        : 'celebrate';
  } else if (goalReached) {
    character = resolveEventCharacter(focusedEvent, undefined, custom);
    statusLabel = goalStoppedToday
      ? `${focusedEvent?.name ?? '今日目标'} 已达标 · 今日已停`
      : `${focusedEvent?.name ?? '今日目标'} 已达标`;
    backdropWord = 'GOAL DONE!';
    pose = 'celebrate';
  } else if (state.outsideWorkHours) {
    character = resolveEventCharacter(focusedEvent, undefined, custom);
    statusLabel = state.nextWorkStartAt
      ? `非工作时段 · ${formatTimeHM(state.nextWorkStartAt)} 恢复间隔提醒`
      : '非工作时段 · 间隔提醒已冻结';
    pose = 'resting';
  } else if (focusedIsUrgent && focusedEvent) {
    character = resolveEventCharacter(focusedEvent, undefined, custom);
    statusLabel = `即将到点 · ${focusedEvent.name}`;
    backdropWord = 'SIGNAL ON';
    pose = 'idle';
  } else if (focusedEvent) {
    character = resolveEventCharacter(focusedEvent, undefined, custom);
    statusLabel = `${focusedEvent.name} · 专注护航中`;
    pose = 'idle';
  }

  let quote = character.focusQuote;
  if (state.paused) {
    quote = state.dndActive && !state.userPaused
      ? '系统勿扰已开启，结束后自动恢复提醒~'
      : state.pauseUntil
      ? '到时间会自动恢复，也可以提前恢复。'
      : '提醒已暂停，忙完记得叫我恢复信号哦~';
  } else if (isCelebrating) {
    quote = state.celebration?.quote ?? character.celebrateQuote;
  } else if (goalReached) {
    quote = goalStoppedToday
      ? `太棒了！今日「${focusedEvent?.name}」已达标并自动停止提醒，明日恢复。`
      : `太棒了！今日「${focusedEvent?.name}」目标已 100% 达成！`;
  } else if (state.outsideWorkHours) {
    quote = state.nextWorkStartAt
      ? `午休/非工作时段，间隔提醒已冻结（将于 ${formatTimeHM(state.nextWorkStartAt)} 恢复）。固定时间提醒照常运行。`
      : '当前为非工作时段，间隔提醒已冻结。固定时间提醒照常运行。';
  } else if (focusedIsUrgent && focusedEvent) {
    quote = focusedEvent.visual.promptText;
  } else if (focusedEvent?.visual.subText) {
    quote = focusedEvent.visual.subText;
  }

  return {
    character,
    focusedEvent,
    urgentEvent,
    urgentEventIds,
    backdropWord,
    quote,
    statusLabel,
    isCelebrating,
    pose,
    effectiveDailyGoal: goal,
    goalStoppedToday,
  };
}
