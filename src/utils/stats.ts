import { BreakLog, CharacterId, CharacterProfile, RuntimeState, WaterLog } from '../../shared/types';
import { getCharacterById } from '../../shared/characters';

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

export function formatTimeHM(timestamp: number): string {
  const d = new Date(timestamp);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function getTodayWaterLogs(waterLogs: WaterLog[]): WaterLog[] {
  const today = formatDateKey();
  return waterLogs.filter((l) => l.dateKey === today);
}

export function getTodayBreakLogs(breakLogs: BreakLog[]): BreakLog[] {
  const today = formatDateKey();
  return breakLogs.filter((l) => l.dateKey === today);
}

export function computeWaterStreak(waterLogs: WaterLog[], dailyGoal: number): number {
  const countsByDate = new Map<string, number>();
  for (const log of waterLogs) {
    countsByDate.set(log.dateKey, (countsByDate.get(log.dateKey) ?? 0) + 1);
  }

  let streak = 0;
  const cursor = new Date();
  const todayKey = formatDateKey(cursor);
  const todayMet = (countsByDate.get(todayKey) ?? 0) >= dailyGoal;

  // If today isn't completed yet, start counting from yesterday so active streaks don't look broken mid-day
  if (!todayMet) {
    cursor.setDate(cursor.getDate() - 1);
  }

  while (true) {
    const key = formatDateKey(cursor);
    if ((countsByDate.get(key) ?? 0) >= dailyGoal) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    } else {
      break;
    }
  }

  return streak;
}

export interface DailyChartPoint {
  dateKey: string;
  label: string;
  waterCups: number;
  goal: number;
  breaksCompleted: number;
  breaksSkipped: number;
  breakRate: number;
}

export function buildDailySeries(
  waterLogs: WaterLog[],
  breakLogs: BreakLog[],
  dailyGoal: number,
  days: number
): DailyChartPoint[] {
  const waterMap = new Map<string, number>();
  for (const w of waterLogs) {
    waterMap.set(w.dateKey, (waterMap.get(w.dateKey) ?? 0) + 1);
  }

  const breakMap = new Map<string, { completed: number; skipped: number }>();
  for (const b of breakLogs) {
    const cur = breakMap.get(b.dateKey) ?? { completed: 0, skipped: 0 };
    if (b.status === 'completed') cur.completed += 1;
    else cur.skipped += 1;
    breakMap.set(b.dateKey, cur);
  }

  const points: DailyChartPoint[] = [];
  const now = new Date();

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatDateKey(d);
    const label = `${d.getMonth() + 1}/${d.getDate()}`;
    const waterCups = waterMap.get(key) ?? 0;
    const br = breakMap.get(key) ?? { completed: 0, skipped: 0 };
    const totalBreaks = br.completed + br.skipped;
    const breakRate = totalBreaks > 0 ? Math.round((br.completed / totalBreaks) * 100) : 0;

    points.push({
      dateKey: key,
      label,
      waterCups,
      goal: dailyGoal,
      breaksCompleted: br.completed,
      breaksSkipped: br.skipped,
      breakRate,
    });
  }

  return points;
}

export interface ActiveHeroContext {
  character: CharacterProfile;
  backdropWord: string;
  quote: string;
  statusLabel: string;
  isCelebrating: boolean;
}

export function resolveActiveHero(state: RuntimeState, nowMs: number): ActiveHeroContext {
  const todayCups = getTodayWaterLogs(state.waterLogs).length;
  const goal = state.settings.dailyWaterGoalCups;
  const goalReached = todayCups >= goal;
  const isCelebrating = state.celebrateUntil > nowMs;
  const waterUrgent = state.settings.waterEnabled && state.waterRemainingSec <= 180;

  let autoId: CharacterId = 'bubble-chief';
  let statusLabel = '专注信号中';
  let backdropWord = `${todayCups}/${goal} CUPS`;

  if (state.paused) {
    autoId = 'bubble-chief';
    statusLabel = '提醒已暂停';
    backdropWord = 'PAUSED';
  } else if (isCelebrating) {
    autoId = 'pink-signal';
    statusLabel = '打卡欢呼中';
    backdropWord = 'WATER +1!';
  } else if (goalReached) {
    autoId = 'mint-scout';
    statusLabel = '今日饮水已达标';
    backdropWord = 'GOAL DONE!';
  } else if (waterUrgent) {
    autoId = 'sky-runner';
    statusLabel = '即将到点喝水';
    backdropWord = 'DRINK UP';
  } else {
    autoId = 'bubble-chief';
    statusLabel = '专注护航中';
    backdropWord = `${todayCups}/${goal} CUPS`;
  }

  const chosenId =
    state.settings.characterMode === 'locked' ? state.settings.lockedCharacterId : autoId;
  const character = getCharacterById(chosenId);

  let quote = character.focusQuote;
  if (state.paused) {
    quote = '提醒已暂停，忙完记得叫我恢复信号哦~';
  } else if (isCelebrating) {
    quote = character.celebrateQuote;
  } else if (goalReached) {
    quote = character.celebrateQuote;
  } else if (waterUrgent) {
    quote = character.waterQuote;
  }

  return {
    character,
    backdropWord,
    quote,
    statusLabel,
    isCelebrating,
  };
}
