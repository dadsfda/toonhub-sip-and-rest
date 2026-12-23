export type BuiltInCharacterId = 'bubble-chief' | 'mint-scout' | 'pink-signal' | 'sky-runner';

export type CharacterId = BuiltInCharacterId | (string & {});

export type CharacterPose = 'idle' | 'drinking' | 'resting' | 'celebrate' | 'waving';

export interface CustomCharacterMeta {
  id: string;
  name: string;
  zhName: string;
  bg: string;
  bgDeep: string;
  panel: string;
  accent: string;
  includeInAuto: boolean;
  poses: Partial<Record<CharacterPose, string>>; // filename inside userData/characters/<id>/
  createdAt: number;
}

export interface CharacterProfile {
  id: CharacterId;
  name: string;
  zhName: string;
  code: string;
  channel: string;
  signal: string;
  src: string;
  poses?: Partial<Record<CharacterPose, string>>;
  isCustom?: boolean;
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

export interface WorkHoursRule {
  weekdays: number[]; // 0 (Sun) .. 6 (Sat)
  start: string; // "HH:mm"
  end: string; // "HH:mm"
}

export type PreviewSeconds = 0 | 15 | 30 | 60;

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
  snoozeLimit: 1 | 2 | 3 | null; // null keeps the original preview-only limit
  previewSeconds: PreviewSeconds; // 0 disables pre-alert for overlay + timed interval events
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

export interface DailyGoalState {
  dateKey: string; // "YYYY-MM-DD"
  extraGoal: number; // >= 0, added to dailyGoal for today only
  stopped: boolean; // true = stopped for today only, auto-resumes tomorrow
}

export interface EventRuntimeStatus {
  eventId: string;
  remainingSec: number | null;
  nextTriggerAt: number | null;
  nextTimeLabel?: string;
  snoozedUntil: number | null;
  pending: boolean;
  idle?: boolean;
  workPaused?: boolean;
  goalStoppedToday?: boolean;
  effectiveDailyGoal?: number;
}

export type ReminderAction =
  | 'complete'
  | 'start'
  | 'snooze'
  | 'dismiss'
  | 'add_goal_1'
  | 'add_goal_2';

export interface ReminderRound {
  roundId: number;
  eventId: string;
  characterId: CharacterId;
  quote: string;
}

export interface ToastPayload extends ReminderRound {
  displayId: number;
  triggeredAt: number;
  scheduledAt?: number;
  shown?: boolean;
  manual?: boolean;
  canSnooze?: boolean;
  slotKey?: string;
  goalReached?: boolean;
}

export interface Preview extends ReminderRound {
  displayId: number;
  seconds: number;
  canSnooze: boolean;
}

export interface Feedback extends ReminderRound {
  displayId: number;
  kind: 'completed' | 'goal' | 'snooze' | 'dismiss';
}

export interface OverlayState {
  canSnooze?: boolean;
  displayId?: number;
  roundId?: number;
  quote?: string;
  active: boolean;
  eventId: string | null;
  remainingSec: number;
  totalSec: number;
  strictMode: boolean;
  characterId?: CharacterId;
}

export interface DisplayInfo {
  id: number;
  label: string;
  isPrimary: boolean;
  width: number;
  height: number;
  scaleFactor: number;
}

export type PetSize = 'sm' | 'md' | 'lg';

export type PetCharacterChoice = CharacterId | 'follow-focus';

export interface PetPosition {
  x: number;
  y: number;
  displayId: number;
}

export interface PetSettings {
  enabled: boolean;
  characterId: PetCharacterChoice;
  size: PetSize;
  alwaysOnTop: boolean;
  position: PetPosition | null;
}

export interface AppSettings {
  idleBreakEnabled: boolean;
  idleBreakMinutes: number;
  toastPlacement: 'primary' | 'cursor' | 'display';
  toastDisplayId: number | null;
  overlayScope: 'primary' | 'all';
  dndSyncEnabled: boolean;
  workHoursEnabled: boolean;
  workHours: WorkHoursRule[];
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  focusedEventId: string;
  pet: PetSettings;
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
  pauseLabel: string;
  userPaused: boolean;
  pauseUntil: number | null;
  dndActive: boolean;
  outsideWorkHours: boolean;
  nextWorkStartAt: number | null;
  eventRuntime: Record<string, EventRuntimeStatus>;
  preview: Preview | null;
  feedback: Feedback | null;
  celebration?: { characterId: CharacterId; quote: string; kind: 'completed' | 'goal' };
  activeToast: ToastPayload | null;
  pendingToastCount: number;
  overlay: OverlayState;
  celebrateUntil: number;
  celebrateEventId: string | null;
  update: UpdateState;
  settings: AppSettings;
  events: ReminderEvent[];
  eventLogs: EventLog[];
  dailyGoalOverrides: Record<string, DailyGoalState>;
  customCharacters: CustomCharacterMeta[];
  displays: DisplayInfo[];
}

export const BUILTIN_WATER_ID = 'builtin-water';
export const BUILTIN_BREAK_ID = 'builtin-break';

export const DEFAULT_WORK_HOURS: WorkHoursRule[] = [
  { weekdays: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' },
  { weekdays: [1, 2, 3, 4, 5], start: '13:30', end: '18:00' },
];

export const DEFAULT_PET_SETTINGS: PetSettings = {
  enabled: false,
  characterId: 'follow-focus',
  size: 'md',
  alwaysOnTop: true,
  position: null,
};

export const DEFAULT_SETTINGS: AppSettings = {
  idleBreakEnabled: false,
  idleBreakMinutes: 5,
  toastPlacement: 'primary',
  toastDisplayId: null,
  overlayScope: 'primary',
  dndSyncEnabled: false,
  workHoursEnabled: false,
  workHours: DEFAULT_WORK_HOURS.map((r) => ({ ...r, weekdays: [...r.weekdays] })),
  launchAtStartup: false,
  minimizeToTray: true,
  focusedEventId: BUILTIN_WATER_ID,
  pet: { ...DEFAULT_PET_SETTINGS },
};

export interface CustomCharacterImportInput {
  zhName: string;
  name?: string;
  bg: string;
  includeInAuto: boolean;
  poseFiles: Partial<Record<CharacterPose, string>>;
}

export interface CustomCharacterUpdateInput {
  zhName?: string;
  name?: string;
  bg?: string;
  includeInAuto?: boolean;
  poseFiles?: Partial<Record<CharacterPose, string>>;
}

export interface ElectronAPI {
  getState: () => Promise<RuntimeState>;
  onStateChange: (callback: (state: RuntimeState) => void) => () => void;
  togglePause: (requested?: boolean) => Promise<RuntimeState>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<RuntimeState>;
  getDisplays: () => Promise<DisplayInfo[]>;

  // Event CRUD
  createEvent: (draft: ReminderEventDraft) => Promise<RuntimeState>;
  updateEvent: (id: string, patch: Partial<ReminderEventDraft>) => Promise<RuntimeState>;
  deleteEvent: (id: string) => Promise<RuntimeState>;
  toggleEventEnabled: (id: string, enabled?: boolean) => Promise<RuntimeState>;
  reorderEvents: (orderedIds: string[]) => Promise<RuntimeState>;
  resetBuiltInEvent: (id: string) => Promise<RuntimeState>;

  // Custom Characters
  pickCharacterImage: () => Promise<{ canceled: boolean; filePath?: string; error?: string }>;
  importCustomCharacter: (
    input: CustomCharacterImportInput
  ) => Promise<{ ok: boolean; error?: string; state: RuntimeState }>;
  updateCustomCharacter: (
    id: string,
    patch: CustomCharacterUpdateInput
  ) => Promise<{ ok: boolean; error?: string; state: RuntimeState }>;
  deleteCustomCharacter: (
    id: string,
    fallbackToAuto?: boolean
  ) => Promise<{ ok: boolean; referencedEvents: { id: string; name: string }[]; state: RuntimeState }>;

  // Event Runtime Actions
  checkInEvent: (eventId: string) => Promise<RuntimeState>;
  undoLastEventLog: (eventId: string) => Promise<RuntimeState>;
  increaseDailyGoalToday: (eventId: string, delta: number) => Promise<RuntimeState>;
  stopEventToday: (eventId: string) => Promise<RuntimeState>;
  resetEventTimer: (eventId: string) => Promise<RuntimeState>;
  startTimedEventNow: (eventId: string) => Promise<RuntimeState>;
  reminderAction: (displayId: number, action: ReminderAction) => Promise<boolean>;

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

  // Desktop Pet (#pet)
  setPetIgnoreMouse: (ignore: boolean) => void;
  startPetDrag: () => void;
  movePetDrag: () => void;
  endPetDrag: () => Promise<RuntimeState>;
  openPetContextMenu: () => Promise<void>;
  openMainWindow: () => Promise<void>;
  resetPetPosition: () => Promise<RuntimeState>;
}

declare global {
  interface Window {
    sipApi: ElectronAPI;
  }
}
