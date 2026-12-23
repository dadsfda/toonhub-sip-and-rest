import { CHARACTERS, getCharacterById, isBuiltInCharacterId } from './characters';
import { getEffectiveDailyGoal, resolveEventCharacter } from './events';
import {
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterPose,
  CharacterProfile,
  DEFAULT_PET_SETTINGS,
  PetPosition,
  PetSettings,
  PetSize,
  ReminderEvent,
  RuntimeState,
} from './types';

export interface PetRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PetSizeSpec {
  width: number;
  height: number;
  figureHeight: number;
  label: string;
}

export const PET_SIZE_SPECS: Record<PetSize, PetSizeSpec> = {
  sm: { width: 204, height: 214, figureHeight: 104, label: '小' },
  md: { width: 236, height: 250, figureHeight: 136, label: '中（默认）' },
  lg: { width: 272, height: 292, figureHeight: 172, label: '大' },
};

export const PET_EDGE_SNAP_PX = 24;
export const PET_EDGE_MARGIN_PX = 8;
export const PET_DEFAULT_RIGHT_MARGIN = 20;
export const PET_DEFAULT_BOTTOM_MARGIN = 16;

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function normalizePetSize(value: unknown): PetSize {
  return value === 'sm' || value === 'lg' ? value : 'md';
}

export function normalizePetPosition(raw: unknown): PetPosition | null {
  if (!isRecord(raw)) return null;
  const { x, y, displayId } = raw;
  if (
    typeof x === 'number' &&
    Number.isFinite(x) &&
    typeof y === 'number' &&
    Number.isFinite(y) &&
    typeof displayId === 'number' &&
    Number.isFinite(displayId)
  ) {
    return {
      ...raw,
      x: Math.round(x),
      y: Math.round(y),
      displayId: Math.round(displayId),
    };
  }
  return null;
}

export function normalizePetSettings(
  raw: unknown,
  validCustomCharacterIds?: ReadonlySet<string>
): PetSettings {
  if (!isRecord(raw)) {
    return { ...DEFAULT_PET_SETTINGS };
  }

  let characterId: PetSettings['characterId'] = 'follow-focus';
  if (typeof raw.characterId === 'string') {
    const trimmed = raw.characterId.trim();
    if (trimmed === 'follow-focus') {
      characterId = 'follow-focus';
    } else if (isBuiltInCharacterId(trimmed)) {
      characterId = trimmed;
    } else if (trimmed && trimmed !== 'auto') {
      if (!validCustomCharacterIds || validCustomCharacterIds.has(trimmed)) {
        characterId = trimmed;
      }
    }
  }

  return {
    ...raw,
    enabled: raw.enabled === true,
    characterId,
    size: normalizePetSize(raw.size),
    alwaysOnTop: raw.alwaysOnTop !== false,
    position: normalizePetPosition(raw.position),
  };
}

export function clampPetPosition(
  pos: { x: number; y: number },
  size: PetSize,
  workArea: PetRect
): { x: number; y: number } {
  const spec = PET_SIZE_SPECS[size];
  const minX = workArea.x;
  const maxX = Math.max(minX, workArea.x + workArea.width - spec.width);
  const minY = workArea.y;
  const maxY = Math.max(minY, workArea.y + workArea.height - spec.height);
  return {
    x: Math.round(Math.max(minX, Math.min(maxX, pos.x))),
    y: Math.round(Math.max(minY, Math.min(maxY, pos.y))),
  };
}

export function computeDefaultPetPosition(size: PetSize, workArea: PetRect): { x: number; y: number } {
  const spec = PET_SIZE_SPECS[size];
  return clampPetPosition(
    {
      x: workArea.x + workArea.width - spec.width - PET_DEFAULT_RIGHT_MARGIN,
      y: workArea.y + workArea.height - spec.height - PET_DEFAULT_BOTTOM_MARGIN,
    },
    size,
    workArea
  );
}

export function clampAndSnapPetPosition(
  pos: { x: number; y: number },
  size: PetSize,
  workArea: PetRect,
  snapThreshold = PET_EDGE_SNAP_PX,
  edgeMargin = PET_EDGE_MARGIN_PX
): { x: number; y: number } {
  const spec = PET_SIZE_SPECS[size];
  const clamped = clampPetPosition(pos, size, workArea);
  let { x, y } = clamped;

  const distLeft = x - workArea.x;
  const distRight = workArea.x + workArea.width - (x + spec.width);
  if (distLeft <= snapThreshold && distLeft <= distRight) {
    x = workArea.x + edgeMargin;
  } else if (distRight <= snapThreshold) {
    x = workArea.x + workArea.width - spec.width - edgeMargin;
  }

  const distTop = y - workArea.y;
  const distBottom = workArea.y + workArea.height - (y + spec.height);
  if (distTop <= snapThreshold && distTop <= distBottom) {
    y = workArea.y + edgeMargin;
  } else if (distBottom <= snapThreshold) {
    y = workArea.y + workArea.height - spec.height - edgeMargin;
  }

  return clampPetPosition({ x, y }, size, workArea);
}

