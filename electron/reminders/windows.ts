import { BrowserWindow, screen } from 'electron';
import { avoidToastOverlap, PetRect } from '../../shared/pet';
import { AppSettings } from '../../shared/types';

export interface ReminderWindowsDeps {
  getSettings: () => AppSettings;
  getRendererUrl: (hash: string) => string;
  getPreloadPath: () => string;
  isQuitting: () => boolean;
  isOverlayActive: () => boolean;
  isOverlayStrictMode: () => boolean;
  getVisiblePetRectOnDisplay: (display: Electron.Display) => PetRect | null;
  onToastReady: () => void;
  onOverlayReady: () => void;
  onOverlayVisibilityChanged: () => void;
  onOverlayAbandoned: () => void;
  broadcastState: (countdownOnly?: boolean) => void;
}

export interface ReminderWindowsController {
  isToastReady(): boolean;
  presentToast(): void;
  revealToastWindow(): boolean;
  hideToastWindow(): void;
  keepToastOnScreen(): void;
  isToastWebContents(sender: Electron.WebContents): boolean;

  prepareOverlay(strictMode: boolean): void;
  isControlOverlayReady(): boolean;
  showOverlayWindows(): boolean;
  hideAllOverlayWindows(): void;
  syncOverlayDisplays(strictMode: boolean): void;
  isControlOverlayWebContents(sender: Electron.WebContents): boolean;

  getBroadcastWindows(): BrowserWindow[];
}

const TOAST_WIDTH = 430;
const TOAST_HEIGHT = 264;

