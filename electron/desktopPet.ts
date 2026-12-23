import {
  BrowserWindow,
  ipcMain,
  Menu,
  MenuItemConstructorOptions,
  screen,
} from 'electron';
import { CHARACTERS } from '../shared/characters';
import {
  clampAndSnapPetPosition,
  clampPetPosition,
  computeDefaultPetPosition,
  PET_SIZE_SPECS,
  PetRect,
  reanchorPetForSizeChange,
  resolvePetQuickActions,
} from '../shared/pet';
import { PetSettings, PetSize, RuntimeState } from '../shared/types';
import { LocalStore } from './store';

export interface PetCountdownSignature {
  celebrating: boolean;
  urgentKey: string;
}

export interface DesktopPetDeps {
  getStore: () => LocalStore;
  getRendererUrl: (hash: string) => string;
  getPreloadPath: () => string;
  getRuntimeState: () => RuntimeState;
  getCountdownSignature: () => PetCountdownSignature;
  isOverlayActive: () => boolean;
  isMainWebContents: (sender: Electron.WebContents) => boolean;
  broadcastState: (countdownOnly?: boolean) => void;
  showMainWindow: () => void;
  checkInEvent: (eventId: string, allowGoalToast?: boolean) => void;
  startTimedEvent: (eventId: string) => void;
}

export interface DesktopPetController {
  registerIpcHandlers(): void;
  syncVisibility(): void;
  keepOnScreen(forceDefault?: boolean): void;
  getVisibleRectOnDisplay(display: Electron.Display): PetRect | null;
  isPetWebContents(sender: Electron.WebContents): boolean;
  prepareSettingsUpdate(prevPet: PetSettings, patch: Partial<PetSettings>): PetSettings;
  applySettingsChange(prevPet: PetSettings, nextPet: PetSettings): void;
  updateSettings(patch: Partial<PetSettings>): RuntimeState;
  pushState(countdownOnly: boolean, getState: () => RuntimeState): void;
  dispose(): void;
}

interface PetDragAnchor {
  offsetX: number;
  offsetY: number;
  lastCursor: Electron.Point;
}

function isPetSize(value: unknown): value is PetSize {
  return value === 'sm' || value === 'md' || value === 'lg';
}

function isSamePetPosition(
  a: PetSettings['position'] | undefined,
  b: PetSettings['position'] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.displayId === b.displayId;
}

