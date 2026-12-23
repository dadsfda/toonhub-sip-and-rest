import { CHARACTERS, getAllCharacterProfiles, getCharacterById } from './characters';
import {
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  CharacterProfile,
  CustomCharacterMeta,
  DEFAULT_WORK_HOURS,
  DailyGoalState,
  EventIconId,
  PreviewSeconds,
  ReminderEvent,
  ReminderEventDraft,
  ScheduleConfig,
  WorkHoursRule,
} from './types';

export const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
export const WORK_WEEKDAYS = [1, 2, 3, 4, 5];

export const WEEKDAY_LABELS: { value: number; short: string }[] = [
  { value: 1, short: '一' },
  { value: 2, short: '二' },
  { value: 3, short: '三' },
  { value: 4, short: '四' },
  { value: 5, short: '五' },
  { value: 6, short: '六' },
  { value: 0, short: '日' },
];

export const EVENT_ICON_OPTIONS: { id: EventIconId; label: string }[] = [
  { id: 'droplets', label: '饮水' },
  { id: 'coffee', label: '休息' },
  { id: 'eye', label: '护眼' },
  { id: 'stretch', label: '拉伸' },
  { id: 'pill', label: '服药' },
  { id: 'apple', label: '水果' },
  { id: 'dumbbell', label: '运动' },
  { id: 'clipboard', label: '日程' },
  { id: 'bell', label: '提醒' },
  { id: 'heart', label: '健康' },
  { id: 'sun', label: '早安' },
  { id: 'moon', label: '晚安' },
];

