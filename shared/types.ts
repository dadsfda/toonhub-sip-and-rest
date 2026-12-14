export type CharacterId = 'bubble-chief' | 'mint-scout' | 'pink-signal' | 'sky-runner';

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  zhName: string;
  code: string;
  channel: string;
  signal: string;
  src: string;
  bg: string;
  bgDeep: string;
  panel: string;
  accent: string;
  roleTag: string;
  focusQuote: string;
  waterQuote: string;
  breakQuote: string;
  celebrateQuote: string;
  strictQuote: string;
}

export type EventIconId =
  | 'droplets'
  | 'coffee'
  | 'eye'
  | 'stretch'
  | 'pill'
  | 'apple'
  | 'dumbbell'
  | 'clipboard'
  | 'bell'
  | 'heart'
  | 'sun'
  | 'moon';

export type ScheduleConfig =
  | {
      type: 'interval';
      intervalMin: number;
    }
  | {
      type: 'daily';
      times: string[]; // "HH:mm"
      weekdays: number[]; // 0 (Sun) .. 6 (Sat)
    };

export type CompletionConfig =
  | {
      mode: 'check_in';
      dailyGoal: number; // 0 = no daily goal
      unit: string;
      actionLabel: string;
    }
  | {
      mode: 'timed';
      durationMin: number;
      dailyGoal: number; // 0 = no daily goal
      unit: string;
      actionLabel: string;
    };

export interface PresentationConfig {
  style: 'toast' | 'overlay';
  strictMode: boolean; // only effective when style === 'overlay' && completion.mode === 'timed'
  snoozeMinutes: number;
}

export interface EventVisualConfig {
  icon: EventIconId;
  characterId: CharacterId | 'auto';
  promptText: string;
  subText?: string;
}

export interface ReminderEvent {
  id: string;
  builtIn?: boolean;
  name: string;
  enabled: boolean;
  pinned: boolean;
  order: number;
  schedule: ScheduleConfig;
  completion: CompletionConfig;
  presentation: PresentationConfig;
  visual: EventVisualConfig;
  createdAt: number;
  updatedAt: number;
}

export interface ReminderEventDraft {
  name: string;
  enabled: boolean;
  pinned: boolean;
  schedule: ScheduleConfig;
  completion: CompletionConfig;
  presentation: PresentationConfig;
  visual: EventVisualConfig;
}

export interface EventLog {
  id: string;
  eventId: string;
  eventNameSnapshot: string;
  timestamp: number;
  dateKey: string;
  mode: 'check_in' | 'timed';
  status: 'completed' | 'skipped';
  durationSec?: number;
}

export interface EventRuntimeStatus {
  eventId: string;
  remainingSec: number | null;
  nextTriggerAt: number | null;
  nextTimeLabel?: string;
  snoozedUntil: number | null;
  pending: boolean;
}

export interface ToastPayload {
  eventId: string;
  triggeredAt: number;
  slotKey?: string;
  characterId?: CharacterId;
}

export interface OverlayState {
  active: boolean;
  eventId: string | null;
  remainingSec: number;
  totalSec: number;
  strictMode: boolean;
  characterId?: CharacterId;
}

export interface AppSettings {
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  focusedEventId: string;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  latestVersion?: string;
  progressPercent?: number;
  errorMessage?: string;
  checkedAt?: number;
}

export interface RuntimeState {
  paused: boolean;
  eventRuntime: Record<string, EventRuntimeStatus>;
  activeToast: ToastPayload | null;
  pendingToastCount: number;
  overlay: OverlayState;
  celebrateUntil: number;
  celebrateEventId: string | null;
  update: UpdateState;
  settings: AppSettings;
  events: ReminderEvent[];
  eventLogs: EventLog[];
}

export const BUILTIN_WATER_ID = 'builtin-water';
export const BUILTIN_BREAK_ID = 'builtin-break';

export const DEFAULT_SETTINGS: AppSettings = {
  launchAtStartup: false,
  minimizeToTray: true,
  focusedEventId: BUILTIN_WATER_ID,
};

export interface ElectronAPI {
  getState: () => Promise<RuntimeState>;
  onStateChange: (callback: (state: RuntimeState) => void) => () => void;
  togglePause: () => Promise<RuntimeState>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<RuntimeState>;

  // Event CRUD
  createEvent: (draft: ReminderEventDraft) => Promise<RuntimeState>;
  updateEvent: (id: string, patch: Partial<ReminderEventDraft>) => Promise<RuntimeState>;
  deleteEvent: (id: string) => Promise<RuntimeState>;
  toggleEventEnabled: (id: string, enabled?: boolean) => Promise<RuntimeState>;
  reorderEvents: (orderedIds: string[]) => Promise<RuntimeState>;
  resetBuiltInEvent: (id: string) => Promise<RuntimeState>;

  // Event Runtime Actions
  checkInEvent: (eventId: string) => Promise<RuntimeState>;
  undoLastEventLog: (eventId: string) => Promise<RuntimeState>;
  resetEventTimer: (eventId: string) => Promise<RuntimeState>;
  startTimedEventNow: (eventId: string) => Promise<RuntimeState>;
  completeTimedEventNow: (eventId: string) => Promise<RuntimeState>;
  skipTimedEvent: (eventId: string) => Promise<RuntimeState>;

  // Toast & Overlay Actions
  snoozeToast: (eventId: string, minutes?: number) => Promise<RuntimeState>;
  dismissToast: (eventId: string) => Promise<RuntimeState>;
  snoozeOverlay: (minutes?: number) => Promise<RuntimeState>;

  // Preview / Testing
  triggerTestToast: (eventId: string) => Promise<void>;
  triggerTestOverlay: (eventId: string) => Promise<void>;

  // Logs & Data
  deleteEventLog: (logId: string) => Promise<RuntimeState>;
  clearAllLogs: () => Promise<RuntimeState>;
  exportLogs: () => Promise<{ canceled: boolean; filePath?: string }>;

  // Auto-Updater
  checkForUpdates: () => Promise<RuntimeState>;
  downloadUpdate: () => Promise<RuntimeState>;
  installUpdateNow: () => Promise<void>;
}

declare global {
  interface Window {
    sipApi: ElectronAPI;
  }
}
