import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { AppSettings, BreakLog, DEFAULT_SETTINGS, WaterLog } from '../shared/types';

export interface PersistedData {
  settings: AppSettings;
  waterLogs: WaterLog[];
  breakLogs: BreakLog[];
}

export function formatDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class LocalStore {
  private filePath: string;
  private data: PersistedData;

  constructor() {
    this.filePath = path.join(app.getPath('userData'), 'sip-and-rest-data.json');
    this.data = this.load();
  }

  private load(): PersistedData {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<PersistedData>;
        return {
          settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
          waterLogs: Array.isArray(parsed.waterLogs) ? parsed.waterLogs : [],
          breakLogs: Array.isArray(parsed.breakLogs) ? parsed.breakLogs : [],
        };
      }
    } catch {
      // Fallback to defaults if file is corrupted
    }
    return {
      settings: { ...DEFAULT_SETTINGS },
      waterLogs: [],
      breakLogs: [],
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

  getData(): PersistedData {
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

  addWaterLog(): WaterLog {
    const now = new Date();
    const log: WaterLog = {
      id: crypto.randomUUID(),
      timestamp: now.getTime(),
      dateKey: formatDateKey(now),
    };
    this.data.waterLogs.push(log);
    this.save();
    return log;
  }

  undoLastWaterLogToday(): boolean {
    const today = formatDateKey();
    for (let i = this.data.waterLogs.length - 1; i >= 0; i--) {
      if (this.data.waterLogs[i].dateKey === today) {
        this.data.waterLogs.splice(i, 1);
        this.save();
        return true;
      }
    }
    return false;
  }

  deleteWaterLog(id: string): void {
    this.data.waterLogs = this.data.waterLogs.filter((l) => l.id !== id);
    this.save();
  }

  addBreakLog(status: 'completed' | 'skipped', durationSec: number): BreakLog {
    const now = new Date();
    const log: BreakLog = {
      id: crypto.randomUUID(),
      timestamp: now.getTime(),
      dateKey: formatDateKey(now),
      durationSec,
      status,
    };
    this.data.breakLogs.push(log);
    this.save();
    return log;
  }

  deleteBreakLog(id: string): void {
    this.data.breakLogs = this.data.breakLogs.filter((l) => l.id !== id);
    this.save();
  }

  clearAllLogs(): void {
    this.data.waterLogs = [];
    this.data.breakLogs = [];
    this.save();
  }

  getTodayWaterCount(): number {
    const today = formatDateKey();
    return this.data.waterLogs.filter((l) => l.dateKey === today).length;
  }
}
