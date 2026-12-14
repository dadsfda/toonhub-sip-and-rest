import { contextBridge, ipcRenderer } from 'electron';
import {
  AppSettings,
  ElectronAPI,
  ReminderEventDraft,
  RuntimeState,
} from '../shared/types';

const api: ElectronAPI = {
  getState: () => ipcRenderer.invoke('state:get'),
  onStateChange: (callback) => {
    const listener = (_event: Electron.IpcRendererEvent, state: RuntimeState) => {
      callback(state);
    };
    ipcRenderer.on('state:update', listener);
    return () => {
      ipcRenderer.removeListener('state:update', listener);
    };
  },
  togglePause: () => ipcRenderer.invoke('timer:toggle-pause'),
  updateSettings: (partial: Partial<AppSettings>) =>
    ipcRenderer.invoke('settings:update', partial),

  // Event CRUD
  createEvent: (draft: ReminderEventDraft) => ipcRenderer.invoke('event:create', draft),
  updateEvent: (id: string, patch: Partial<ReminderEventDraft>) =>
    ipcRenderer.invoke('event:update', id, patch),
  deleteEvent: (id: string) => ipcRenderer.invoke('event:delete', id),
  toggleEventEnabled: (id: string, enabled?: boolean) =>
    ipcRenderer.invoke('event:toggle', id, enabled),
  reorderEvents: (orderedIds: string[]) => ipcRenderer.invoke('event:reorder', orderedIds),
  resetBuiltInEvent: (id: string) => ipcRenderer.invoke('event:reset-builtin', id),

  // Event Runtime Actions
  checkInEvent: (eventId: string) => ipcRenderer.invoke('event:check-in', eventId),
  undoLastEventLog: (eventId: string) => ipcRenderer.invoke('event:undo-last', eventId),
  resetEventTimer: (eventId: string) => ipcRenderer.invoke('event:reset-timer', eventId),
  startTimedEventNow: (eventId: string) => ipcRenderer.invoke('event:start-timed', eventId),
  completeTimedEventNow: (eventId: string) => ipcRenderer.invoke('event:complete-timed', eventId),
  skipTimedEvent: (eventId: string) => ipcRenderer.invoke('event:skip-timed', eventId),

  // Toast & Overlay Actions
  snoozeToast: (eventId: string, minutes?: number) =>
    ipcRenderer.invoke('toast:snooze', eventId, minutes),
  dismissToast: (eventId: string) => ipcRenderer.invoke('toast:dismiss', eventId),
  snoozeOverlay: (minutes?: number) => ipcRenderer.invoke('overlay:snooze', minutes),

  // Preview / Testing
  triggerTestToast: (eventId: string) => ipcRenderer.invoke('test:event-toast', eventId),
  triggerTestOverlay: (eventId: string) => ipcRenderer.invoke('test:event-overlay', eventId),

  // Logs & Data
  deleteEventLog: (logId: string) => ipcRenderer.invoke('log:delete', logId),
  clearAllLogs: () => ipcRenderer.invoke('logs:clear'),
  exportLogs: () => ipcRenderer.invoke('logs:export'),

  // Auto-Updater
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdateNow: () => ipcRenderer.invoke('update:install'),
};

contextBridge.exposeInMainWorld('sipApi', api);
