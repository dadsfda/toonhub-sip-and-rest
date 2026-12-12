import { contextBridge, ipcRenderer } from 'electron';
import { AppSettings, ElectronAPI, RuntimeState } from '../shared/types';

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
  drinkCup: () => ipcRenderer.invoke('water:drink'),
  undoLastCup: () => ipcRenderer.invoke('water:undo'),
  deleteWaterLog: (id: string) => ipcRenderer.invoke('water:delete', id),
  deleteBreakLog: (id: string) => ipcRenderer.invoke('break:delete', id),
  togglePause: () => ipcRenderer.invoke('timer:toggle-pause'),
  resetWaterTimer: () => ipcRenderer.invoke('timer:reset-water'),
  resetBreakTimer: () => ipcRenderer.invoke('timer:reset-break'),
  startBreakNow: () => ipcRenderer.invoke('break:start-now'),
  completeBreakNow: () => ipcRenderer.invoke('break:complete-now'),
  skipBreak: () => ipcRenderer.invoke('break:skip'),
  snoozeToast: (kind: 'water' | 'break', minutes = 5) =>
    ipcRenderer.invoke('toast:snooze', kind, minutes),
  dismissToast: (kind: 'water' | 'break') => ipcRenderer.invoke('toast:dismiss', kind),
  snoozeOverlay: (minutes = 5) => ipcRenderer.invoke('overlay:snooze', minutes),
  updateSettings: (partial: Partial<AppSettings>) =>
    ipcRenderer.invoke('settings:update', partial),
  triggerTestToast: (kind: 'water' | 'break') => ipcRenderer.invoke('test:toast', kind),
  triggerTestOverlay: () => ipcRenderer.invoke('test:overlay'),
  clearAllLogs: () => ipcRenderer.invoke('logs:clear'),
  exportLogs: () => ipcRenderer.invoke('logs:export'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdateNow: () => ipcRenderer.invoke('update:install'),
};

contextBridge.exposeInMainWorld('sipApi', api);
