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
  togglePause: (requested) => ipcRenderer.invoke('timer:toggle-pause', requested),
  updateSettings: (partial: Partial<AppSettings>) =>
    ipcRenderer.invoke('settings:update', partial),
  getDisplays: () => ipcRenderer.invoke('displays:list'),

  // Event CRUD
  createEvent: (draft: ReminderEventDraft) => ipcRenderer.invoke('event:create', draft),
  updateEvent: (id: string, patch: Partial<ReminderEventDraft>) =>
    ipcRenderer.invoke('event:update', id, patch),
  deleteEvent: (id: string) => ipcRenderer.invoke('event:delete', id),
  toggleEventEnabled: (id: string, enabled?: boolean) =>
    ipcRenderer.invoke('event:toggle', id, enabled),
  reorderEvents: (orderedIds: string[]) => ipcRenderer.invoke('event:reorder', orderedIds),
  resetBuiltInEvent: (id: string) => ipcRenderer.invoke('event:reset-builtin', id),

  // Custom Characters
  pickCharacterImage: () => ipcRenderer.invoke('character:pick-image'),
  importCustomCharacter: (input) => ipcRenderer.invoke('character:import', input),
  updateCustomCharacter: (id, patch) => ipcRenderer.invoke('character:update', id, patch),
  deleteCustomCharacter: (id, fallbackToAuto) =>
    ipcRenderer.invoke('character:delete', id, fallbackToAuto),

  // Event Runtime Actions
  checkInEvent: (eventId: string) => ipcRenderer.invoke('event:check-in', eventId),
  undoLastEventLog: (eventId: string) => ipcRenderer.invoke('event:undo-last', eventId),
  increaseDailyGoalToday: (eventId: string, delta: number) =>
    ipcRenderer.invoke('event:increase-goal-today', eventId, delta),
  stopEventToday: (eventId: string) => ipcRenderer.invoke('event:stop-today', eventId),
  resetEventTimer: (eventId: string) => ipcRenderer.invoke('event:reset-timer', eventId),
  startTimedEventNow: (eventId: string) => ipcRenderer.invoke('event:start-timed', eventId),
  reminderAction: (id, action) => ipcRenderer.invoke('reminder:action', id, action),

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

  // Desktop Pet (#pet)
  setPetIgnoreMouse: (ignore: boolean) => ipcRenderer.send('pet:set-ignore-mouse', ignore),
  startPetDrag: () => ipcRenderer.send('pet:drag-start'),
  movePetDrag: () => ipcRenderer.send('pet:drag-move'),
  endPetDrag: () => ipcRenderer.invoke('pet:drag-end'),
  openPetContextMenu: () => ipcRenderer.invoke('pet:context-menu'),
  openMainWindow: () => ipcRenderer.invoke('pet:open-main'),
  resetPetPosition: () => ipcRenderer.invoke('pet:reset-position'),
};

contextBridge.exposeInMainWorld('sipApi', api);
