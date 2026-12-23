import { BrowserWindow } from 'electron';
import { DisplayInfo, RuntimeState, UpdateState } from '../shared/types';
import type { ReminderRuntimeSnapshot } from './reminders/runtime';
import { LocalStore } from './store';

export interface RuntimeStateDeps {
  getStore: () => LocalStore;
  getReminderSnapshot: (now?: Date) => ReminderRuntimeSnapshot;
  getUpdateState: () => UpdateState;
  listDisplays: () => DisplayInfo[];
  getMainWindow: () => BrowserWindow | null;
  getReminderBroadcastWindows: () => BrowserWindow[];
  pushPetState: (countdownOnly: boolean, getState: () => RuntimeState) => void;
  updateTrayMenu: () => void;
}

export interface RuntimeStateController {
  getRuntimeState(): RuntimeState;
  broadcastState(countdownOnly?: boolean): void;
}

export function createRuntimeState(deps: RuntimeStateDeps): RuntimeStateController {
  function getRuntimeState(): RuntimeState {
    const store = deps.getStore();
    const data = store.getData();
    const reminder = deps.getReminderSnapshot(new Date());
    return {
      ...reminder,
      update: deps.getUpdateState(),
      settings: data.settings,
      events: data.events,
      eventLogs: data.eventLogs,
      dailyGoalOverrides: store.getDailyGoalOverrides(),
      customCharacters: data.customCharacters,
      displays: deps.listDisplays(),
    };
  }

  // Countdown ticks need neither hidden-window IPC nor a rebuilt native menu.
  function broadcastState(countdownOnly = false): void {
    let state: RuntimeState | undefined;
    const targets = new Set<BrowserWindow>();
    const mainWin = deps.getMainWindow();
    if (mainWin) targets.add(mainWin);
    for (const win of deps.getReminderBroadcastWindows()) {
      targets.add(win);
    }
    const getState = () => (state ??= getRuntimeState());
    for (const win of targets) {
      if (!countdownOnly || win.isVisible()) {
        win.webContents.send('state:update', getState());
      }
    }
    deps.pushPetState(countdownOnly, getState);
    if (!countdownOnly) deps.updateTrayMenu();
  }

  return {
    getRuntimeState,
    broadcastState,
  };
}
