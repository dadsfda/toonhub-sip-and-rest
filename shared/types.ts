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

export interface AppSettings {
  waterEnabled: boolean;
  waterIntervalMin: number;
  dailyWaterGoalCups: number;
  breakEnabled: boolean;
  breakIntervalMin: number;
  breakDurationMin: number;
  useFullscreenOverlay: boolean;
  strictMode: boolean;
  launchAtStartup: boolean;
  minimizeToTray: boolean;
  characterMode: 'auto' | 'locked';
  lockedCharacterId: CharacterId;
}

export interface WaterLog {
  id: string;
  timestamp: number;
  dateKey: string;
}

export interface BreakLog {
  id: string;
  timestamp: number;
  dateKey: string;
  durationSec: number;
  status: 'completed' | 'skipped';
}

export interface ToastPayload {
  kind: 'water' | 'break';
  triggeredAt: number;
}

export interface OverlayState {
  active: boolean;
  remainingSec: number;
  totalSec: number;
  strictMode: boolean;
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
  waterRemainingSec: number;
  breakRemainingSec: number;
  activeToast: ToastPayload | null;
  overlay: OverlayState;
  celebrateUntil: number;
  update: UpdateState;
  settings: AppSettings;
  waterLogs: WaterLog[];
  breakLogs: BreakLog[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  waterEnabled: true,
  waterIntervalMin: 45,
  dailyWaterGoalCups: 8,
  breakEnabled: true,
  breakIntervalMin: 60,
  breakDurationMin: 5,
  useFullscreenOverlay: false,
  strictMode: false,
  launchAtStartup: false,
  minimizeToTray: true,
  characterMode: 'auto',
  lockedCharacterId: 'bubble-chief',
};

export interface ElectronAPI {
  getState: () => Promise<RuntimeState>;
  onStateChange: (callback: (state: RuntimeState) => void) => () => void;
  drinkCup: () => Promise<RuntimeState>;
  undoLastCup: () => Promise<RuntimeState>;
  deleteWaterLog: (id: string) => Promise<RuntimeState>;
  deleteBreakLog: (id: string) => Promise<RuntimeState>;
  togglePause: () => Promise<RuntimeState>;
  resetWaterTimer: () => Promise<RuntimeState>;
  resetBreakTimer: () => Promise<RuntimeState>;
  startBreakNow: () => Promise<RuntimeState>;
  completeBreakNow: () => Promise<RuntimeState>;
  skipBreak: () => Promise<RuntimeState>;
  snoozeToast: (kind: 'water' | 'break', minutes?: number) => Promise<RuntimeState>;
  dismissToast: (kind: 'water' | 'break') => Promise<RuntimeState>;
  snoozeOverlay: (minutes?: number) => Promise<RuntimeState>;
  updateSettings: (partial: Partial<AppSettings>) => Promise<RuntimeState>;
  triggerTestToast: (kind: 'water' | 'break') => Promise<void>;
  triggerTestOverlay: () => Promise<void>;
  clearAllLogs: () => Promise<RuntimeState>;
  exportLogs: () => Promise<{ canceled: boolean; filePath?: string }>;
  checkForUpdates: () => Promise<RuntimeState>;
  downloadUpdate: () => Promise<RuntimeState>;
  installUpdateNow: () => Promise<void>;
}

declare global {
  interface Window {
    sipApi: ElectronAPI;
  }
}
