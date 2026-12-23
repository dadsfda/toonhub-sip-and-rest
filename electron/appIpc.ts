import { ipcMain } from 'electron';
import { AppSettings, DisplayInfo, PetSettings, RuntimeState } from '../shared/types';
import { LocalStore } from './store';

export interface AppIpcDeps {
  getStore: () => LocalStore;
  getRuntimeState: () => RuntimeState;
  listDisplays: () => DisplayInfo[];
  preparePetSettingsUpdate: (prevPet: PetSettings, patch: Partial<PetSettings>) => PetSettings;
  applyPetSettingsChange: (prevPet: PetSettings, nextPet: PetSettings) => void;
  onReminderSettingsChanged: (prev: AppSettings, next: AppSettings) => void;
  applyLaunchAtStartup: (enabled: boolean) => void;
  broadcastState: (countdownOnly?: boolean) => void;
}

export function createAppIpc(deps: AppIpcDeps): { registerIpcHandlers(): void } {
  let ipcRegistered = false;

  function registerIpcHandlers(): void {
    if (ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.handle('state:get', () => deps.getRuntimeState());
    ipcMain.handle('displays:list', () => deps.listDisplays());

    ipcMain.handle('settings:update', (_e, partial: Partial<AppSettings>) => {
      const store = deps.getStore();
      const prev = store.getSettings();
      const adjustedPartial: Partial<AppSettings> =
        partial?.pet && typeof partial.pet === 'object' && !Array.isArray(partial.pet)
          ? { ...partial, pet: deps.preparePetSettingsUpdate(prev.pet, partial.pet) }
          : partial;
      const next = store.updateSettings(adjustedPartial);
      deps.onReminderSettingsChanged(prev, next);
      if (partial?.launchAtStartup !== undefined && partial.launchAtStartup !== prev.launchAtStartup) {
        deps.applyLaunchAtStartup(next.launchAtStartup);
      }
      if (JSON.stringify(prev.pet) !== JSON.stringify(next.pet)) {
        deps.applyPetSettingsChange(prev.pet, next.pet);
      }
      deps.broadcastState();
      return deps.getRuntimeState();
    });
  }

  return { registerIpcHandlers };
}