export function createReminderWindows(deps: ReminderWindowsDeps): ReminderWindowsController {
  let toastWindow: BrowserWindow | null = null;
  let toastReady = false;
  let toastScreen: number | undefined;

  let overlayWindow: BrowserWindow | null = null;
  const overlayWindows = new Map<number, BrowserWindow>();
  const overlayReadyIds = new Set<number>();
  let primaryOverlayDisplayId: number | null = null;
  let overlayReady = false;

  function toastPosition(display: Electron.Display) {
    const { width, height, x, y } = display.workArea;
    const base = {
      x: x + Math.max(0, width - TOAST_WIDTH - 18),
      y: y + Math.max(0, height - TOAST_HEIGHT - 16),
    };
    return avoidToastOverlap(
      base,
      { width: TOAST_WIDTH, height: TOAST_HEIGHT },
      deps.getVisiblePetRectOnDisplay(display),
      display.workArea
    );
  }

  function targetDisplay(): Electron.Display {
    const settings = deps.getSettings();
    if (settings.toastPlacement === 'cursor') {
      try {
        return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      } catch {
        // The cursor's display may have been unplugged during the query.
      }
    } else if (settings.toastPlacement === 'display' && settings.toastDisplayId !== null) {
      const matched = screen.getAllDisplays().find((d) => d.id === settings.toastDisplayId);
      if (matched) return matched;
    }
    return screen.getPrimaryDisplay();
  }

  function keepToastOnScreen(): void {
    if (!toastWindow || toastWindow.isDestroyed() || !toastWindow.isVisible()) return;
    const display =
      screen.getAllDisplays().find((d) => d.id === toastScreen) ?? screen.getPrimaryDisplay();
    const area = display.workArea;
    const bounds = toastWindow.getBounds();
    if (
      display.id === toastScreen &&
      bounds.x >= area.x &&
      bounds.y >= area.y &&
      bounds.x + bounds.width <= area.x + area.width &&
      bounds.y + bounds.height <= area.y + area.height
    ) {
      return;
    }
    const { x, y } = toastPosition(display);
    toastScreen = display.id;
    toastWindow.setPosition(x, y);
  }

  function isToastReady(): boolean {
    return Boolean(toastReady && toastWindow && !toastWindow.isDestroyed());
  }

  function revealToastWindow(): boolean {
    if (!toastReady || !toastWindow || toastWindow.isDestroyed()) return false;
    const display = targetDisplay();
    const { x, y } = toastPosition(display);
    toastScreen = display.id;
    toastWindow.setPosition(x, y);
    toastWindow.setAlwaysOnTop(true, 'floating');
    toastWindow.showInactive();
    toastWindow.moveTop();
    return true;
  }

  function presentToast(): void {
    if (!toastWindow || toastWindow.isDestroyed()) {
      toastReady = false;
      const win = new BrowserWindow({
        width: TOAST_WIDTH,
        height: TOAST_HEIGHT,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: true,
        show: false,
        hasShadow: false,
        webPreferences: {
          preload: deps.getPreloadPath(),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      toastWindow = win;
      win.once('ready-to-show', () => {
        if (toastWindow !== win) return;
        toastReady = true;
        deps.onToastReady();
      });
      win.on('closed', () => {
        if (toastWindow === win) {
          toastWindow = null;
          toastReady = false;
        }
      });
      win.loadURL(deps.getRendererUrl('toast'));
    } else {
      deps.onToastReady();
    }
  }

  function hideToastWindow(): void {
    if (toastWindow && !toastWindow.isDestroyed()) {
      toastWindow.hide();
    }
  }

  function isToastWebContents(sender: Electron.WebContents): boolean {
    return Boolean(toastWindow && !toastWindow.isDestroyed() && sender === toastWindow.webContents);
  }

  function getControlOverlayWindow(): BrowserWindow | null {
    if (primaryOverlayDisplayId !== null) {
      const win = overlayWindows.get(primaryOverlayDisplayId);
      if (win && !win.isDestroyed()) return win;
    }
    return overlayWindow && !overlayWindow.isDestroyed() ? overlayWindow : null;
  }

  function getTargetOverlayDisplays(): Electron.Display[] {
    const primary = screen.getPrimaryDisplay();
    if (deps.getSettings().overlayScope !== 'all') return [primary];
    const all = screen.getAllDisplays();
    return all.length > 0 ? all : [primary];
  }

  function migrateOverlayControl(newDisplayId: number): void {
    primaryOverlayDisplayId = newDisplayId;
    const win = overlayWindows.get(newDisplayId);
    if (!win || win.isDestroyed()) return;
    overlayWindow = win;
    overlayReady = overlayReadyIds.has(newDisplayId);
    win.loadURL(deps.getRendererUrl('overlay'));
    win.focus();
    deps.broadcastState();
  }

  function ensureOverlayWindowForDisplay(
    display: Electron.Display,
    isControl: boolean,
    strictMode: boolean
  ): BrowserWindow {
    const { x, y, width, height } = display.bounds ?? display.workArea;
    const hash = isControl ? 'overlay' : 'overlay-mirror';
    let win = overlayWindows.get(display.id);
    if (!win || win.isDestroyed()) {
      win = new BrowserWindow({
        x,
        y,
        width,
        height,
        frame: false,
        transparent: true,
        resizable: false,
        movable: false,
        fullscreen: true,
        alwaysOnTop: true,
        skipTaskbar: true,
        closable: !strictMode,
        show: false,
        webPreferences: {
          preload: deps.getPreloadPath(),
          contextIsolation: true,
          nodeIntegration: false,
        },
      });
      const createdWin = win;
      const displayId = display.id;
      overlayReadyIds.delete(displayId);
      overlayWindows.set(displayId, createdWin);
      if (isControl) {
        overlayWindow = createdWin;
        overlayReady = false;
      }
      createdWin.once('ready-to-show', () => {
        if (overlayWindows.get(displayId) !== createdWin) return;
        overlayReadyIds.add(displayId);
        if (primaryOverlayDisplayId === displayId) overlayReady = true;
        deps.onOverlayReady();
      });
      createdWin.loadURL(deps.getRendererUrl(hash));
      createdWin.on('close', (e) => {
        if (deps.isOverlayActive() && deps.isOverlayStrictMode() && !deps.isQuitting()) {
          e.preventDefault();
        }
      });
      createdWin.on('closed', () => {
        if (overlayWindows.get(displayId) === createdWin) {
          overlayWindows.delete(displayId);
          overlayReadyIds.delete(displayId);
        }
        if (overlayWindow === createdWin) {
          overlayWindow = null;
          overlayReady = false;
        }
        if (!deps.isQuitting() && deps.isOverlayActive() && primaryOverlayDisplayId === displayId) {
          const remaining = Array.from(overlayWindows.keys());
          if (remaining.length > 0) {
            migrateOverlayControl(remaining[0]);
          } else {
            deps.onOverlayAbandoned();
          }
        }
      });
    } else {
      win.setBounds({ x, y, width, height });
      win.setClosable(!strictMode);
      win.setFullScreen(true);
      if (isControl) {
        overlayWindow = win;
        overlayReady = overlayReadyIds.has(display.id);
      }
    }
    return win;
  }

  function prepareOverlay(strictMode: boolean): void {
    const displays = getTargetOverlayDisplays();
    const primary = screen.getPrimaryDisplay();
    const controlDisplay = displays.find((d) => d.id === primary.id) ?? displays[0];
    primaryOverlayDisplayId = controlDisplay.id;

    // Hide any leftover windows not in current display set
    const wantedIds = new Set(displays.map((d) => d.id));
    for (const [id, win] of overlayWindows.entries()) {
      if (!wantedIds.has(id) && !win.isDestroyed()) {
        win.setClosable(true);
        win.setFullScreen(false);
        win.hide();
      }
    }

    for (const d of displays) {
      ensureOverlayWindowForDisplay(d, d.id === controlDisplay.id, strictMode);
    }
    deps.onOverlayReady();
  }

  function isControlOverlayReady(): boolean {
    return Boolean(getControlOverlayWindow() && overlayReady);
  }

  function showOverlayWindows(): boolean {
    const control = getControlOverlayWindow();
    if (!control || !overlayReady) return false;
    for (const [id, win] of overlayWindows.entries()) {
      if (win.isDestroyed() || !overlayReadyIds.has(id)) continue;
      win.setAlwaysOnTop(true, 'screen-saver');
      win.show();
    }
    deps.onOverlayVisibilityChanged();
    control.focus();
    return true;
  }

  function hideAllOverlayWindows(): void {
    primaryOverlayDisplayId = null;
    for (const win of overlayWindows.values()) {
      if (!win.isDestroyed()) {
        win.setClosable(true);
        win.setFullScreen(false);
        win.hide();
      }
    }
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.setClosable(true);
      overlayWindow.setFullScreen(false);
      overlayWindow.hide();
    }
    deps.onOverlayVisibilityChanged();
  }

  function syncOverlayDisplays(strictMode: boolean): void {
    const displays = getTargetOverlayDisplays();
    const activeIds = new Set(displays.map((d) => d.id));

    // Remove windows for disconnected displays
    for (const [id, win] of Array.from(overlayWindows.entries())) {
      if (!activeIds.has(id)) {
        overlayWindows.delete(id);
        overlayReadyIds.delete(id);
        if (overlayWindow === win) {
          overlayWindow = null;
          overlayReady = false;
        }
        if (!win.isDestroyed()) {
          win.setClosable(true);
          win.setFullScreen(false);
          win.hide();
        }
      }
    }

    // Ensure control display exists
    const primaryId = screen.getPrimaryDisplay().id;
    if (primaryOverlayDisplayId === null || !activeIds.has(primaryOverlayDisplayId)) {
      primaryOverlayDisplayId = activeIds.has(primaryId) ? primaryId : displays[0].id;
    }

    for (const d of displays) {
      const isControl = d.id === primaryOverlayDisplayId;
      ensureOverlayWindowForDisplay(d, isControl, strictMode);
    }
    const controlWin = getControlOverlayWindow();
    if (controlWin && overlayReadyIds.has(primaryOverlayDisplayId)) {
      controlWin.loadURL(deps.getRendererUrl('overlay'));
    }
    deps.onOverlayReady();
  }

  function isControlOverlayWebContents(sender: Electron.WebContents): boolean {
    const control = getControlOverlayWindow();
    return Boolean(control && sender === control.webContents);
  }

  function getBroadcastWindows(): BrowserWindow[] {
    const set = new Set<BrowserWindow>();
    if (toastWindow && !toastWindow.isDestroyed()) set.add(toastWindow);
    if (overlayWindow && !overlayWindow.isDestroyed()) set.add(overlayWindow);
    for (const win of overlayWindows.values()) {
      if (!win.isDestroyed()) set.add(win);
    }
    return Array.from(set);
  }

  return {
    isToastReady,
    presentToast,
    revealToastWindow,
    hideToastWindow,
    keepToastOnScreen,
    isToastWebContents,
    prepareOverlay,
    isControlOverlayReady,
    showOverlayWindows,
    hideAllOverlayWindows,
    syncOverlayDisplays,
    isControlOverlayWebContents,
    getBroadcastWindows,
  };
}
