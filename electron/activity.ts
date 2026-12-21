import { nextWorkHoursStart } from '../shared/events';
import type { AppSettings, WorkHoursRule } from '../shared/types';

export type PauseChoice = 15 | 30 | 60 | 120 | 'tomorrow' | 'next-work' | 'indefinite' | null;

export function tomorrowMorning(now = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9);
}

export function resolveNextWorkStart(now: Date, workHoursEnabled: boolean, workHours: WorkHoursRule[]): Date | null {
  if (!workHoursEnabled) return null;
  return nextWorkHoursStart(now, workHours);
}

export class PauseState {
  private manual: number | 'indefinite' | null = null;
  locked = false;
  suspended = false;
  dnd = false;

  get system() { return this.locked || this.suspended; }
  get userPaused() { return this.manual !== null; }
  get paused() { return this.userPaused || this.system || this.dnd; }
  get until() { return typeof this.manual === 'number' ? this.manual : null; }

  set(choice: PauseChoice, targetTime?: number) {
    if (choice === 'tomorrow') {
      this.manual = targetTime ?? tomorrowMorning().getTime();
    } else if (choice === 'next-work') {
      this.manual = targetTime ?? tomorrowMorning().getTime();
    } else if (typeof choice === 'number') {
      this.manual = Date.now() + choice * 60_000;
    } else {
      this.manual = choice;
    }
  }

  expire(now: number): boolean {
    if (this.until === null || now < this.until) return false;
    this.manual = null;
    return true;
  }

  label(): string {
    const parts: string[] = [];
    if (this.until !== null) {
      const end = new Date(this.until);
      const now = new Date();
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const day = end.toDateString() === now.toDateString()
        ? ''
        : end.toDateString() === tomorrow.toDateString()
        ? '明天 '
        : `${end.getMonth() + 1}/${end.getDate()} `;
      parts.push('暂停至 ' + day + end.toTimeString().slice(0, 5));
    } else if (this.userPaused) parts.push('已手动暂停');
    if (this.locked) parts.push('已锁屏');
    if (this.suspended) parts.push('休眠中');
    if (this.dnd) parts.push('系统勿扰中');
    return parts.join(' · ');
  }
}

// No input hooks or extra timers. Sample less often until close to the threshold.
export class BreakIdle {
  private phase: 'active' | 'away' | 'returned' = 'active';
  private nextSample = 0;
  private resumedAt = 0;

  afterWake(now: number) {
    // A long lock alone is not evidence that a natural break was detected.
    this.resumedAt = now;
    this.nextSample = 0;
  }

  get frozen() { return this.phase !== 'active'; }

  clear() {
    this.phase = 'active';
    this.nextSample = 0;
  }

  sample(settings: AppSettings, now: number, read: () => number, force: boolean) {
    if (this.phase === 'returned' || (!force && now < this.nextSample)) return;
    const threshold = settings.idleBreakMinutes * 60;
    try {
      const raw = read();
      const seconds = !this.frozen && this.resumedAt ? Math.min(raw, (now - this.resumedAt) / 1000) : raw;
      if (!Number.isFinite(seconds) || seconds < 0) throw new Error('Invalid idle time');
      if (seconds >= threshold) this.phase = 'away';
      else if (this.phase === 'away') this.phase = 'returned';
      this.nextSample = now + Math.min(5, Math.max(1, threshold - seconds)) * 1000;
    } catch {
      // Do not freeze indefinitely or grant a fresh cycle on a failed sample.
      this.clear();
      this.nextSample = now + 5000;
    }
  }

  takeReturn(): boolean {
    if (this.phase !== 'returned') return false;
    this.clear();
    return true;
  }
}
