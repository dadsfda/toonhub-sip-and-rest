import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  AppSettings,
  BUILTIN_BREAK_ID,
  BUILTIN_WATER_ID,
  CharacterId,
  DEFAULT_SETTINGS,
  EventLog,
  ReminderEvent,
  ReminderEventDraft,
} from '../shared/types';
import {
  createBuiltInBreakEvent,
  createBuiltInWaterEvent,
  createDefaultBuiltInEvents,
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

export interface PersistedDataV2 {
  schemaVersion: 2;
  settings: AppSettings;
  events: ReminderEvent[];
  eventLogs: EventLog[];
  triggeredSlots: Record<string, string>;
}

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class LocalStore {
  private filePath: string;
  private data: PersistedDataV2;

  constructor() {
    this.filePath = path.join(app.getPath('userData'), 'sip-and-rest-data.json');
    this.data = this.load();
  }

  private migrateFromV1(raw: string, parsed: LegacyPersistedDataV1): PersistedDataV2 {
    // Save a one-time backup of the v1 file before migrating
    try {
      const backupPath = path.join(app.getPath('userData'), 'sip-and-rest-data.v1.bak.json');
      if (!fs.existsSync(backupPath)) {
        fs.writeFileSync(backupPath, raw, 'utf-8');
      }
    } catch (err) {
      console.error('[LocalStore] Failed to write v1 backup:', err);
    }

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
      launchAtStartup: Boolean(legacySettings.launchAtStartup),
      minimizeToTray: legacySettings.minimizeToTray ?? true,
      focusedEventId: BUILTIN_WATER_ID,
    };

    return {
      schemaVersion: 2,
      settings,
      events: [waterEvent, breakEvent],
      eventLogs: migratedLogs,
      triggeredSlots: {},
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

  private load(): PersistedDataV2 {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedDataV2> & LegacyPersistedDataV1;

        if (parsed.schemaVersion === 2 && Array.isArray(parsed.events)) {
          const events = this.ensureBuiltInEvents(parsed.events);
          const settings: AppSettings = {
            launchAtStartup: Boolean(parsed.settings?.launchAtStartup ?? DEFAULT_SETTINGS.launchAtStartup),
            minimizeToTray: parsed.settings?.minimizeToTray ?? DEFAULT_SETTINGS.minimizeToTray,
            focusedEventId: parsed.settings?.focusedEventId ?? DEFAULT_SETTINGS.focusedEventId,
          };
          if (!events.some((e) => e.id === settings.focusedEventId)) {
            settings.focusedEventId = events[0]?.id ?? BUILTIN_WATER_ID;
          }
          return {
            schemaVersion: 2,
            settings,
            events,
            eventLogs: Array.isArray(parsed.eventLogs) ? parsed.eventLogs : [],
            triggeredSlots:
              parsed.triggeredSlots && typeof parsed.triggeredSlots === 'object'
                ? parsed.triggeredSlots
                : {},
          };
        }

        // Legacy v1 data -> migrate and persist immediately
        const migrated = this.migrateFromV1(raw, parsed);
        this.data = migrated;
        this.save();
        return migrated;
      }
    } catch (err) {
      console.error('[LocalStore] Failed to load data, falling back to defaults:', err);
    }

    return {
      schemaVersion: 2,
      settings: { ...DEFAULT_SETTINGS },
      events: createDefaultBuiltInEvents(),
      eventLogs: [],
      triggeredSlots: {},
    };
  }

  private save(): void {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.filePath, JSON.stringify(this.data, null, 2), 'utf-8');
    } catch (err) {
      console.error('[LocalStore] Failed to save data:', err);
    }
  }

  getData(): PersistedDataV2 {
    return this.data;
  }

  getSettings(): AppSettings {
    return this.data.settings;
  }

  updateSettings(partial: Partial<AppSettings>): AppSettings {
    this.data.settings = { ...this.data.settings, ...partial };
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
      presentation: patch.presentation ?? prev.presentation,
      visual: patch.visual ?? prev.visual,
    };
    const clean = sanitizeDraft(mergedDraft);
    const updated: ReminderEvent = {
      ...prev,
      ...clean,
      updatedAt: Date.now(),
    };
    this.data.events[idx] = updated;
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
    this.save();
    return log;
  }

  undoLastEventLogToday(eventId: string): boolean {
    const today = formatDateKey();
    for (let i = this.data.eventLogs.length - 1; i >= 0; i--) {
      const log = this.data.eventLogs[i];
      if (log.eventId === eventId && log.dateKey === today) {
        this.data.eventLogs.splice(i, 1);
        this.save();
        return true;
      }
    }
    return false;
  }

  deleteEventLog(logId: string): void {
    this.data.eventLogs = this.data.eventLogs.filter((l) => l.id !== logId);
    this.save();
  }

  clearAllLogs(): void {
    this.data.eventLogs = [];
    this.save();
  }

  getTodayEventCount(eventId: string, onlyCompleted = true): number {
    const today = formatDateKey();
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