export function createBuiltInWaterEvent(now = Date.now()): ReminderEvent {
  return {
    id: BUILTIN_WATER_ID,
    builtIn: true,
    name: '喝水提醒',
    enabled: true,
    pinned: true,
    order: 0,
    schedule: {
      type: 'interval',
      intervalMin: 45,
    },
    completion: {
      mode: 'check_in',
      dailyGoal: 8,
      unit: '杯',
      actionLabel: '喝了一杯 +1',
    },
    presentation: {
      style: 'toast',
      strictMode: false,
      snoozeMinutes: 5,
      snoozeLimit: null,
      previewSeconds: 30,
    },
    visual: {
      icon: 'droplets',
      characterId: 'auto',
      promptText: '就是你！现在立刻喝一口水 💧',
      subText: '保持水分在线，专注更有状态',
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function createBuiltInBreakEvent(now = Date.now()): ReminderEvent {
  return {
    id: BUILTIN_BREAK_ID,
    builtIn: true,
    name: '护眼休息',
    enabled: true,
    pinned: true,
    order: 1,
    schedule: {
      type: 'interval',
      intervalMin: 60,
    },
    completion: {
      mode: 'timed',
      durationMin: 5,
      dailyGoal: 0,
      unit: '次',
      actionLabel: '开始休息',
    },
    presentation: {
      style: 'toast',
      strictMode: false,
      snoozeMinutes: 5,
      snoozeLimit: null,
      previewSeconds: 30,
    },
    visual: {
      icon: 'coffee',
      characterId: 'auto',
      promptText: '辛苦啦！先歇一小会儿，充个电再战~',
      subText: '远眺窗外 20 秒、放松肩颈、顺手喝一口温水吧',
    },
    createdAt: now,
    updatedAt: now,
  };
}

export function createDefaultBuiltInEvents(now = Date.now()): ReminderEvent[] {
  return [createBuiltInWaterEvent(now), createBuiltInBreakEvent(now)];
}

export interface EventPresetTemplate {
  key: string;
  tag: string;
  draft: ReminderEventDraft;
}

export const EVENT_PRESET_TEMPLATES: EventPresetTemplate[] = [
  {
    key: 'stretch',
    tag: '每 90 分钟 · 时长 3 分钟',
    draft: {
      name: '起身拉伸',
      enabled: true,
      pinned: true,
      schedule: { type: 'interval', intervalMin: 90 },
      completion: {
        mode: 'timed',
        durationMin: 3,
        dailyGoal: 4,
        unit: '次',
        actionLabel: '开始拉伸',
      },
      presentation: {
        style: 'toast',
        strictMode: false,
        snoozeMinutes: 5,
        snoozeLimit: null,
        previewSeconds: 30,
      },
      visual: {
        icon: 'stretch',
        characterId: 'auto',
        promptText: '起来伸个大懒腰，活动一下颈椎和肩膀吧~',
        subText: '久坐伤腰，站起来走动两步状态更好',
      },
    },
  },
  {
    key: 'eye-20',
    tag: '每 20 分钟 · 全屏 1 分钟',
    draft: {
      name: '20-20-20 护眼',
      enabled: true,
      pinned: false,
      schedule: { type: 'interval', intervalMin: 20 },
      completion: {
        mode: 'timed',
        durationMin: 1,
        dailyGoal: 0,
        unit: '次',
        actionLabel: '远眺护眼',
      },
      presentation: {
        style: 'overlay',
        strictMode: false,
        snoozeMinutes: 5,
        snoozeLimit: null,
        previewSeconds: 30,
      },
      visual: {
        icon: 'eye',
        characterId: 'auto',
        promptText: '眼睛工作 20 分钟啦，抬头看看远处放松睫状肌！',
        subText: '远眺 6 米外景物，配合缓慢眨眼',
      },
    },
  },
  {
    key: 'vitamin',
    tag: '每天 09:30 / 21:00 · 打卡',
    draft: {
      name: '吃维生素 / 服药',
      enabled: true,
      pinned: true,
      schedule: {
        type: 'daily',
        times: ['09:30', '21:00'],
        weekdays: [...ALL_WEEKDAYS],
      },
      completion: {
        mode: 'check_in',
        dailyGoal: 2,
        unit: '次',
        actionLabel: '已服用 +1',
      },
      presentation: {
        style: 'toast',
        strictMode: false,
        snoozeMinutes: 10,
        snoozeLimit: null,
        previewSeconds: 30,
      },
      visual: {
        icon: 'pill',
        characterId: 'auto',
        promptText: '按时补充营养时间到，别忘记吃啦！',
        subText: '配一杯温水服下更舒服哦',
      },
    },
  },
  {
    key: 'daily-report',
    tag: '工作日 17:45 · 打卡',
    draft: {
      name: '下班前写日报',
      enabled: true,
      pinned: false,
      schedule: {
        type: 'daily',
        times: ['17:45'],
        weekdays: [...WORK_WEEKDAYS],
      },
      completion: {
        mode: 'check_in',
        dailyGoal: 1,
        unit: '份',
        actionLabel: '已完成日报',
      },
      presentation: {
        style: 'toast',
        strictMode: false,
        snoozeMinutes: 10,
        snoozeLimit: null,
        previewSeconds: 30,
      },
      visual: {
        icon: 'clipboard',
        characterId: 'auto',
        promptText: '快下班啦！花 5 分钟整理今天的日报和明日待办吧！',
        subText: '把成果记下来，下班更安心',
      },
    },
  },
  {
    key: 'fruit',
    tag: '工作日 15:30 · 打卡',
    draft: {
      name: '下午茶 / 吃水果',
      enabled: true,
      pinned: false,
      schedule: {
        type: 'daily',
        times: ['15:30'],
        weekdays: [...WORK_WEEKDAYS],
      },
      completion: {
        mode: 'check_in',
        dailyGoal: 1,
        unit: '份',
        actionLabel: '补充能量 +1',
      },
      presentation: {
        style: 'toast',
        strictMode: false,
        snoozeMinutes: 10,
        snoozeLimit: null,
        previewSeconds: 30,
      },
      visual: {
        icon: 'apple',
        characterId: 'auto',
        promptText: '下午三点半，来点水果或坚果满血续命！',
        subText: '适量加餐，告别下午犯困',
      },
    },
  },
];

export function formatDateKeyShared(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDailyGoalMax(event: ReminderEvent): number {
  return event.completion.mode === 'timed' ? 30 : 50;
}

export function getEffectiveDailyGoal(
  event: ReminderEvent,
  overrides?: Record<string, DailyGoalState>,
  dateKey: string = formatDateKeyShared()
): number {
  const base = event.completion.dailyGoal;
  if (base <= 0) return 0;
  const ov = overrides?.[event.id];
  if (!ov || ov.dateKey !== dateKey) return base;
  const extra = Number.isFinite(ov.extraGoal) && ov.extraGoal > 0 ? Math.round(ov.extraGoal) : 0;
  return Math.min(getDailyGoalMax(event), base + extra);
}

export function getExtraDailyGoalToday(
  event: ReminderEvent,
  overrides?: Record<string, DailyGoalState>,
  dateKey: string = formatDateKeyShared()
): number {
  if (event.completion.dailyGoal <= 0) return 0;
  return Math.max(0, getEffectiveDailyGoal(event, overrides, dateKey) - event.completion.dailyGoal);
}

export function isEventStoppedToday(
  event: ReminderEvent,
  overrides?: Record<string, DailyGoalState>,
  dateKey: string = formatDateKeyShared()
): boolean {
  if (event.completion.dailyGoal <= 0) return false;
  const ov = overrides?.[event.id];
  return Boolean(ov && ov.dateKey === dateKey && ov.stopped);
}

export function normalizeHHMM(raw: string): string | null {
  const match = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hh = Number(match[1]);
  const mm = Number(match[2]);
  if (Number.isNaN(hh) || Number.isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function normalizeSnoozeLimit(value: unknown): 1 | 2 | 3 | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

export function normalizePreviewSeconds(value: unknown): PreviewSeconds {
  return value === 0 || value === 15 || value === 30 || value === 60 ? value : 30;
}

function hhmmToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function normalizeWorkHours(raw: unknown): WorkHoursRule[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_WORK_HOURS.map((r) => ({ ...r, weekdays: [...r.weekdays] }));
  }
  const rules: WorkHoursRule[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const start = typeof rec.start === 'string' ? normalizeHHMM(rec.start) : null;
    const end = typeof rec.end === 'string' ? normalizeHHMM(rec.end) : null;
    if (!start || !end || hhmmToMinutes(start) >= hhmmToMinutes(end)) continue;
    const weekdays = Array.isArray(rec.weekdays)
      ? Array.from(
          new Set(
            rec.weekdays.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6)
          )
        ).sort()
      : [];
    if (!weekdays.length) continue;
    rules.push({ ...rec, weekdays, start, end });
  }
  return rules
    .slice(0, 12)
    .sort((a, b) => hhmmToMinutes(a.start) - hhmmToMinutes(b.start) || hhmmToMinutes(a.end) - hhmmToMinutes(b.end));
}

export function isWithinWorkHours(now: Date, rules: WorkHoursRule[]): boolean {
  if (!rules.length) return false;
  const dow = now.getDay();
  const minutes = now.getHours() * 60 + now.getMinutes();
  return rules.some((rule) => {
    if (!rule.weekdays.includes(dow)) return false;
    const start = normalizeHHMM(rule.start);
    const end = normalizeHHMM(rule.end);
    if (!start || !end) return false;
    return minutes >= hhmmToMinutes(start) && minutes < hhmmToMinutes(end);
  });
}

export function nextWorkHoursStart(now: Date, rules: WorkHoursRule[]): Date | null {
  if (!rules.length) return null;
  let best: Date | null = null;
  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0, 0);
    const dow = day.getDay();
    for (const rule of rules) {
      if (!rule.weekdays.includes(dow)) continue;
      const start = normalizeHHMM(rule.start);
      if (!start) continue;
      const [hh, mm] = start.split(':').map(Number);
      const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm, 0, 0);
      if (candidate.getTime() > now.getTime() && (!best || candidate.getTime() < best.getTime())) {
        best = candidate;
      }
    }
    if (best) return best;
  }
  return best;
}

export function sanitizeDraft(draft: ReminderEventDraft): ReminderEventDraft {
  const name = draft.name.trim().slice(0, 24) || '自定义提醒';

  let schedule: ScheduleConfig;
  if (draft.schedule.type === 'interval') {
    const intervalMin = Math.max(5, Math.min(240, Math.round(Number(draft.schedule.intervalMin) || 45)));
    schedule = { type: 'interval', intervalMin };
  } else {
    const validTimes = Array.from(
      new Set(
        (draft.schedule.times ?? [])
          .map((t) => normalizeHHMM(t))
          .filter((t): t is string => Boolean(t))
      )
    )
      .sort()
      .slice(0, 8);
    const times = validTimes.length > 0 ? validTimes : ['09:30'];
    const validDays = Array.from(
      new Set((draft.schedule.weekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))
    ).sort();
    const weekdays = validDays.length > 0 ? validDays : [...ALL_WEEKDAYS];
    schedule = { type: 'daily', times, weekdays };
  }

  const completion =
    draft.completion.mode === 'timed'
      ? {
          mode: 'timed' as const,
          durationMin: Math.max(1, Math.min(60, Math.round(Number(draft.completion.durationMin) || 5))),
          dailyGoal: Math.max(0, Math.min(30, Math.round(Number(draft.completion.dailyGoal) || 0))),
          unit: draft.completion.unit.trim().slice(0, 6) || '次',
          actionLabel: draft.completion.actionLabel.trim().slice(0, 14) || '开始倒计时',
        }
      : {
          mode: 'check_in' as const,
          dailyGoal: Math.max(0, Math.min(50, Math.round(Number(draft.completion.dailyGoal) || 0))),
          unit: draft.completion.unit.trim().slice(0, 6) || '次',
          actionLabel: draft.completion.actionLabel.trim().slice(0, 14) || '完成打卡 +1',
        };

  const style = draft.presentation.style === 'overlay' ? 'overlay' : 'toast';
  const strictMode = style === 'overlay' && completion.mode === 'timed' ? Boolean(draft.presentation.strictMode) : false;
  const snoozeMinutes = Math.max(1, Math.min(60, Math.round(Number(draft.presentation.snoozeMinutes) || 5)));

  const visual = {
    icon: draft.visual.icon || 'bell',
    characterId: draft.visual.characterId || 'auto',
    promptText: draft.visual.promptText.trim().slice(0, 80) || `该「${name}」啦！`,
    subText: draft.visual.subText?.trim().slice(0, 80) || '',
  };

  return {
    name,
    enabled: Boolean(draft.enabled),
    pinned: Boolean(draft.pinned),
    schedule,
    completion,
    presentation: {
      style,
      strictMode,
      snoozeMinutes,
      snoozeLimit: normalizeSnoozeLimit(draft.presentation.snoozeLimit),
      previewSeconds: normalizePreviewSeconds(draft.presentation.previewSeconds),
    },
    visual,
  };
}

export function formatWeekdaysSummary(weekdays: number[]): string {
  const unique = Array.from(new Set(weekdays)).sort();
  if (unique.length === 0 || unique.length === 7) return '每天';
  if (unique.length === 5 && unique.every((d, i) => d === i + 1)) return '工作日';
  if (unique.length === 2 && unique[0] === 0 && unique[1] === 6) return '周末';
  const map: Record<number, string> = {
    0: '日',
    1: '一',
    2: '二',
    3: '三',
    4: '四',
    5: '五',
    6: '六',
  };
  return '周' + unique.map((d) => map[d]).join('、');
}

export function formatScheduleSummary(schedule: ScheduleConfig): string {
  if (schedule.type === 'interval') {
    return `每 ${schedule.intervalMin} 分钟`;
  }
  const days = formatWeekdaysSummary(schedule.weekdays);
  const times = schedule.times.slice(0, 3).join(' / ');
  const more = schedule.times.length > 3 ? ` 等${schedule.times.length}个时段` : '';
  return `${days} ${times}${more}`;
}

export function computeNextDailyOccurrence(
  times: string[],
  weekdays: number[],
  now: Date = new Date(),
  triggeredSlotKeys?: Set<string>
): { triggerAt: number; slotKey: string; label: string } | null {
  if (!times.length) return null;
  const validDays = weekdays.length > 0 ? weekdays : ALL_WEEKDAYS;
  const sortedTimes = [...times].sort();
  const todayKey = formatDateKeyShared(now);

  for (let offset = 0; offset < 8; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 0, 0, 0, 0);
    if (!validDays.includes(day.getDay())) continue;
    const dateKey = formatDateKeyShared(day);

    for (const timeStr of sortedTimes) {
      const normalized = normalizeHHMM(timeStr);
      if (!normalized) continue;
      const [hh, mm] = normalized.split(':').map(Number);
      const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), hh, mm, 0, 0);
      const slotKey = `${dateKey}@${normalized}`;
      if (triggeredSlotKeys?.has(slotKey)) continue;
      if (candidate.getTime() > now.getTime()) {
        const label =
          offset === 0
            ? normalized
            : offset === 1
            ? `明天 ${normalized}`
            : `${day.getMonth() + 1}/${day.getDate()} ${normalized}`;
        return {
          triggerAt: candidate.getTime(),
          slotKey,
          label,
        };
      }
      // Also handle exact current minute not yet triggered
      if (
        dateKey === todayKey &&
        now.getTime() - candidate.getTime() >= 0 &&
        now.getTime() - candidate.getTime() < 60_000
      ) {
        return {
          triggerAt: candidate.getTime(),
          slotKey,
          label: normalized,
        };
      }
    }
  }
  return null;
}

export function resolveEventCharacter(
  event: ReminderEvent | undefined,
  rolledCharacterId?: CharacterId,
  customCharacters: CustomCharacterMeta[] = []
): CharacterProfile {
  // 1. Respect the event's custom-assigned 3D character if set
  if (event && event.visual.characterId !== 'auto') {
    return getCharacterById(event.visual.characterId, customCharacters);
  }
  // 2. For 'auto' (每次随机), use the rolled random character when a reminder triggers
  if (rolledCharacterId) {
    return getCharacterById(rolledCharacterId, customCharacters);
  }
  if (!event) {
    return CHARACTERS[0];
  }
  // 3. Deterministic preview character for static stages/cards
  if (event.id === BUILTIN_WATER_ID) return getCharacterById('sky-runner', customCharacters);
  if (event.id === BUILTIN_BREAK_ID) return getCharacterById('pink-signal', customCharacters);
  const all = getAllCharacterProfiles(customCharacters);
  const hash = event.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const idx = (event.order + hash) % all.length;
  return all[idx] ?? CHARACTERS[0];
}
