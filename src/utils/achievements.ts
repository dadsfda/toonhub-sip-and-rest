import { BUILTIN_BREAK_ID, BUILTIN_WATER_ID, EventLog, ReminderEvent } from '../../shared/types';
import { computeEventStreak, formatDateKey } from './stats';

export interface AchievementBadge {
  id: string;
  title: string;
  description: string;
  progress: number;
  target: number;
  unlocked: boolean;
}

// Purely derived from eventLogs so undo/delete stays 100% consistent with zero duplicate rewards.
export function computeAchievements(
  eventLogs: EventLog[],
  events: ReminderEvent[]
): AchievementBadge[] {
  const completedLogs = eventLogs.filter((l) => l.status === 'completed');
  const totalCompleted = completedLogs.length;
  const waterCount = completedLogs.filter((l) => l.eventId === BUILTIN_WATER_ID).length;
  const restCount = completedLogs.filter((l) => l.eventId === BUILTIN_BREAK_ID).length;

  const activeDates = new Set(completedLogs.map((l) => l.dateKey));
  const bestStreak = events.reduce(
    (max, ev) => Math.max(max, computeEventStreak(eventLogs, ev)),
    0
  );

  let anyDayStreak = 0;
  const cursor = new Date();
  if (!activeDates.has(formatDateKey(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (activeDates.has(formatDateKey(cursor))) {
    anyDayStreak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }

  return [
    {
      id: 'first-step',
      title: '迈出第一步',
      description: '完成首次健康打卡',
      progress: Math.min(1, totalCompleted),
      target: 1,
      unlocked: totalCompleted >= 1,
    },
    {
      id: 'water-10',
      title: '补水小能手',
      description: '累计完成 10 次喝水打卡',
      progress: Math.min(10, waterCount),
      target: 10,
      unlocked: waterCount >= 10,
    },
    {
      id: 'water-100',
      title: '水润百杯',
      description: '累计完成 100 次喝水打卡',
      progress: Math.min(100, waterCount),
      target: 100,
      unlocked: waterCount >= 100,
    },
    {
      id: 'rest-10',
      title: '护眼守卫',
      description: '累计完成 10 次护眼休息',
      progress: Math.min(10, restCount),
      target: 10,
      unlocked: restCount >= 10,
    },
    {
      id: 'streak-7',
      title: '坚持一周',
      description: '连续 7 天保持打卡或达成单事件目标',
      progress: Math.min(7, Math.max(bestStreak, anyDayStreak)),
      target: 7,
      unlocked: Math.max(bestStreak, anyDayStreak) >= 7,
    },
  ];
}