export function createDesktopPet(deps: DesktopPetDeps): DesktopPetController {
  let petWindow: BrowserWindow | null = null;
  let petReady = false;
  let petDragAnchor: PetDragAnchor | null = null;
  let lastPetUrgentKey = '';
  let lastPetCelebrating = false;
  let ipcRegistered = false;

  function getActiveWindow(): BrowserWindow | null {
    return petWindow && !petWindow.isDestroyed() ? petWindow : null;
  }

  function isPetWebContents(sender: Electron.WebContents): boolean {
    const win = getActiveWindow();
    return Boolean(win && sender === win.webContents);
  }

  function resolveDisplayAndBounds(pet: PetSettings = deps.getStore().getSettings().pet) {
    const spec = PET_SIZE_SPECS[pet.size];
    const allDisplays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const pos = pet.position;
    if (pos) {
      const matched = allDisplays.find((d) => d.id === pos.displayId);
      if (matched) {
        const clamped = clampPetPosition(pos, pet.size, matched.workArea);
        return {
          display: matched,
          x: clamped.x,
          y: clamped.y,
          width: spec.width,
          height: spec.height,
        };
      }
    }
    const fallback = computeDefaultPetPosition(pet.size, primary.workArea);
    return {
      display: primary,
      x: fallback.x,
      y: fallback.y,
      width: spec.width,
      height: spec.height,
    };
  }

  function getVisibleRectOnDisplay(display: Electron.Display): PetRect | null {
    const win = getActiveWindow();
    if (!win || !win.isVisible()) return null;
    const b = win.getBounds();
    const area = display.workArea;
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    if (cx < area.x || cx > area.x + area.width || cy < area.y || cy > area.y + area.height) {
      return null;
    }
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }

  function keepOnScreen(forceDefault = false): void {
    const win = getActiveWindow();
    if (!win) return;
    const pet = deps.getStore().getSettings().pet;
    const target = forceDefault
      ? resolveDisplayAndBounds({ ...pet, position: null })
      : resolveDisplayAndBounds(pet);
    win.setBounds({
      x: target.x,
      y: target.y,
      width: target.width,
      height: target.height,
    });
  }

  function destroyWindow(): void {
    petDragAnchor = null;
    petReady = false;
    if (petWindow && !petWindow.isDestroyed()) {
      const win = petWindow;
      petWindow = null;
      win.destroy();
    } else {
      petWindow = null;
    }
  }

  function ensureWindow(): void {
    if (getActiveWindow()) return;
    const pet = deps.getStore().getSettings().pet;
    const bounds = resolveDisplayAndBounds(pet);
    petReady = false;
    const win = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: pet.alwaysOnTop,
      show: false,
      webPreferences: {
        preload: deps.getPreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    petWindow = win;
    win.setIgnoreMouseEvents(true, { forward: true });
    win.once('ready-to-show', () => {
      if (petWindow !== win) return;
      petReady = true;
      syncVisibility();
    });
    win.on('closed', () => {
      if (petWindow === win) {
        petWindow = null;
        petReady = false;
        petDragAnchor = null;
      }
    });
    win.loadURL(deps.getRendererUrl('pet'));
  }

  function syncVisibility(): void {
    const pet = deps.getStore().getSettings().pet;
    if (!pet.enabled) {
      destroyWindow();
      return;
    }
    ensureWindow();
    const win = getActiveWindow();
    if (!win || !petReady) return;
    if (deps.isOverlayActive()) {
      petDragAnchor = null;
      if (win.isVisible()) win.hide();
      return;
    }
    win.setAlwaysOnTop(pet.alwaysOnTop, 'floating');
    if (!win.isVisible()) {
      keepOnScreen();
      win.showInactive();
      const sig = deps.getCountdownSignature();
      lastPetCelebrating = sig.celebrating;
      lastPetUrgentKey = sig.urgentKey;
      win.webContents.send('state:update', deps.getRuntimeState());
    }
  }

  function prepareSettingsUpdate(prevPet: PetSettings, patch: Partial<PetSettings>): PetSettings {
    const nextPet: PetSettings = { ...prevPet, ...patch };
    const positionUnchanged =
      patch.position === undefined || isSamePetPosition(patch.position, prevPet.position);
    const win = getActiveWindow();
    if (isPetSize(patch.size) && patch.size !== prevPet.size && positionUnchanged && win) {
      const b = win.getBounds();
      const display = screen.getDisplayNearestPoint({
        x: b.x + b.width / 2,
        y: b.y + b.height / 2,
      });
      const reanchored = reanchorPetForSizeChange(
        { x: b.x, y: b.y },
        prevPet.size,
        patch.size,
        display.workArea
      );
      nextPet.position = {
        x: reanchored.x,
        y: reanchored.y,
        displayId: display.id,
      };
    }
    return nextPet;
  }

  function applySettingsChange(prevPet: PetSettings, nextPet: PetSettings): void {
    if (!nextPet.enabled) {
      destroyWindow();
      return;
    }
    if (!prevPet.enabled && nextPet.enabled) {
      ensureWindow();
      syncVisibility();
      return;
    }
    const win = getActiveWindow();
    if (win) {
      if (prevPet.size !== nextPet.size) {
        const spec = PET_SIZE_SPECS[nextPet.size];
        const bounds = resolveDisplayAndBounds(nextPet);
        win.setBounds({
          x: bounds.x,
          y: bounds.y,
          width: spec.width,
          height: spec.height,
        });
      } else if (nextPet.position === null && prevPet.position !== null) {
        keepOnScreen(true);
      }
      if (prevPet.alwaysOnTop !== nextPet.alwaysOnTop) {
        win.setAlwaysOnTop(nextPet.alwaysOnTop, 'floating');
      }
    }
    syncVisibility();
  }

  function updateSettings(patch: Partial<PetSettings>): RuntimeState {
    const store = deps.getStore();
    const prevPet = store.getSettings().pet;
    const adjustedPet = prepareSettingsUpdate(prevPet, patch);
    const next = store.updateSettings({ pet: adjustedPet });
    applySettingsChange(prevPet, next.pet);
    deps.broadcastState();
    return deps.getRuntimeState();
  }

  function pushState(countdownOnly: boolean, getState: () => RuntimeState): void {
    const win = getActiveWindow();
    if (!win) return;
    if (!countdownOnly) {
      const sig = deps.getCountdownSignature();
      lastPetCelebrating = sig.celebrating;
      lastPetUrgentKey = sig.urgentKey;
      win.webContents.send('state:update', getState());
      return;
    }
    if (!win.isVisible()) return;
    const sig = deps.getCountdownSignature();
    if (sig.celebrating !== lastPetCelebrating || sig.urgentKey !== lastPetUrgentKey) {
      lastPetCelebrating = sig.celebrating;
      lastPetUrgentKey = sig.urgentKey;
      win.webContents.send('state:update', getState());
    }
  }

  function showContextMenu(): void {
    const store = deps.getStore();
    const state = deps.getRuntimeState();
    const pet = state.settings.pet;
    const { checkInEvent, timedEvent } = resolvePetQuickActions(state);
    const quickItems: MenuItemConstructorOptions[] = [];

    if (checkInEvent) {
      const todayCnt = store.getTodayEventCount(checkInEvent.id);
      const goal = store.getEffectiveDailyGoal(checkInEvent);
      const goalPart = goal > 0 ? ` (${todayCnt}/${goal}${checkInEvent.completion.unit})` : '';
      quickItems.push({
        label: `${checkInEvent.name}${goalPart} · ${checkInEvent.completion.actionLabel}`,
        click: () => deps.checkInEvent(checkInEvent.id, true),
      });
    }
    if (timedEvent) {
      quickItems.push({
        label: `${timedEvent.name} · ${timedEvent.completion.actionLabel}`,
        click: () => deps.startTimedEvent(timedEvent.id),
      });
    }

    const customChars = store.getCustomCharacters();
    const characterItems: MenuItemConstructorOptions[] = [
      {
        label: '跟随今日焦点事件',
        type: 'radio',
        checked: pet.characterId === 'follow-focus',
        click: () => updateSettings({ characterId: 'follow-focus' }),
      },
      { type: 'separator' },
      ...CHARACTERS.map((c) => ({
        label: c.zhName,
        type: 'radio' as const,
        checked: pet.characterId === c.id,
        click: () => updateSettings({ characterId: c.id }),
      })),
      ...(customChars.length > 0
        ? [
            { type: 'separator' as const },
            ...customChars.map((c) => ({
              label: `${c.zhName}（自定义）`,
              type: 'radio' as const,
              checked: pet.characterId === c.id,
              click: () => updateSettings({ characterId: c.id }),
            })),
          ]
        : []),
    ];

    const sizeItems: MenuItemConstructorOptions[] = (['sm', 'md', 'lg'] as PetSize[]).map((sz) => ({
      label: PET_SIZE_SPECS[sz].label,
      type: 'radio',
      checked: pet.size === sz,
      click: () => updateSettings({ size: sz }),
    }));

    const template: MenuItemConstructorOptions[] = [
      ...quickItems,
      ...(quickItems.length > 0 ? [{ type: 'separator' as const }] : []),
      { label: '切换桌宠角色', submenu: characterItems },
      { label: '桌宠尺寸', submenu: sizeItems },
      {
        label: '窗口置顶',
        type: 'checkbox',
        checked: pet.alwaysOnTop,
        click: () => updateSettings({ alwaysOnTop: !pet.alwaysOnTop }),
      },
      {
        label: '重置桌宠位置',
        click: () => updateSettings({ position: null }),
      },
      { type: 'separator' },
      { label: '打开主界面', click: () => deps.showMainWindow() },
      { label: '隐藏轻桌宠', click: () => updateSettings({ enabled: false }) },
    ];

    const menu = Menu.buildFromTemplate(template);
    const win = getActiveWindow();
    menu.popup({ window: win ?? undefined });
  }

  function registerIpcHandlers(): void {
    if (ipcRegistered) return;
    ipcRegistered = true;

    ipcMain.on('pet:set-ignore-mouse', (e, ignore: unknown) => {
      if (!isPetWebContents(e.sender)) return;
      const win = getActiveWindow();
      if (!win) return;
      if (Boolean(ignore)) {
        win.setIgnoreMouseEvents(true, { forward: true });
      } else {
        win.setIgnoreMouseEvents(false);
      }
    });

    ipcMain.on('pet:drag-start', (e) => {
      if (!isPetWebContents(e.sender)) return;
      const win = getActiveWindow();
      if (!win) return;
      const cursor = screen.getCursorScreenPoint();
      const [wx, wy] = win.getPosition();
      petDragAnchor = { offsetX: cursor.x - wx, offsetY: cursor.y - wy, lastCursor: cursor };
    });

    ipcMain.on('pet:drag-move', (e) => {
      if (!isPetWebContents(e.sender) || !petDragAnchor) return;
      const win = getActiveWindow();
      if (!win) return;
      const cursor = screen.getCursorScreenPoint();
      const { offsetX, offsetY, lastCursor } = petDragAnchor;
      // Window movement can generate another pointer notification even when the cursor stays still.
      if (cursor.x === lastCursor.x && cursor.y === lastCursor.y) return;
      petDragAnchor.lastCursor = cursor;
      win.setPosition(Math.round(cursor.x - offsetX), Math.round(cursor.y - offsetY));
    });

    ipcMain.handle('pet:drag-end', (e) => {
      if (!isPetWebContents(e.sender)) {
        return deps.getRuntimeState();
      }
      const win = getActiveWindow();
      if (!win) {
        return deps.getRuntimeState();
      }
      petDragAnchor = null;
      const b = win.getBounds();
      const display = screen.getDisplayNearestPoint({
        x: b.x + b.width / 2,
        y: b.y + b.height / 2,
      });
      const store = deps.getStore();
      const pet = store.getSettings().pet;
      const snapped = clampAndSnapPetPosition({ x: b.x, y: b.y }, pet.size, display.workArea);
      if (snapped.x !== b.x || snapped.y !== b.y) {
        win.setPosition(snapped.x, snapped.y);
      }
      store.updateSettings({
        pet: { ...pet, position: { x: snapped.x, y: snapped.y, displayId: display.id } },
      });
      deps.broadcastState();
      return deps.getRuntimeState();
    });

    ipcMain.handle('pet:context-menu', (e) => {
      if (!isPetWebContents(e.sender)) return;
      showContextMenu();
    });

    ipcMain.handle('pet:open-main', (e) => {
      if (!isPetWebContents(e.sender)) return;
      deps.showMainWindow();
    });

    ipcMain.handle('pet:reset-position', (e) => {
      if (!deps.isMainWebContents(e.sender) && !isPetWebContents(e.sender)) {
        return deps.getRuntimeState();
      }
      return updateSettings({ position: null });
    });
  }

  return {
    registerIpcHandlers,
    syncVisibility,
    keepOnScreen,
    getVisibleRectOnDisplay,
    isPetWebContents,
    prepareSettingsUpdate,
    applySettingsChange,
    updateSettings,
    pushState,
    dispose: destroyWindow,
  };
}
