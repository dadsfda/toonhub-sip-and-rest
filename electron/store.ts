import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { CHARACTER_POSES, deriveThemeColors, isBuiltInCharacterId } from '../shared/characters';
import { normalizePetSettings } from '../shared/pet';
import {
  AppSettings,
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  CharacterPose,
  CustomCharacterMeta,
  DEFAULT_PET_SETTINGS,
  DEFAULT_SETTINGS,
  DEFAULT_WORK_HOURS,
  DailyGoalState,
  EventLog,
  ReminderEvent,
  ReminderEventDraft,
} from '../shared/types';
import {
  createBuiltInBreakEvent,
  createBuiltInWaterEvent,
  createDefaultBuiltInEvents,
  getDailyGoalMax,
  getEffectiveDailyGoal as computeEffectiveDailyGoal,
  isEventStoppedToday as computeEventStoppedToday,
  normalizePreviewSeconds,
  normalizeSnoozeLimit,
  normalizeWorkHours,
  sanitizeDraft,
} from '../shared/events';

interface LegacySettingsV1 {
  waterEnabled?: boolean;
  waterIntervalMin?: number;
  dailyWaterGoalCups?: number;
  breakEnabled?: boolean;
  breakIntervalMin?: number;
  breakDurationMin?: number;
  useFullscreenOverlay?: boolean;
  strictMode?: boolean;
  launchAtStartup?: boolean;
  minimizeToTray?: boolean;
  characterMode?: 'auto' | 'locked';
  lockedCharacterId?: CharacterId;
}

interface LegacyWaterLogV1 {
  id: string;
  timestamp: number;
  dateKey: string;
}

interface LegacyBreakLogV1 {
  id: string;
  timestamp: number;
  dateKey: string;
  durationSec: number;
  status: 'completed' | 'skipped';
}

interface LegacyPersistedDataV1 {
  settings?: LegacySettingsV1;
  waterLogs?: LegacyWaterLogV1[];
  breakLogs?: LegacyBreakLogV1[];
}

// v1.1.0 shipped schema 2. This release cycle shares schema 3.
export const CURRENT_SCHEMA_VERSION = 3;
const MAX_BACKUP_FILES = 5;

export interface PersistedData {
  schemaVersion: typeof CURRENT_SCHEMA_VERSION;
  settings: AppSettings;
  events: ReminderEvent[];
  eventLogs: EventLog[];
  triggeredSlots: Record<string, string>;
  dailyGoalOverrides: Record<string, DailyGoalState>;
  customCharacters: CustomCharacterMeta[];
}

function normalizeDailyGoalOverrides(raw: unknown, today: string = formatDateKey()): Record<string, DailyGoalState> {
  if (!isRecord(raw)) return {};
  const out: Record<string, DailyGoalState> = {};
  for (const [eventId, value] of Object.entries(raw)) {
    if (!eventId || !isRecord(value)) continue;
    if (typeof value.dateKey !== 'string' || value.dateKey !== today) continue;
    const extraGoal =
      typeof value.extraGoal === 'number' && Number.isFinite(value.extraGoal) && value.extraGoal > 0
        ? Math.min(50, Math.round(value.extraGoal))
        : 0;
    const stopped = value.stopped === true;
    if (extraGoal > 0 || stopped) {
      out[eventId] = { ...value, dateKey: value.dateKey, extraGoal, stopped };
    }
  }
  return out;
}

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function normalizeSettings(
  settings: Partial<AppSettings>,
  validCustomCharacterIds?: ReadonlySet<string>
): AppSettings {
  const minutes = settings.idleBreakMinutes;
  const placement =
    settings.toastPlacement === 'cursor' || settings.toastPlacement === 'display'
      ? settings.toastPlacement
      : 'primary';
  const displayId = settings.toastDisplayId;
  return {
    // Preserve extension fields, with normalized values taking precedence.
    ...settings,
    launchAtStartup: settings.launchAtStartup === true,
    minimizeToTray: settings.minimizeToTray !== false,
    focusedEventId: typeof settings.focusedEventId === 'string'
      ? settings.focusedEventId : DEFAULT_SETTINGS.focusedEventId,
    idleBreakEnabled: settings.idleBreakEnabled === true,
    idleBreakMinutes: typeof minutes === 'number' && Number.isFinite(minutes)
      ? Math.max(1, Math.min(60, Math.round(minutes))) : DEFAULT_SETTINGS.idleBreakMinutes,
    toastPlacement: placement,
    toastDisplayId: typeof displayId === 'number' && Number.isFinite(displayId) ? displayId : null,
    overlayScope: settings.overlayScope === 'all' ? 'all' : 'primary',
    dndSyncEnabled: settings.dndSyncEnabled === true,
    workHoursEnabled: settings.workHoursEnabled === true,
    workHours: settings.workHours === undefined
      ? DEFAULT_WORK_HOURS.map((r) => ({ ...r, weekdays: [...r.weekdays] }))
      : normalizeWorkHours(settings.workHours),
    pet: normalizePetSettings(settings.pet, validCustomCharacterIds),
  };
}

