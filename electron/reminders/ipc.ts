import { dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import { ReminderAction, ReminderEventDraft, RuntimeState } from '../../shared/types';
import { LocalStore } from '../store';
import type { ReminderRuntimeController } from './runtime';

export interface ReminderIpcDeps {
  getStore: () => LocalStore;
  runtime: ReminderRuntimeController;
  getRuntimeState: () => RuntimeState;
  isMainWebContents: (sender: Electron.WebContents) => boolean;
  isPetWebContents: (sender: Electron.WebContents) => boolean;
}

export function createReminderIpc(deps: ReminderIpcDeps): { registerIpcHandlers(): void } {
  let ipcRegistered = false;

  function registerIpcHandlers(): void {
    if (ipcRegistered) return;
    ipcRegistered = true;

    const { runtime } = deps;

    ipcMain.handle('timer:toggle-pause', (_e, requested?: boolean) => {
      runtime.toggleUserPause(requested);
      return deps.getRuntimeState();
    });

    // Event CRUD
    ipcMain.handle('event:create', (_e, draft: ReminderEventDraft) => {
      runtime.createEvent(draft);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:update', (_e, id: string, patch: Partial<ReminderEventDraft>) => {
      runtime.updateEvent(id, patch);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:delete', (_e, id: string) => {
      runtime.deleteEvent(id);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:toggle', (_e, id: string, enabled?: boolean) => {
      runtime.toggleEvent(id, enabled);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:reorder', (_e, orderedIds: string[]) => {
      runtime.reorderEvents(orderedIds);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:reset-builtin', (_e, id: string) => {
      runtime.resetBuiltInEvent(id);
      return deps.getRuntimeState();
    });

    // Event Runtime Actions
    ipcMain.handle('event:check-in', (e, eventId: string) => {
      if (deps.isMainWebContents(e.sender)) {
        runtime.checkInEvent(eventId, false);
      } else if (deps.isPetWebContents(e.sender)) {
        runtime.checkInEvent(eventId, true);
      }
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:undo-last', (_e, eventId: string) => {
      runtime.undoLastEventLogToday(eventId);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:increase-goal-today', (_e, eventId: string, delta: number) => {
      runtime.increaseDailyGoalToday(eventId, delta);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:stop-today', (_e, eventId: string) => {
      runtime.stopEventToday(eventId);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:reset-timer', (_e, eventId: string) => {
      runtime.resetEventTimer(eventId);
      return deps.getRuntimeState();
    });

    ipcMain.handle('event:start-timed', (e, eventId: string) => {
      if (deps.isMainWebContents(e.sender) || deps.isPetWebContents(e.sender)) {
        runtime.startEventOverlay(eventId);
      }
      return deps.getRuntimeState();
    });

    ipcMain.handle('reminder:action', (e, id: number, action: ReminderAction) =>
      runtime.actOnReminder(e.sender, id, action)
    );

    ipcMain.handle('test:event-toast', (_e, eventId: string) => {
      runtime.triggerToast(eventId, undefined, undefined, true);
    });

    ipcMain.handle('test:event-overlay', (_e, eventId: string) => {
      const ev = deps.getStore().getEventById(eventId);
      if (ev) runtime.startEventOverlay(ev.id);
    });

    // Logs & Data
    ipcMain.handle('log:delete', (_e, logId: string) => {
      runtime.deleteEventLog(logId);
      return deps.getRuntimeState();
    });

    ipcMain.handle('logs:clear', () => {
      runtime.clearAllLogs();
      return deps.getRuntimeState();
    });

    ipcMain.handle('logs:export', async () => {
      const res = await dialog.showSaveDialog({
        title: '导出健康打卡数据',
        defaultPath: `toonhub-sip-and-rest-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) {
        return { canceled: true };
      }
      fs.writeFileSync(res.filePath, JSON.stringify(deps.getStore().getData(), null, 2), 'utf-8');
      return { canceled: false, filePath: res.filePath };
    });
  }

  return { registerIpcHandlers };
}