export function reanchorPetForSizeChange(
  pos: { x: number; y: number },
  prevSize: PetSize,
  nextSize: PetSize,
  workArea: PetRect
): { x: number; y: number } {
  const prevSpec = PET_SIZE_SPECS[prevSize];
  const nextSpec = PET_SIZE_SPECS[nextSize];
  const centerX = pos.x + prevSpec.width / 2;
  const bottomY = pos.y + prevSpec.height;
  return clampPetPosition(
    {
      x: Math.round(centerX - nextSpec.width / 2),
      y: Math.round(bottomY - nextSpec.height),
    },
    nextSize,
    workArea
  );
}

export function rectsIntersect(a: PetRect, b: PetRect): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

export function avoidToastOverlap(
  toastPos: { x: number; y: number },
  toastSize: { width: number; height: number },
  petRect: PetRect | null,
  workArea: PetRect,
  gap = 12
): { x: number; y: number } {
  if (!petRect) return toastPos;
  const toastRect: PetRect = {
    x: toastPos.x,
    y: toastPos.y,
    width: toastSize.width,
    height: toastSize.height,
  };
  if (!rectsIntersect(toastRect, petRect)) return toastPos;

  const minX = workArea.x + 8;
  const maxX = workArea.x + workArea.width - toastSize.width - 8;
  const minY = workArea.y + 8;
  const maxY = workArea.y + workArea.height - toastSize.height - 8;

  // 1. Prefer placing toast above the pet
  const aboveY = petRect.y - toastSize.height - gap;
  if (aboveY >= minY) {
    return { x: toastPos.x, y: Math.round(aboveY) };
  }

  // 2. Otherwise try to the left of the pet
  const leftX = petRect.x - toastSize.width - gap;
  if (leftX >= minX) {
    return { x: Math.round(leftX), y: toastPos.y };
  }

  // 3. Otherwise try below the pet
  const belowY = petRect.y + petRect.height + gap;
  if (belowY <= maxY) {
    return { x: toastPos.x, y: Math.round(belowY) };
  }

  // 4. Otherwise try to the right of the pet
  const rightX = petRect.x + petRect.width + gap;
  if (rightX <= maxX) {
    return { x: Math.round(rightX), y: toastPos.y };
  }

  return toastPos;
}

export function resolvePetCharacter(state: RuntimeState): CharacterProfile {
  const custom = state.customCharacters ?? [];
  const choice = state.settings.pet?.characterId ?? 'follow-focus';
  if (choice !== 'follow-focus') {
    if (isBuiltInCharacterId(choice) || custom.some((c) => c.id === choice)) {
      return getCharacterById(choice, custom);
    }
  }
  const focused =
    state.events.find((e) => e.id === state.settings.focusedEventId) ??
    state.events.find((e) => e.enabled) ??
    state.events[0];
  return focused
    ? resolveEventCharacter(focused, undefined, custom)
    : CHARACTERS[0];
}

export interface PetQuickActions {
  checkInEvent: ReminderEvent | null;
  timedEvent: ReminderEvent | null;
}

export function resolvePetQuickActions(state: RuntimeState): PetQuickActions {
  const enabledSorted = state.events
    .filter((e) => e.enabled)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);

  const water = enabledSorted.find(
    (e) => e.id === BUILTIN_WATER_ID && e.completion.mode === 'check_in'
  );
  const checkInEvent =
    water ?? enabledSorted.find((e) => e.completion.mode === 'check_in') ?? null;

  const rest = enabledSorted.find(
    (e) => e.id === BUILTIN_BREAK_ID && e.completion.mode === 'timed'
  );
  const timedEvent =
    rest ?? enabledSorted.find((e) => e.completion.mode === 'timed') ?? null;

  return { checkInEvent, timedEvent };
}

export function findMostUrgentEvent(state: RuntimeState, thresholdSec = 30): ReminderEvent | null {
  if (state.paused) return null;
  let best: ReminderEvent | null = null;
  let minSec = Infinity;
  for (const ev of state.events) {
    if (!ev.enabled) continue;
    const rt = state.eventRuntime[ev.id];
    if (!rt || rt.idle || rt.workPaused || rt.goalStoppedToday || rt.remainingSec === null) continue;
    if (rt.remainingSec <= thresholdSec && rt.remainingSec < minSec) {
      minSec = rt.remainingSec;
      best = ev;
    }
  }
  return best;
}

export type PetVisualMood =
  | 'celebrating'
  | 'toast_react'
  | 'resting'
  | 'interactive'
  | 'urgent'
  | 'idle';

export interface PetLocalUiState {
  hovered: boolean;
  dragging: boolean;
  clickBubbleText: string | null;
  clickInteractUntil: number;
}

export interface PetVisualState {
  mood: PetVisualMood;
  pose: CharacterPose;
  bubbleText: string | null;
  showSparkles: boolean;
  showUrgentDot: boolean;
  urgentEvent: ReminderEvent | null;
}