function normalizeCustomCharacters(raw: unknown): CustomCharacterMeta[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: CustomCharacterMeta[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const zhName = typeof item.zhName === 'string' ? item.zhName.trim().slice(0, 16) : '';
    if (!id || !zhName || seen.has(id) || isBuiltInCharacterId(id) || id === 'auto') continue;
    if (!/^[a-zA-Z0-9_-]{2,48}$/.test(id)) continue;
    const rawPoses = isRecord(item.poses) ? item.poses : {};
    const poses: Partial<Record<CharacterPose, string>> = {};
    for (const pose of CHARACTER_POSES) {
      const f = rawPoses[pose];
      if (typeof f === 'string' && /^[a-zA-Z0-9_.-]+\.(png|webp|jpg|jpeg)$/i.test(f) && !f.includes('..')) {
        poses[pose] = f;
      }
    }
    if (!poses.idle && Object.keys(poses).length === 0) continue;
    const colors = deriveThemeColors(typeof item.bg === 'string' ? item.bg : '#6EB5FF');
    seen.add(id);
    out.push({
      ...item,
      id,
      name: typeof item.name === 'string' && item.name.trim() ? item.name.trim().slice(0, 24) : zhName,
      zhName,
      bg: typeof item.bg === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.bg) ? item.bg.toUpperCase() : colors.bg,
      bgDeep: typeof item.bgDeep === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.bgDeep) ? item.bgDeep.toUpperCase() : colors.bgDeep,
      panel: typeof item.panel === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.panel) ? item.panel.toUpperCase() : colors.panel,
      accent: typeof item.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.accent) ? item.accent.toUpperCase() : colors.accent,
      includeInAuto: item.includeInAuto !== false,
      poses,
      createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) ? item.createdAt : Date.now(),
    });
  }
  return out;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export class LocalStore {
  private filePath: string;
  private data: PersistedData;

  constructor() {
    this.filePath = path.join(app.getPath('userData'), 'sip-and-rest-data.json');
    this.data = this.load();
  }

  private migrateFromV1(parsed: LegacyPersistedDataV1): PersistedData {
    const legacySettings = parsed.settings ?? {};
    const now = Date.now();

    const waterEvent = createBuiltInWaterEvent(now);
    waterEvent.enabled = legacySettings.waterEnabled ?? true;
    waterEvent.schedule = {
      type: 'interval',
      intervalMin: Math.max(5, Math.min(240, Number(legacySettings.waterIntervalMin) || 45)),
    };
    if (waterEvent.completion.mode === 'check_in') {
      waterEvent.completion.dailyGoal = Math.max(
        1,
        Math.min(30, Number(legacySettings.dailyWaterGoalCups) || 8)
      );
    }

    const breakEvent = createBuiltInBreakEvent(now);
    breakEvent.enabled = legacySettings.breakEnabled ?? true;
    breakEvent.schedule = {
      type: 'interval',
      intervalMin: Math.max(5, Math.min(240, Number(legacySettings.breakIntervalMin) || 60)),
    };
    if (breakEvent.completion.mode === 'timed') {
      breakEvent.completion.durationMin = Math.max(
        1,
        Math.min(60, Number(legacySettings.breakDurationMin) || 5)
      );
    }
    const useOverlay = Boolean(legacySettings.useFullscreenOverlay);
    breakEvent.presentation = {
      style: useOverlay ? 'overlay' : 'toast',
      strictMode: useOverlay && Boolean(legacySettings.strictMode),
      snoozeMinutes: 5,
      snoozeLimit: null,
      previewSeconds: 30,
    };

    const migratedLogs: EventLog[] = [];
    if (Array.isArray(parsed.waterLogs)) {
      for (const w of parsed.waterLogs) {
        if (!w || typeof w.timestamp !== 'number') continue;
        migratedLogs.push({
          id: w.id || crypto.randomUUID(),
          eventId: BUILTIN_WATER_ID,
          eventNameSnapshot: waterEvent.name,
          timestamp: w.timestamp,
          dateKey: w.dateKey || formatDateKey(new Date(w.timestamp)),
          mode: 'check_in',
          status: 'completed',
        });
      }
    }
    if (Array.isArray(parsed.breakLogs)) {
      for (const b of parsed.breakLogs) {
        if (!b || typeof b.timestamp !== 'number') continue;
        migratedLogs.push({
          id: b.id || crypto.randomUUID(),
          eventId: BUILTIN_BREAK_ID,
          eventNameSnapshot: breakEvent.name,
          timestamp: b.timestamp,
          dateKey: b.dateKey || formatDateKey(new Date(b.timestamp)),
          mode: 'timed',
          status: b.status === 'skipped' ? 'skipped' : 'completed',
          durationSec: typeof b.durationSec === 'number' ? b.durationSec : undefined,
        });
      }
    }
    migratedLogs.sort((a, b) => a.timestamp - b.timestamp);

    const settings: AppSettings = {
      ...DEFAULT_SETTINGS,
      launchAtStartup: Boolean(legacySettings.launchAtStartup),
      minimizeToTray: legacySettings.minimizeToTray ?? true,
      focusedEventId: BUILTIN_WATER_ID,
      pet: { ...DEFAULT_PET_SETTINGS },
    };

    return {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      settings,
      events: [waterEvent, breakEvent],
      eventLogs: migratedLogs,
      triggeredSlots: {},
      dailyGoalOverrides: {},
      customCharacters: [],
    };
  }

  private ensureBuiltInEvents(events: ReminderEvent[]): ReminderEvent[] {
    const list = [...events];
    const hasWater = list.some((e) => e.id === BUILTIN_WATER_ID);
    const hasBreak = list.some((e) => e.id === BUILTIN_BREAK_ID);
    if (!hasWater) {
      list.unshift(createBuiltInWaterEvent());
    }
    if (!hasBreak) {
      list.splice(hasWater ? 1 : 1, 0, createBuiltInBreakEvent());
    }
    return list
      .sort((a, b) => a.order - b.order)
      .map((ev, idx) => ({ ...ev, order: idx }));
  }

  private readCurrent(parsed: Record<string, unknown>): PersistedData {
    if (!isRecord(parsed.settings) || !Array.isArray(parsed.events) ||
        !Array.isArray(parsed.eventLogs) || !isRecord(parsed.triggeredSlots) ||
        !parsed.eventLogs.every(log => log && typeof log.eventId === 'string' && Number.isFinite(log.timestamp)) ||
        !Object.values(parsed.triggeredSlots).every(value => typeof value === 'string')) {
      throw new Error('设置、事件或打卡记录格式错误');
    }
    const customCharacters = normalizeCustomCharacters(parsed.customCharacters);
    const customIds = new Set(customCharacters.map((c) => c.id));
    const ids = new Set<string>();
    const events = this.ensureBuiltInEvents(parsed.events.map((ev: ReminderEvent) => {
      if (!ev || !ev.id || typeof ev.id !== 'string' || ids.has(ev.id) ||
          typeof ev.name !== 'string' || !ev.visual || !ev.presentation || !ev.completion ||
          typeof ev.visual.characterId !== 'string' ||
          !['toast', 'overlay'].includes(ev.presentation.style) ||
          !Number.isFinite(ev.presentation.snoozeMinutes) || ev.presentation.snoozeMinutes <= 0 ||
          !['check_in', 'timed'].includes(ev.completion.mode) ||
          (ev.completion.mode === 'timed' && !(ev.completion.durationMin > 0)) ||
          !ev.schedule || (ev.schedule.type === 'interval'
            ? !Number.isFinite(ev.schedule.intervalMin) || ev.schedule.intervalMin <= 0
            : ev.schedule.type !== 'daily' || !Array.isArray(ev.schedule.times) ||
              !ev.schedule.times.every(time => typeof time === 'string') || !Array.isArray(ev.schedule.weekdays))) {
        throw new Error('事件数据损坏或重复');
      }
      const charId = ev.visual.characterId;
      const validChar =
        charId === 'auto' || isBuiltInCharacterId(charId) || customIds.has(charId);
      if (!validChar && parsed.schemaVersion === 2) {
        throw new Error('事件角色数据损坏');
      }
      ids.add(ev.id);
      return {
        ...ev,
        visual: { ...ev.visual, characterId: validChar ? charId : 'auto' },
        presentation: {
          ...ev.presentation,
          snoozeLimit: normalizeSnoozeLimit(ev.presentation.snoozeLimit),
          previewSeconds: normalizePreviewSeconds(ev.presentation.previewSeconds),
        },
      };
    }));
    const settings = normalizeSettings(parsed.settings, customIds);
    if (!events.some(e => e.id === settings.focusedEventId)) settings.focusedEventId = events[0].id;
    const validIds = new Set(events.map(e => e.id));
    const normalizedOverrides = normalizeDailyGoalOverrides(parsed.dailyGoalOverrides);
    for (const id of Object.keys(normalizedOverrides)) {
      if (!validIds.has(id)) delete normalizedOverrides[id];
    }
    return {
      ...parsed,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      settings,
      events,
      eventLogs: parsed.eventLogs,
      triggeredSlots: parsed.triggeredSlots as Record<string, string>,
      dailyGoalOverrides: normalizedOverrides,
      customCharacters,
    };
  }

  private pruneOldBackups(): void {
    try {
      const dir = path.dirname(this.filePath);
      const base = path.basename(this.filePath) + '.v';
      const files = fs
        .readdirSync(dir)
        .filter((name) => name.startsWith(base) && name.endsWith('.bak'))
        .map((name) => {
          const full = path.join(dir, name);
          const mtime = fs.statSync(full).mtimeMs;
          return { full, mtime };
        })
        .sort((a, b) => b.mtime - a.mtime);
      for (const stale of files.slice(MAX_BACKUP_FILES)) {
        try {
          fs.unlinkSync(stale.full);
        } catch {
          // ignore cleanup failure
        }
      }
    } catch {
      // ignore cleanup failure
    }
  }

  private load(): PersistedData {
    if (!fs.existsSync(this.filePath)) {
      return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        settings: {
          ...DEFAULT_SETTINGS,
          workHours: DEFAULT_WORK_HOURS.map((r) => ({ ...r, weekdays: [...r.weekdays] })),
          pet: { ...DEFAULT_PET_SETTINGS },
        },
        events: createDefaultBuiltInEvents(),
        eventLogs: [],
        triggeredSlots: {},
        dailyGoalOverrides: {},
        customCharacters: [],
      };
    }

    const raw = fs.readFileSync(this.filePath, 'utf-8');
    const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
    if (!isRecord(parsed)) throw new Error('数据文件格式错误');
    const version = parsed.schemaVersion;
    let data: PersistedData;
    if (
      typeof version === 'number' &&
      Number.isInteger(version) &&
      version >= 2 &&
      version <= CURRENT_SCHEMA_VERSION
    ) {
      data = this.readCurrent(parsed);
      if (version === CURRENT_SCHEMA_VERSION) return data;
    } else if ((version === 1 || version === undefined) && !('events' in parsed) &&
        !('eventLogs' in parsed) && (Array.isArray(parsed.waterLogs) || Array.isArray(parsed.breakLogs)
          || (isRecord(parsed.settings) && ['waterIntervalMin', 'waterEnabled', 'breakEnabled', 'breakIntervalMin']
            .some(key => key in (parsed.settings as object))))) {
      for (const records of [parsed.waterLogs, parsed.breakLogs]) {
        if (records !== undefined && (!Array.isArray(records) ||
            !records.every(log => isRecord(log) && Number.isFinite(log.timestamp)))) {
          throw new Error('旧版打卡数据损坏');
        }
      }
      data = this.migrateFromV1(parsed);
    } else {
      throw new Error('无法识别的数据版本，请使用兼容版本打开');
    }

    // Never replace the user's only copy or silently fall back to an empty profile.
    const suffix = Date.now() + '-' + crypto.randomUUID();
    const backup = this.filePath + '.v' + (version ?? 1) + '-' + suffix + '.bak';
    fs.writeFileSync(backup, raw, { encoding: 'utf8', flag: 'wx' });
    if (fs.readFileSync(backup, 'utf8') !== raw) throw new Error('原始数据备份校验失败');
    const temporary = this.filePath + '.' + suffix + '.tmp';
    const serialized = JSON.stringify(data, null, 2);
    try {
      fs.writeFileSync(temporary, serialized, { encoding: 'utf8', flag: 'wx' });
      const copy = fs.readFileSync(temporary, 'utf8');
      if (copy !== serialized) throw new Error('新版本数据校验失败');
      this.readCurrent(JSON.parse(copy));
      fs.renameSync(temporary, this.filePath);
    } finally {
      if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
    this.pruneOldBackups();
    return data;
  }

  private save(): boolean {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
      return true;
    } catch (err) {
      console.error('[LocalStore] Failed to save data:', err);
      return false;
    }
  }

  getData(): PersistedData {
    return this.data;
  }

  getCustomCharacters(): CustomCharacterMeta[] {
    return this.data.customCharacters;
  }

  getCustomCharacterById(id: string): CustomCharacterMeta | undefined {
    return this.data.customCharacters.find((c) => c.id === id);
  }

  getEventsReferencingCharacter(characterId: string): { id: string; name: string }[] {
    return this.data.events
      .filter((e) => e.visual.characterId === characterId)
      .map((e) => ({ id: e.id, name: e.name }));
  }

  addCustomCharacter(meta: CustomCharacterMeta): CustomCharacterMeta {
    this.data.customCharacters.push(meta);
    this.save();
    return meta;
  }

  updateCustomCharacter(
    id: string,
    patch: Partial<Pick<CustomCharacterMeta, 'name' | 'zhName' | 'bg' | 'bgDeep' | 'panel' | 'accent' | 'includeInAuto' | 'poses'>>
  ): CustomCharacterMeta | undefined {
    const idx = this.data.customCharacters.findIndex((c) => c.id === id);
    if (idx === -1) return undefined;
    const prev = this.data.customCharacters[idx];
    const updated: CustomCharacterMeta = {
      ...prev,
      ...patch,
      poses: patch.poses ? { ...prev.poses, ...patch.poses } : prev.poses,
    };
    this.data.customCharacters[idx] = updated;
    this.save();
    return updated;
  }

  deleteCustomCharacter(id: string, fallbackToAuto = true): { removed: boolean; referencedEvents: { id: string; name: string }[] } {
    const referenced = this.getEventsReferencingCharacter(id);
    const exists = this.data.customCharacters.some((c) => c.id === id);
    if (!exists) return { removed: false, referencedEvents: referenced };
    if (referenced.length > 0 && !fallbackToAuto) {
      return { removed: false, referencedEvents: referenced };
    }
    this.data.customCharacters = this.data.customCharacters.filter((c) => c.id !== id);
    if (referenced.length > 0 && fallbackToAuto) {
      const now = Date.now();
      this.data.events = this.data.events.map((ev) =>
        ev.visual.characterId === id
          ? { ...ev, visual: { ...ev.visual, characterId: 'auto' }, updatedAt: now }
          : ev
      );
    }
    if (this.data.settings.pet.characterId === id) {
      this.data.settings = {
        ...this.data.settings,
        pet: { ...this.data.settings.pet, characterId: 'follow-focus' },
      };
    }
    this.save();
    return { removed: true, referencedEvents: referenced };
  }

  getSettings(): AppSettings {
    return this.data.settings;
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    const customIds = new Set(this.data.customCharacters.map((c) => c.id));
    const merged: Partial<AppSettings> = {
      ...this.data.settings,
      ...partial,
      ...(partial.pet ? { pet: { ...this.data.settings.pet, ...partial.pet } } : {}),
    };
    this.data.settings = normalizeSettings(merged, customIds);
    this.save();
    return this.data.settings;
  }

  getEvents(): ReminderEvent[] {
    return this.data.events;
  }

  getEventById(id: string): ReminderEvent | undefined {
    return this.data.events.find((e) => e.id === id);
  }

  createEvent(draft: ReminderEventDraft): ReminderEvent {
    const clean = sanitizeDraft(draft);
    const now = Date.now();
    const created: ReminderEvent = {
      id: crypto.randomUUID(),
      builtIn: false,
      order: this.data.events.length,
      createdAt: now,
      updatedAt: now,
      ...clean,
    };
    this.data.events.push(created);
    this.save();
    return created;
  }

  updateEvent(id: string, patch: Partial<ReminderEventDraft>): ReminderEvent | undefined {
    const idx = this.data.events.findIndex((e) => e.id === id);
    if (idx === -1) return undefined;
    const prev = this.data.events[idx];
    const mergedDraft: ReminderEventDraft = {
      name: patch.name ?? prev.name,
      enabled: patch.enabled ?? prev.enabled,
      pinned: patch.pinned ?? prev.pinned,
      schedule: patch.schedule ?? prev.schedule,
      completion: patch.completion ?? prev.completion,
      presentation: { ...prev.presentation, ...patch.presentation },
      visual: patch.visual ?? prev.visual,
    };
    const clean = sanitizeDraft(mergedDraft);
    const updated: ReminderEvent = {
      ...prev,
      ...clean,
      // Keep existing extensions only within the same schedule/completion variant.
      schedule: prev.schedule.type === clean.schedule.type
        ? { ...prev.schedule, ...clean.schedule } : clean.schedule,
      completion: prev.completion.mode === clean.completion.mode
        ? { ...prev.completion, ...clean.completion } : clean.completion,
      presentation: { ...prev.presentation, ...clean.presentation },
      visual: { ...prev.visual, ...clean.visual },
      updatedAt: Date.now(),
    };
    this.data.events[idx] = updated;
    if (
      prev.completion.dailyGoal !== updated.completion.dailyGoal ||
      prev.completion.mode !== updated.completion.mode
    ) {
      delete this.data.dailyGoalOverrides[id];
    }
    this.save();
    return updated;
  }

  deleteEvent(id: string): boolean {
    const target = this.getEventById(id);
    if (!target || target.builtIn) return false;
    this.data.events = this.data.events
      .filter((e) => e.id !== id)
      .map((e, idx) => ({ ...e, order: idx }));
    delete this.data.triggeredSlots[id];
    delete this.data.dailyGoalOverrides[id];
    if (this.data.settings.focusedEventId === id) {
      this.data.settings.focusedEventId = this.data.events[0]?.id ?? BUILTIN_WATER_ID;
    }
    this.save();
    return true;
  }

  reorderEvents(orderedIds: string[]): ReminderEvent[] {
    const map = new Map(this.data.events.map((e) => [e.id, e]));
    const next: ReminderEvent[] = [];
    for (const id of orderedIds) {
      const ev = map.get(id);
      if (ev) {
        next.push(ev);
        map.delete(id);
      }
    }
    for (const rest of map.values()) {
      next.push(rest);
    }
    this.data.events = next.map((ev, idx) => ({ ...ev, order: idx }));
    this.save();
    return this.data.events;
  }

  resetBuiltInEvent(id: string): ReminderEvent | undefined {
    const idx = this.data.events.findIndex((e) => e.id === id);
    if (idx === -1) return undefined;
    const prev = this.data.events[idx];
    if (!prev.builtIn) return undefined;
    const fresh =
      id === BUILTIN_WATER_ID
        ? createBuiltInWaterEvent(prev.createdAt)
        : id === BUILTIN_BREAK_ID
        ? createBuiltInBreakEvent(prev.createdAt)
        : undefined;
    if (!fresh) return undefined;
    fresh.order = prev.order;
    fresh.updatedAt = Date.now();
    this.data.events[idx] = fresh;
    delete this.data.dailyGoalOverrides[id];
    this.save();
    return fresh;
  }

  addEventLog(
    eventId: string,
    status: 'completed' | 'skipped',
    durationSec?: number
  ): EventLog | undefined {
    const ev = this.getEventById(eventId);
    if (!ev) return undefined;
    const now = new Date();
    const log: EventLog = {
      id: crypto.randomUUID(),
      eventId: ev.id,
      eventNameSnapshot: ev.name,
      timestamp: now.getTime(),
      dateKey: formatDateKey(now),
      mode: ev.completion.mode,
      status: ev.completion.mode === 'check_in' ? 'completed' : status,
      durationSec: ev.completion.mode === 'timed' ? durationSec : undefined,
    };
    this.data.eventLogs.push(log);
    if (!this.save()) {
      this.data.eventLogs.pop();
      return undefined;
    }
    return log;
  }

  undoLastEventLogToday(eventId: string): boolean {
    const today = formatDateKey();
    for (let i = this.data.eventLogs.length - 1; i >= 0; i--) {
      const log = this.data.eventLogs[i];
      if (log.eventId === eventId && log.dateKey === today) {
        this.data.eventLogs.splice(i, 1);
        this.reconcileDailyGoalOverrideAfterRemoval(eventId, today);
        this.save();
        return true;
      }
    }
    return false;
  }

  deleteEventLog(logId: string): string | undefined {
    const target = this.data.eventLogs.find((l) => l.id === logId);
    this.data.eventLogs = this.data.eventLogs.filter((l) => l.id !== logId);
    if (target) {
      const today = formatDateKey();
      if (target.dateKey === today) {
        this.reconcileDailyGoalOverrideAfterRemoval(target.eventId, today);
      }
    }
    this.save();
    return target?.eventId;
  }

  clearAllLogs(): void {
    this.data.eventLogs = [];
    this.data.dailyGoalOverrides = {};
    this.save();
  }

  private reconcileDailyGoalOverrideAfterRemoval(eventId: string, today: string): void {
    const ev = this.getEventById(eventId);
    const ov = this.data.dailyGoalOverrides[eventId];
    if (!ev || !ov || ov.dateKey !== today) return;
    const effective = this.getEffectiveDailyGoal(ev, today);
    const count = this.getTodayEventCount(eventId, true, today);
    if (ov.stopped && (effective <= 0 || count < effective)) {
      if (ov.extraGoal > 0) {
        this.data.dailyGoalOverrides[eventId] = { ...ov, stopped: false };
      } else {
        delete this.data.dailyGoalOverrides[eventId];
      }
    }
  }

  getDailyGoalOverrides(today: string = formatDateKey()): Record<string, DailyGoalState> {
    const out: Record<string, DailyGoalState> = {};
    for (const [id, ov] of Object.entries(this.data.dailyGoalOverrides)) {
      if (ov && ov.dateKey === today && (ov.extraGoal > 0 || ov.stopped)) {
        out[id] = { ...ov };
      }
    }
    return out;
  }

  pruneStaleDailyGoalOverrides(today: string = formatDateKey()): string[] {
    const expiredIds: string[] = [];
    let pruned = false;
    for (const [id, ov] of Object.entries(this.data.dailyGoalOverrides)) {
      if (!ov || ov.dateKey !== today) {
        if (ov?.stopped) expiredIds.push(id);
        delete this.data.dailyGoalOverrides[id];
        pruned = true;
      }
    }
    if (pruned) this.save();
    return expiredIds;
  }

  getEffectiveDailyGoal(ev: ReminderEvent, today: string = formatDateKey()): number {
    return computeEffectiveDailyGoal(ev, this.data.dailyGoalOverrides, today);
  }

  isEventStoppedToday(ev: ReminderEvent, today: string = formatDateKey()): boolean {
    return computeEventStoppedToday(ev, this.data.dailyGoalOverrides, today);
  }

  stopEventToday(eventId: string, today: string = formatDateKey()): boolean {
    const ev = this.getEventById(eventId);
    if (!ev || ev.completion.dailyGoal <= 0) return false;
    const prev = this.data.dailyGoalOverrides[eventId];
    const extraGoal = prev && prev.dateKey === today ? prev.extraGoal : 0;
    const next: DailyGoalState = {
      ...(prev?.dateKey === today ? prev : {}),
      dateKey: today, extraGoal, stopped: true,
    };
    this.data.dailyGoalOverrides[eventId] = next;
    if (!this.save()) {
      if (prev) this.data.dailyGoalOverrides[eventId] = prev;
      else delete this.data.dailyGoalOverrides[eventId];
      return false;
    }
    return true;
  }

  increaseDailyGoalToday(
    eventId: string,
    delta: number,
    today: string = formatDateKey()
  ): { ok: boolean; effectiveGoal: number; extraGoal: number } {
    const ev = this.getEventById(eventId);
    if (!ev || ev.completion.dailyGoal <= 0) {
      return { ok: false, effectiveGoal: 0, extraGoal: 0 };
    }
    const cleanDelta = Number.isFinite(delta) ? Math.max(1, Math.min(50, Math.round(delta))) : 0;
    if (cleanDelta <= 0) {
      const cur = this.getEffectiveDailyGoal(ev, today);
      return { ok: false, effectiveGoal: cur, extraGoal: cur - ev.completion.dailyGoal };
    }
    const max = getDailyGoalMax(ev);
    const prev = this.data.dailyGoalOverrides[eventId];
    const prevExtra = prev && prev.dateKey === today ? prev.extraGoal : 0;
    if (ev.completion.dailyGoal + prevExtra >= max) {
      return { ok: false, effectiveGoal: max, extraGoal: max - ev.completion.dailyGoal };
    }
    const nextExtra = Math.min(max - ev.completion.dailyGoal, prevExtra + cleanDelta);
    this.data.dailyGoalOverrides[eventId] = {
      ...(prev?.dateKey === today ? prev : {}),
      dateKey: today,
      extraGoal: nextExtra,
      stopped: false,
    };
    if (!this.save()) {
      if (prev) this.data.dailyGoalOverrides[eventId] = prev;
      else delete this.data.dailyGoalOverrides[eventId];
      const cur = this.getEffectiveDailyGoal(ev, today);
      return { ok: false, effectiveGoal: cur, extraGoal: cur - ev.completion.dailyGoal };
    }
    return { ok: true, effectiveGoal: ev.completion.dailyGoal + nextExtra, extraGoal: nextExtra };
  }

  getTodayEventCount(eventId: string, onlyCompleted = true, today: string = formatDateKey()): number {
    return this.data.eventLogs.filter(
      (l) =>
        l.eventId === eventId &&
        l.dateKey === today &&
        (!onlyCompleted || l.status === 'completed')
    ).length;
  }

  hasSlotTriggered(eventId: string, slotKey: string): boolean {
    return Boolean(this.data.triggeredSlots[`${eventId}::${slotKey}`]);
  }

  getTriggeredSlotsForEvent(eventId: string): Set<string> {
    const prefix = `${eventId}::`;
    const result = new Set<string>();
    for (const key of Object.keys(this.data.triggeredSlots)) {
      if (key.startsWith(prefix)) {
        result.add(key.slice(prefix.length));
      }
    }
    return result;
  }

  markSlotTriggered(eventId: string, slotKey: string): void {
    const today = formatDateKey();
    // Prune stale slot records from earlier dates
    for (const [k, dateVal] of Object.entries(this.data.triggeredSlots)) {
      if (dateVal !== today) {
        delete this.data.triggeredSlots[k];
      }
    }
    this.data.triggeredSlots[`${eventId}::${slotKey}`] = today;
    this.save();
  }
}