export function resolvePetVisualState(
  state: RuntimeState,
  localUi: PetLocalUiState,
  nowMs: number,
  todayDateKey?: string
): PetVisualState {
  const urgentEvent = findMostUrgentEvent(state, 30);
  const clickActive = localUi.clickInteractUntil > nowMs;
  const activeClickBubble = clickActive ? localUi.clickBubbleText : null;

  // 1. Celebrating (highest priority)
  if (state.celebrateUntil > nowMs) {
    const celebratedEvent = state.celebrateEventId
      ? state.events.find((e) => e.id === state.celebrateEventId)
      : undefined;
    const goalMet = state.celebration?.kind === 'goal';
    const pose: CharacterPose =
      celebratedEvent?.id === BUILTIN_WATER_ID && !goalMet ? 'drinking' : 'celebrate';
    return {
      mood: 'celebrating',
      pose,
      bubbleText: localUi.dragging ? null : (state.celebration?.quote ?? '打卡成功！'),
      showSparkles: goalMet,
      showUrgentDot: false,
      urgentEvent,
    };
  }

  // 2. Reacting to active toast / preview / feedback
  const { feedback, preview, activeToast } = state;
  if (feedback || preview || activeToast) {
    let pose: CharacterPose = 'waving';
    let showSparkles = false;
    if (feedback) {
      if (feedback.kind === 'goal') {
        pose = 'celebrate';
        showSparkles = true;
      } else if (feedback.kind === 'completed') {
        pose = feedback.eventId === BUILTIN_WATER_ID ? 'drinking' : 'celebrate';
      } else {
        pose = 'waving';
      }
    } else if (activeToast?.goalReached) {
      pose = 'celebrate';
      showSparkles = true;
    }
    return {
      mood: 'toast_react',
      pose,
      bubbleText: null,
      showSparkles,
      showUrgentDot: false,
      urgentEvent,
    };
  }

  // 3. Paused or outside work hours
  if (state.paused || state.outsideWorkHours) {
    return {
      mood: 'resting',
      pose: 'resting',
      bubbleText: localUi.dragging ? null : activeClickBubble,
      showSparkles: false,
      showUrgentDot: false,
      urgentEvent: null,
    };
  }

  // 4. Interactive (hovered or recent click)
  if (localUi.hovered || clickActive) {
    return {
      mood: 'interactive',
      pose: 'waving',
      bubbleText: localUi.dragging ? null : activeClickBubble,
      showSparkles: false,
      showUrgentDot: Boolean(urgentEvent),
      urgentEvent,
    };
  }

  // 5. Urgent hint (<= 30s to next reminder)
  if (urgentEvent) {
    return {
      mood: 'urgent',
      pose: 'waving',
      bubbleText: localUi.dragging ? null : `快到「${urgentEvent.name}」啦~`,
      showSparkles: false,
      showUrgentDot: true,
      urgentEvent,
    };
  }

  // 6. Idle
  const focused = state.events.find((e) => e.id === state.settings.focusedEventId);
  let goalMetIdle = false;
  if (focused && todayDateKey) {
    const goal = getEffectiveDailyGoal(focused, state.dailyGoalOverrides, todayDateKey);
    if (goal > 0) {
      const cnt = state.eventLogs.filter(
        (l) => l.eventId === focused.id && l.dateKey === todayDateKey && l.status === 'completed'
      ).length;
      goalMetIdle = cnt >= goal;
    }
  }
  return {
    mood: 'idle',
    pose: 'idle',
    bubbleText: null,
    showSparkles: goalMetIdle,
    showUrgentDot: false,
    urgentEvent: null,
  };
}

export function pickPetClickLine(
  state: RuntimeState,
  character: CharacterProfile,
  lastLine: string | null,
  todayDateKey: string
): string {
  if (state.paused) {
    return state.dndActive && !state.userPaused
      ? '系统勿扰中，我先安静陪着你~'
      : '提醒已暂停，想恢复时点托盘叫我哦~';
  }
  if (state.outsideWorkHours) {
    return '现在是非工作时段，好好放松一下吧~';
  }

  const urgent = findMostUrgentEvent(state, 30);
  if (urgent) {
    return `马上就到「${urgent.name}」时间啦！`;
  }

  const pool: string[] = [
    character.focusQuote,
    character.waterQuote,
    character.breakQuote,
    character.celebrateQuote,
  ].filter(Boolean);

  const quick = resolvePetQuickActions(state);
  if (quick.checkInEvent) {
    const goal = getEffectiveDailyGoal(quick.checkInEvent, state.dailyGoalOverrides, todayDateKey);
    const cnt = state.eventLogs.filter(
      (l) => l.eventId === quick.checkInEvent!.id && l.dateKey === todayDateKey && l.status === 'completed'
    ).length;
    if (goal > 0 && cnt >= goal) {
      pool.unshift(`今日「${quick.checkInEvent.name}」已达标（${cnt}/${goal}），超棒！`);
    } else if (goal > 0) {
      pool.push(`今日${quick.checkInEvent.name}进度 ${cnt}/${goal} ${quick.checkInEvent.completion.unit}，继续加油~`);
    }
  }

  const candidates = pool.length > 1 ? pool.filter((l) => l !== lastLine) : pool;
  return candidates[Math.floor(Math.random() * candidates.length)] ?? character.focusQuote;
}
