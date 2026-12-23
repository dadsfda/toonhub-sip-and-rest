// Run after npm run build. Exercise the bundled main process with a virtual clock,
// in-memory disk and stub windows. No running Electron instance is contacted.
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const bundle = fs.readFileSync(path.join(__dirname, '../dist-electron/main.cjs'), 'utf8');
const water = 'builtin-water';
const rest = 'builtin-break';

function session(options = {}) {
  let tick, disk, escape, failWrite = false;
  let now = options.now ?? new Date(2026, 11, 21, 9, 0).getTime();
  const { EventEmitter } = require('node:events');
  const powerMonitor = new EventEmitter();
  const screen = new EventEmitter();
  const primary = { id: 1, bounds: {}, workArea: { x: 0, y: 0, width: 1920, height: 1040 } };
  const view = {
    menuBuilds: 0,
    messages: 0,
    petMessages: 0,
    petShows: 0,
    petDestroys: 0,
    petPositionUpdates: 0,
    contextMenuPopups: 0,
    lastPopupMenu: null,
    overlayShows: 0,
    primary,
    cursor: primary,
    cursorPoint: { x: 5, y: 6 },
    displays: [primary],
    visible: false,
    reveals: 0,
  };
  screen.getPrimaryDisplay = () => primary;
  screen.getAllDisplays = () => view.displays;
  screen.getCursorScreenPoint = () => view.cursorPoint;
  screen.getDisplayNearestPoint = () => view.cursor;
  const input = { seconds: 0, reads: 0 };
  powerMonitor.getSystemIdleTime = () => {
    input.reads++;
    return input.seconds;
  };
  let menu, ready, error;
  const files = options.files ?? new Map();
  const appData = path.resolve('/test');
  const paths = { appData, userData: options.userDataDir ?? path.join(appData, 'toonhub-sip-and-rest') };
  let filename;
  const windows = {}, handlers = {}, listeners = {}, timers = [];
  const overlayList = [];
  let petWin = null;
  let dndResponder = null;
  let dndSpawns = 0;
  let dndKilled = false;
  const noop = () => {};
  class Window {
    constructor(config) {
      this.isToast = config.width === 430;
      this.isOverlay = Boolean(config.fullscreen);
      this.isPet = config.focusable === false && config.transparent === true;
      this.visible = false;
      this.destroyed = false;
      this.url = '';
      this.alwaysOnTop = Boolean(config.alwaysOnTop);
      this.ignoreMouse = null;
      this.bounds = {
        x: config.x ?? 0,
        y: config.y ?? 0,
        width: config.width ?? 0,
        height: config.height ?? 0,
      };
      this.webContents = {
        send: () => {
          view.messages++;
          if (this.isPet) view.petMessages++;
        },
      };
      if (this.isOverlay) overlayList.push(this);
      if (this.isPet) petWin = this;
    }
    loadURL(url) {
      this.url = url;
      const hash = url.split('#')[1];
      windows[hash] = this.webContents;
      if (hash === 'pet') {
        this.isPet = true;
        petWin = this;
      }
    }
    once(_, cb) {
      if (
        (options.deferToast && this.isToast) ||
        (options.deferOverlay && this.isOverlay) ||
        (options.deferPet && this.isPet)
      ) {
        ready = cb;
      } else {
        cb();
      }
    }
    setPosition(x, y) {
      if (this.isPet) view.petPositionUpdates++;
      this.bounds = { ...this.bounds, x, y };
      if (this.isToast) view.bounds = { x, y, width: 430, height: 264 };
    }
    getPosition() { return [this.bounds.x, this.bounds.y]; }
    setBounds(b) { this.bounds = { ...this.bounds, ...b }; }
    getBounds() { return this.isToast ? view.bounds : { ...this.bounds }; }
    isVisible() {
      if (this.isPet) return this.visible && !this.destroyed;
      return this.isToast ? view.visible : this.isOverlay ? this.visible : !options.hidden;
    }
    show() {
      this.visible = true;
      if (this.isOverlay) view.overlayShows++;
    }
    showInactive() {
      if (this.isPet) {
        this.visible = true;
        view.petShows++;
      } else {
        view.visible = true;
        view.reveals++;
      }
    }
    hide() {
      this.visible = false;
      if (this.webContents === windows.toast) view.visible = false;
    }
    destroy() {
      this.destroyed = true;
      this.visible = false;
      if (this.isPet) view.petDestroys++;
    }
    isDestroyed() { return this.destroyed; }
    setAlwaysOnTop(flag) { this.alwaysOnTop = Boolean(flag); }
    setIgnoreMouseEvents(ignore, opts) { this.ignoreMouse = { ignore: Boolean(ignore), forward: Boolean(opts?.forward) }; }
  }
  for (const method of ['on', 'focus', 'moveTop',
    'setFullScreen', 'setClosable']) Window.prototype[method] = noop;
  const electron = {
    app: {
      quit: noop, on: noop, getVersion: () => 'test',
      isPackaged: options.packaged ?? false,
      commandLine: { hasSwitch: key => key === 'user-data-dir' && Boolean(options.userDataDir) },
      getPath: name => paths[name],
      setPath: (name, value) => { paths[name] = value; },
      requestSingleInstanceLock: () => {
        filename = path.join(paths.userData, 'sip-and-rest-data.json');
        if (options.seed !== undefined) files.set(filename, options.seed);
        return true;
      },
      whenReady: () => ({ then: cb => cb() }),
    },
    BrowserWindow: Window,
    ipcMain: {
      handle: (key, cb) => { handlers[key] = cb; },
      on: (key, cb) => { listeners[key] = cb; },
    },
    globalShortcut: { register: (key, cb) => { escape = cb; } },
    protocol: { registerSchemesAsPrivileged: noop, handle: noop },
    Tray: class { on() {} setToolTip() {} setContextMenu() {} },
    nativeImage: {
      createFromDataURL: noop,
      createFromBuffer: buf => ({
        isEmpty: () => buf.length < 10,
        getSize: () => ({ width: 512, height: 512 }),
        resize: () => ({ toPNG: () => buf }),
      }),
    },
    Menu: {
      buildFromTemplate: items => {
        menu = items;
        view.menuBuilds++;
        return {
          popup: () => {
            view.contextMenuPopups++;
            view.lastPopupMenu = items;
          },
        };
      },
    },
    screen, powerMonitor, dialog: { showErrorBox: (_, message) => { error = message; } },
  };
  const dndState = { code: 0, fail: false };
  const fakeChild = {
    killed: false,
    stdout: new EventEmitter(),
    stdin: {
      write() {
        if (dndState.fail) throw new Error('dnd write fail');
        if (dndResponder) dndResponder(dndState.code);
      },
      end() {},
    },
    on() {},
    kill() { this.killed = true; dndKilled = true; },
  };
  fakeChild.stdout.setEncoding = noop;
  dndResponder = code => fakeChild.stdout.emit('data', `${code}\n`);
  const modules = {
    electron, 'electron-updater': { autoUpdater: { on: noop } },
    'node:child_process': {
      spawn: () => {
        dndSpawns++;
        dndKilled = false;
        fakeChild.killed = false;
        return fakeChild;
      },
    },
    'node:fs': {
      existsSync: key => files.has(key) || Array.from(files.keys()).some(k => k.startsWith(key + path.sep)),
      mkdirSync: noop,
      readdirSync: dir => {
        const prefix = dir.endsWith(path.sep) ? dir : dir + path.sep;
        return Array.from(files.keys())
          .filter(k => k.startsWith(prefix) && !k.slice(prefix.length).includes(path.sep))
          .map(k => k.slice(prefix.length));
      },
      statSync: key => ({
        isFile: () => files.has(key),
        size: files.has(key) ? (Buffer.isBuffer(files.get(key)) ? files.get(key).length : Buffer.byteLength(files.get(key))) : 0,
        mtimeMs: files.has(key) ? (options.mtimes?.get(key) ?? now) : 0,
      }),
      readFileSync: key => files.get(key),
      unlinkSync: key => files.delete(key),
      rmSync: dir => {
        for (const key of Array.from(files.keys())) {
          if (key === dir || key.startsWith(dir + path.sep)) files.delete(key);
        }
      },
      writeFileSync(key, data, flags) {
        if (failWrite || (options.failure && key.endsWith(options.failure))) throw new Error('test disk full');
        if (flags?.flag === 'wx' && files.has(key)) throw new Error('already exists');
        files.set(key, data);
        if (key === filename) disk = JSON.parse(data);
      },
      renameSync(from, to) {
        if (options.failure === 'rename') throw new Error('cannot replace');
        files.set(to, files.get(from));
        files.delete(from);
        disk = JSON.parse(files.get(to));
      },
    },
    'node:crypto': require('node:crypto'), 'node:path': path,
  };
  vm.runInNewContext(bundle, {
    __dirname, Buffer, URL, Response: class { constructor(b, i) { this.b = b; this.i = i; } },
    console: { ...console, error: (...args) => { if (!failWrite) console.error(...args); }, warn: noop },
    process: { env: {}, argv: [], platform: 'win32' }, require: id => modules[id],
    Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [now])); }
      static now() { return now; }
    },
    setInterval: cb => {
      if (!tick) tick = cb;
      else timers.push({ repeat: cb });
      return timers.length;
    },
    clearInterval: noop,
    setTimeout: cb => timers.push(cb),
  });
  const call = (key, ...args) => handlers[key]({ sender: windows.main }, ...args);
  const state = () => call('state:get');
  const act = (payload, action) => handlers['reminder:action'](
    { sender: payload.active ? windows.overlay : windows.toast }, payload.displayId, action);
  const advance = seconds => {
    for (let i = 0; i < seconds; i++) {
      now += 1000;
      const runNow = [];
      for (const t of timers.splice(0)) {
        if (typeof t === 'function') runNow.push(t);
        else timers.push(t);
      }
      runNow.forEach(cb => cb());
      tick();
    }
  };
  const pollDnd = () => timers.filter(t => typeof t === 'object' && t.repeat).forEach(t => t.repeat());
  const configure = (strictMode = false) => call('event:update', rest, {
    schedule: { type: 'interval', intervalMin: 5 },
    presentation: { style: 'overlay', strictMode, snoozeMinutes: 1 },
  });
  function choose(label) {
    const item = menu.flatMap(entry => entry.submenu ?? [entry]).find(e => e.label?.startsWith(label));
    assert.ok(item, label);
    item.click();
  }
  return {
    call, state, advance, act, configure, escape, fail: flag => { failWrite = flag; }, disk: () => disk,
    choose, input, view, files, filename, error, screen, ready: () => ready(),
    signal: name => powerMonitor.emit(name), jump: seconds => { now += seconds * 1000; },
    dnd: dndState, pollDnd, dndStats: () => ({ spawns: dndSpawns, killed: dndKilled }),
    overlays: () => overlayList,
    pet: () => petWin,
    petCall: (key, ...args) => handlers[key]({ sender: windows.pet }, ...args),
    petSend: (key, ...args) => listeners[key]({ sender: windows.pet }, ...args),
    callAs: (sender, key, ...args) => handlers[key]({ sender }, ...args),
    sendAs: (sender, key, ...args) => listeners[key]({ sender }, ...args),
    takeReady: () => {
      const cb = ready;
      ready = null;
      return cb;
    },
    mirrorAct: (payload, action) => handlers['reminder:action']({ sender: windows['overlay-mirror'] }, payload.displayId, action),
  };
}

test('30 秒预告只推迟一次，旧操作失效，严格模式保留紧急退出', () => {
  const { configure, advance, state, act, escape, disk } = session();
  configure(true);
  advance(269);
  assert.equal(state().preview, null);
  advance(1);
  const first = state().preview;
  assert.equal(first.seconds, 30);
  assert.equal(state().activeToast, null);
  assert.ok(act(first, 'snooze'));
  assert.equal(act(first, 'start'), false);
  advance(30);
  const second = state().preview;
  assert.equal(second.roundId, first.roundId);
  assert.equal(second.quote, first.quote);
  assert.equal(second.canSnooze, false);
  assert.equal(act(second, 'snooze'), false);
  advance(30);
  const overlay = state().overlay;
  assert.equal(overlay.characterId, first.characterId);
  assert.ok(overlay.strictMode);
  assert.equal(act(second, 'start'), false);
  for (const action of ['snooze', 'dismiss', 'complete']) assert.equal(act(overlay, action), false);
  assert.equal(disk().eventLogs.length, 0);
  escape();
  assert.equal(state().overlay.active, false);
  assert.equal(disk().eventLogs[0].status, 'skipped');
});

test('暂停冻结，恢复换展示标识，立即开始只结算一次', () => {
  const { call, state, advance, configure, act, disk } = session();
  configure();
  advance(270);
  const stale = state().preview;
  call('timer:toggle-pause');
  advance(40);
  assert.equal(state().preview, null);
  call('timer:toggle-pause');
  advance(1);
  const current = state().preview;
  assert.equal(current.seconds, 29);
  assert.equal(current.roundId, stale.roundId);
  assert.equal(act(stale, 'start'), false);
  assert.ok(act(current, 'start'));
  assert.equal(state().overlay.remainingSec, 300);
  advance(300);
  assert.equal(state().celebration.characterId, current.characterId);
  assert.equal(disk().eventLogs.length, 1);
  assert.equal(disk().eventLogs[0].durationSec, 300);
});

test('反馈和过期点击不干扰下一条，主动打卡独立计数', () => {
  const { call, state, advance, act, disk } = session();
  call('test:event-toast', water);
  const first = state().activeToast;
  assert.ok(act(first, 'complete'));
  assert.equal(act(first, 'complete'), false);
  assert.equal(state().feedback.characterId, first.characterId);
  call('test:event-toast', water);
  const second = state().activeToast;
  assert.notEqual(first.characterId, second.characterId);
  advance(1);
  assert.equal(state().activeToast.displayId, second.displayId);
  assert.equal(act(first, 'dismiss'), false);
  act(second, 'dismiss');
  call('event:check-in', water);
  call('event:check-in', water);
  assert.equal(disk().eventLogs.length, 3);
});

test('正式弹窗占用预告时间时不重复提示，遮罩结束后恢复原队列', () => {
  const { call, state, advance, configure, act } = session();
  configure();
  call('test:event-toast', water);
  const toast = state().activeToast;
  advance(270);
  assert.equal(state().preview, null);
  advance(30);
  assert.equal(state().pendingToastCount, 1);
  act(state().overlay, 'dismiss');
  assert.equal(state().activeToast.roundId, toast.roundId);
  assert.equal(act(toast, 'complete'), false);
});

test('编辑、重置、禁用和恢复默认均撤销旧预告', () => {
  for (const [name, patch] of [['update', { name: '休息一下' }], ['reset-timer'], ['toggle', false], ['reset-builtin']]) {
    const { call, state, advance, configure, act } = session();
    configure();
    advance(270);
    const preview = state().preview;
    call('event:' + name, rest, patch);
    assert.equal(state().preview, null);
    assert.equal(act(preview, 'start'), false);
  }
});

test('固定时间不预告，15 分钟边界内仅触发一次，超过则跳过', () => {
  for (const seconds of [900, 901]) {
    const { call, advance, state, act } = session();
    call('event:update', rest, {
      schedule: { type: 'daily', times: ['09:00'], weekdays: [] },
      presentation: { style: 'overlay', strictMode: false, snoozeMinutes: 5 },
    });
    call('timer:toggle-pause');
    advance(seconds);
    call('timer:toggle-pause');
    assert.equal(state().preview, null);
    assert.equal(state().overlay.active, seconds === 900);
    if (state().overlay.active) act(state().overlay, 'dismiss');
    advance(1);
    assert.equal(state().overlay.active, false);
  }
});

test('两条同时预告按事件顺序，已显示的正式弹窗可以抢占预告', () => {
  const { configure, state, call, advance, act } = session();
  configure();
  const template = state().events.find(e => e.id === rest);
  call('event:create', { ...template, name: '伸展' });
  advance(270);
  const first = state().preview;
  assert.equal(first.eventId, rest);
  call('test:event-toast', water);
  assert.equal(state().preview, null);
  assert.equal(act(first, 'start'), false);
  act(state().activeToast, 'dismiss');
  advance(5);
  assert.equal(state().preview, null);
  advance(25);
  assert.equal(state().overlay.eventId, rest);
  act(state().overlay, 'dismiss');
  advance(1);
  assert.ok(state().overlay.active);
  assert.notEqual(state().overlay.eventId, rest);
});

test('指定角色、直接完成和达标提示不重复', () => {
  const { state, call, act } = session();
  const ev = state().events.find(e => e.id === rest);
  call('event:update', rest, {
    completion: { ...ev.completion, dailyGoal: 2 },
    visual: { ...ev.visual, characterId: 'sky-runner' },
  });
  // 1st completion -> normal completed feedback
  call('test:event-toast', rest);
  assert.ok(act(state().activeToast, 'complete'));
  assert.equal(state().celebration.characterId, 'sky-runner');
  assert.equal(state().feedback.kind, 'completed');

  // 2nd completion -> goal reached toast stays open, event stopped today
  call('test:event-toast', rest);
  assert.ok(act(state().activeToast, 'complete'));
  assert.equal(state().celebration.characterId, 'sky-runner');
  assert.equal(state().celebration.kind, 'goal');
  assert.equal(state().activeToast.goalReached, true);
  assert.equal(state().feedback, null);
  assert.equal(state().eventRuntime[rest].goalStoppedToday, true);
  assert.ok(act(state().activeToast, 'dismiss'));
  assert.equal(state().activeToast, null);

  // 3rd manual completion while already stopped today -> does not repeat goal prompt
  call('test:event-toast', rest);
  assert.ok(act(state().activeToast, 'complete'));
  assert.equal(state().celebration.characterId, 'sky-runner');
  assert.equal(state().celebration.kind, 'completed');
  assert.equal(state().feedback.kind, 'completed');
});

test('写入失败时不显示成功反馈，原操作可以重试', () => {
  const { call, state, fail, act, disk } = session();
  call('test:event-toast', water);
  const first = state().activeToast;
  fail(true);
  assert.equal(act(first, 'complete'), false);
  assert.equal(state().feedback, null);
  assert.equal(state().eventLogs.length, 0);
  fail(false);
  assert.ok(act(first, 'complete'));
  assert.equal(disk().eventLogs.length, 1);
});

const daily = { type: 'daily', times: ['09:00'], weekdays: [] };
const remaining = (s, id = rest) => s.state().eventRuntime[id].remainingSec;

test('暂停后不推进队列，按原时刻过滤过期项，保持后续顺序', () => {
  for (const age of [900, 901]) {
    const s = session();
    s.call('event:update', rest, { schedule: daily });
    s.call('event:create', { ...s.state().events[0], name: '第三个' });
    const third = s.state().events.find(e => e.name === '第三个').id;
    s.call('test:event-toast', water);
    s.jump(719);
    s.advance(1);
    s.call('test:event-toast', third);
    s.choose('一直暂停');
    s.act(s.state().activeToast, 'dismiss');
    assert.equal(s.state().activeToast, null);
    assert.equal(s.state().pendingToastCount, 2);
    s.jump(age - 720);
    s.choose('立即恢复');
    if (age === 900) {
      assert.equal(s.state().activeToast.eventId, rest);
      s.act(s.state().activeToast, 'complete');
    }
    assert.equal(s.state().activeToast.eventId, third);
    assert.equal(s.state().eventLogs.length, age === 900 ? 1 : 0);
    assert.equal(Object.keys(s.disk().triggeredSlots).length, 1);
  }
});

test('窗口加载中暂停不会闪现，恢复后旧按钮失效', () => {
  const s = session({ deferToast: true });
  s.call('test:event-toast', water);
  const old = s.state().activeToast;
  s.choose('15 分钟');
  s.ready();
  assert.equal(s.view.reveals, 0);
  s.choose('立即恢复');
  assert.equal(s.view.reveals, 1);
  assert.equal(s.act(old, 'complete'), false);
  assert.equal(s.state().activeToast.characterId, old.characterId);
});

test('排队中取消、改期或删除的提醒不再显示', () => {
  for (const action of ['toggle', 'delete', 'update']) {
    const s = session();
    s.call('event:create', { ...s.state().events[0], schedule: daily, name: '自定义' });
    const id = s.state().events.find(e => e.name === '自定义').id;
    s.call('test:event-toast', water);
    s.advance(1);
    assert.equal(s.state().pendingToastCount, 1);
    s.choose('一直暂停');
    s.call('event:' + action, id, action === 'update' ? { schedule: { ...daily, times: ['11:00'] } } : false);
    s.act(s.state().activeToast, 'dismiss');
    s.choose('立即恢复');
    assert.equal(s.state().activeToast, null);
    assert.equal(s.state().pendingToastCount, 0);
  }
});

test('托盘可覆盖截止时间，休眠计入暂停，跨年仍在次日九点恢复', () => {
  const s = session({ now: new Date(2026, 11, 31, 14).getTime() });
  s.choose('30 分钟');
  s.jump(600);
  s.choose('1 小时');
  s.jump(1200);
  s.advance(1);
  assert.match(s.state().pauseLabel, /15:10/);
  s.choose('暂停至明天');
  assert.equal(s.state().pauseUntil, new Date(2027, 0, 1, 9).getTime());
  s.signal('lock-screen');
  s.signal('suspend');
  s.jump(86400);
  s.signal('resume');
  assert.equal(s.state().userPaused, false);
  assert.equal(s.state().paused, true);
  s.signal('unlock-screen');
  assert.equal(s.state().paused, false);
  assert.equal(remaining(s), 3600);
});

test('锁屏、休眠和人工暂停分别解除，重复通知不多扣计时', () => {
  const s = session();
  s.choose('15 分钟');
  s.choose('一直暂停');
  for (const signal of ['lock-screen', 'lock-screen', 'suspend', 'unlock-screen', 'resume', 'resume']) s.signal(signal);
  s.jump(1000);
  s.advance(1);
  assert.equal(s.state().paused, true);
  s.call('timer:toggle-pause', false);
  assert.equal(remaining(s), 3600);
  s.advance(1);
  assert.equal(remaining(s), 3599);
});

test('已显示的固定提醒锁屏后保留同轮，未展示项仍按时效过滤', () => {
  const s = session();
  s.call('event:update', water, { schedule: daily });
  s.advance(1);
  const original = s.state().activeToast;
  s.signal('lock-screen');
  assert.equal(s.view.visible, false);
  s.jump(1200);
  s.signal('unlock-screen');
  s.signal('unlock-screen');
  assert.equal(s.state().activeToast.roundId, original.roundId);
  assert.equal(s.view.reveals, 2);
  assert.equal(s.act(original, 'complete'), false);
});

test('锁屏冻结严格计时，人工暂停不阻塞已有遮罩', () => {
  const s = session();
  s.configure(true);
  s.call('test:event-overlay', rest);
  s.signal('lock-screen');
  s.advance(600);
  assert.equal(s.state().overlay.remainingSec, 300);
  assert.equal(s.state().eventLogs.length, 0);
  s.choose('一直暂停');
  s.signal('unlock-screen');
  s.advance(1);
  assert.equal(s.state().overlay.remainingSec, 299);
  s.escape();
  assert.equal(s.state().overlay.active, false);
  assert.ok(s.state().paused);
});

test('定时暂停期间冻结间隔推迟，固定时间推迟保留绝对截止时间', () => {
  const s = session();
  s.call('event:update', rest, { schedule: daily });
  s.call('test:event-toast', water);
  s.act(s.state().activeToast, 'snooze');
  s.advance(1);
  s.act(s.state().activeToast, 'snooze');
  s.signal('suspend');
  s.jump(1800);
  s.signal('resume');
  s.signal('resume');
  assert.equal(remaining(s, water), 299);
  assert.equal(s.state().activeToast.eventId, rest);
  assert.equal(s.state().pendingToastCount, 0);
});

test('空闲检测按需采样，阈值前不重置，返回后只重算内置休息', () => {
  const s = session();
  s.advance(40);
  assert.equal(s.input.reads, 0);
  s.call('settings:update', { idleBreakEnabled: true });
  s.advance(30);
  assert.ok(s.input.reads <= 8);
  s.input.seconds = 299;
  s.advance(5);
  assert.equal(remaining(s), 3525);
  s.input.seconds = 300;
  s.advance(1);
  assert.equal(s.state().eventRuntime[rest].idle, true);
  s.advance(30);
  assert.equal(remaining(s), 3525);
  assert.equal(remaining(s, water), 2700 - 106);
  s.input.seconds = 0;
  s.advance(1);
  assert.equal(remaining(s), 3600);
  s.advance(1);
  assert.equal(remaining(s), 3599);
  assert.equal(s.state().eventLogs.length, 0);
});

test('离席撤销预告，不解除手动暂停，不修改已主动推迟的计划', () => {
  const s = session();
  s.configure();
  s.call('settings:update', { idleBreakEnabled: true });
  s.advance(270);
  assert.ok(s.state().preview);
  s.input.seconds = 305;
  s.advance(5);
  assert.equal(s.state().preview, null);
  s.choose('一直暂停');
  s.input.seconds = 0;
  s.advance(5);
  assert.equal(s.state().paused, true);
  s.choose('立即恢复');
  assert.equal(remaining(s), 300);
  s.advance(270);
  s.act(s.state().preview, 'snooze');
  s.input.seconds = 305;
  s.advance(30);
  assert.ok(s.state().preview);
  assert.equal(s.state().preview.canSnooze, false);
  assert.equal(remaining(s), 30);
});

test('空闲读取异常或关闭设置时恢复原计时，固定休息不受空闲影响', () => {
  const s = session();
  s.input.seconds = 999;
  s.call('settings:update', { idleBreakEnabled: true });
  s.advance(3);
  s.input.seconds = NaN;
  s.advance(1);
  assert.equal(remaining(s), 3599);
  s.input.seconds = 999;
  s.advance(5);
  s.call('settings:update', { idleBreakEnabled: false });
  const rem = remaining(s);
  s.advance(1);
  assert.equal(remaining(s), rem - 1);
  s.call('settings:update', { idleBreakEnabled: true });
  s.call('event:update', rest, { schedule: daily });
  s.advance(1);
  assert.equal(s.state().activeToast.eventId, rest);
});

test('每轮 1～3 次推迟跨预告、普通遮罩共享，改文案不返还次数', () => {
  for (const limit of [1, 2, 3]) {
    const s = session();
    s.configure();
    s.call('event:update', rest, { presentation: { snoozeLimit: limit } });
    s.advance(270);
    const preview = s.state().preview;
    assert.ok(s.act(preview, 'snooze'));
    assert.equal(s.act(preview, 'snooze'), false);
    s.call('event:update', rest, { name: '休息' });
    for (let i = 1; i <= limit; i++) {
      s.advance(30);
      assert.equal(s.state().preview.canSnooze, i < limit);
      s.advance(30);
      const overlay = s.state().overlay;
      assert.equal(overlay.roundId, preview.roundId);
      assert.equal(overlay.canSnooze, i < limit);
      assert.equal(s.act(overlay, 'snooze'), i < limit);
    }
    s.act(s.state().overlay, 'dismiss');
    s.advance(270);
    assert.equal(s.state().preview.canSnooze, true);
  }
});

test('弹窗与点击启动的遮罩共享上限，下调后立即生效', () => {
  const s = session();
  s.call('event:update', rest, { presentation: { snoozeLimit: 3, snoozeMinutes: 1 } });
  s.call('test:event-toast', rest);
  s.act(s.state().activeToast, 'snooze');
  s.advance(60);
  const active = s.state().activeToast;
  s.call('event:update', rest, { presentation: { snoozeLimit: 1 } });
  assert.equal(s.state().activeToast.canSnooze, false);
  assert.equal(s.act(active, 'snooze'), false);
  s.act(active, 'start');
  assert.equal(s.act(s.state().overlay, 'snooze'), false);
});

test('复用窗口按当前鼠标定位，拔屏回退主屏，显示中不追踪鼠标', () => {
  const { call, act, state, screen, view } = session();
  const secondary = { id: 2, scaleFactor: 1.5, workArea: { x: -1440, y: -120, width: 1440, height: 900 } };
  view.displays.push(secondary);
  view.cursor = secondary;
  call('test:event-toast', water);
  assert.equal(view.bounds.x, 1472);
  call('settings:update', { toastPlacement: 'cursor' });
  call('test:event-toast', rest);
  act(state().activeToast, 'complete');
  const id = state().activeToast.displayId;
  assert.equal(view.bounds.x, -448);
  assert.equal(view.bounds.y, 500);
  view.cursor = view.primary;
  screen.emit('display-metrics-changed');
  assert.equal(view.bounds.x, -448);
  view.displays.pop();
  screen.emit('display-removed');
  assert.equal(view.bounds.x, 1472);
  assert.equal(state().activeToast.displayId, id);
});

// Frozen output from the v1.1.0 store, independent of new schema defaults.
function legacyData() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/v1.1.0.json'), 'utf8'));
}

test('开发、安装版和显式目录分开加锁、保存和迁移', () => {
  const files = new Map();
  const prodFile = path.resolve('/test/toonhub-sip-and-rest/sip-and-rest-data.json');
  const seed = JSON.stringify(legacyData());
  files.set(prodFile, seed);
  const dev = session({ files });
  assert.equal(dev.filename, path.resolve('/test/toonhub-sip-and-rest-dev/sip-and-rest-data.json'));
  assert.equal(dev.state().eventLogs.length, 0);
  dev.call('event:check-in', water);
  assert.equal(dev.disk().schemaVersion, legacyData().schemaVersion + 1);
  assert.equal(files.get(prodFile), seed);
  const devCopy = files.get(dev.filename);
  const prod = session({ files, packaged: true });
  assert.equal(prod.filename, prodFile);
  assert.deepEqual(prod.disk().eventLogs, legacyData().eventLogs);
  assert.ok([...files.keys()].some(k => k.startsWith(prodFile + '.v2-') && files.get(k) === seed));
  assert.equal(files.get(dev.filename), devCopy);
  const userDataDir = path.resolve('/test/isolated');
  const isolated = session({ files, userDataDir });
  assert.equal(isolated.filename, path.join(userDataDir, 'sip-and-rest-data.json'));
  assert.equal(isolated.state().eventLogs.length, 0);
  isolated.call('settings:update', { minimizeToTray: false });
  assert.equal(session({ files }).state().settings.minimizeToTray, true);
});

test('未发布的高版本文件按未知格式保护，开发启动不加载旧目录', () => {
  for (const schemaVersion of [4, 5, 6]) {
    const seed = JSON.stringify({ ...legacyData(), schemaVersion });
    const prod = session({ packaged: true, seed });
    assert.ok(prod.error);
    const dev = session({ files: prod.files });
    assert.equal(dev.error, undefined);
    dev.call('event:check-in', water);
    assert.equal(dev.disk().schemaVersion, 3);
    assert.equal(dev.files.get(prod.filename), seed);
  }
});

test('v2 备份升级保留事件、记录和时间槽，重启仅保留持久化偏好', () => {
  const data = legacyData();
  const seed = JSON.stringify(data);
  const s = session({ seed });
  assert.equal(s.disk().schemaVersion, 3);
  assert.deepEqual(s.disk().dailyGoalOverrides, {});
  assert.deepEqual(s.disk().eventLogs, data.eventLogs);
  assert.deepEqual(s.disk().triggeredSlots, data.triggeredSlots);
  assert.equal(s.disk().events[1].presentation.snoozeLimit, null);
  assert.equal(s.disk().events[1].presentation.previewSeconds, 30);
  assert.equal(s.disk().settings.toastPlacement, 'primary');
  assert.equal(s.disk().settings.idleBreakEnabled, false);
  assert.equal(s.disk().settings.dndSyncEnabled, false);
  assert.equal(s.disk().settings.workHoursEnabled, false);
  assert.equal(s.disk().settings.overlayScope, 'primary');
  assert.deepEqual(s.disk().settings.pet, {
    enabled: false,
    characterId: 'follow-focus',
    size: 'md',
    alwaysOnTop: true,
    position: null,
  });
  assert.deepEqual(s.disk().customCharacters, []);
  const backup = [...s.files.keys()].find(k => k.endsWith('.bak'));
  assert.equal(s.files.get(backup), seed);
  s.call('settings:update', { idleBreakEnabled: true, idleBreakMinutes: 8, toastPlacement: 'cursor' });
  s.choose('一直暂停');
  const restarted = session({ files: s.files });
  restarted.advance(1);
  assert.equal(restarted.state().activeToast, null);
  assert.equal(restarted.state().paused, false);
  assert.equal(restarted.state().settings.idleBreakMinutes, 8);
  assert.equal(restarted.state().settings.toastPlacement, 'cursor');
  assert.equal(s.files.size, 2);
});

test('v1 直接升级到 v3，保留两类历史记录和备份', () => {
  const seed = JSON.stringify({
    settings: { waterIntervalMin: 35, useFullscreenOverlay: true },
    waterLogs: [{ id: 'one', timestamp: 1000 }],
    breakLogs: [{ id: 'two', timestamp: 2000, status: 'skipped', durationSec: 5 }],
  });
  const s = session({ seed });
  assert.equal(s.disk().schemaVersion, 3);
  assert.deepEqual(s.disk().dailyGoalOverrides, {});
  assert.deepEqual(s.disk().eventLogs.map(e => e.id), ['one', 'two']);
  assert.equal(s.disk().events[0].schedule.intervalMin, 35);
  assert.equal(s.disk().settings.pet.enabled, false);
  assert.ok([...s.files.values()].includes(seed));
});

test('备份、写入或替换失败都保留原件，未知版本和损坏数据拒绝写回', () => {
  const seed = JSON.stringify(legacyData());
  for (const failure of ['.bak', '.tmp', 'rename']) {
    const s = session({ seed, failure });
    assert.ok(s.error);
    assert.equal(s.files.get(s.filename), seed);
    assert.equal([...s.files.keys()].some(k => k.endsWith('.tmp')), false);
  }
  for (const raw of ['bad JSON', '{}', '{"schemaVersion":2}', '{"schemaVersion":99,"events":[]}']) {
    const s = session({ seed: raw });
    assert.ok(s.error);
    assert.equal(s.files.get(s.filename), raw);
    assert.equal(s.files.size, 1);
  }
});

test('隐藏主窗口时，普通倒计时不发送状态、不重建托盘菜单，定时暂停自动到期', () => {
  const s = session({ hidden: true });
  const { messages, menuBuilds } = s.view;
  s.advance(120);
  assert.equal(s.view.messages, messages);
  assert.equal(s.view.menuBuilds, menuBuilds);
  s.choose('15 分钟');
  s.advance(899);
  assert.equal(s.state().paused, true);
  s.advance(1);
  assert.equal(s.state().paused, false);
  assert.equal(remaining(s), 3480);
  s.advance(1);
  assert.equal(remaining(s), 3479);
});

test('自动遮罩首次加载中暂停，不闪现也不消耗休息时间', () => {
  const s = session({ deferOverlay: true });
  s.configure(true);
  s.advance(300);
  s.choose('一直暂停');
  s.ready();
  s.advance(60);
  assert.equal(s.view.overlayShows, 0);
  assert.equal(s.state().overlay.remainingSec, 300);
  s.choose('立即恢复');
  assert.equal(s.view.overlayShows, 1);
  s.advance(1);
  assert.equal(s.state().overlay.remainingSec, 299);
});

test('锁屏时长本身不算离席，锁屏前已确认离席则解锁后只重算一次', () => {
  for (const confirmed of [false, true]) {
    const s = session();
    s.advance(100);
    s.input.seconds = confirmed ? 300 : 30;
    s.call('settings:update', { idleBreakEnabled: true });
    s.signal('lock-screen');
    s.jump(600);
    s.input.seconds = confirmed ? 0 : 630;
    s.signal('unlock-screen');
    s.input.seconds = 0;
    s.advance(6);
    assert.equal(remaining(s), confirmed ? 3594 : 3494);
    assert.equal(s.state().eventLogs.length, 0);
  }
});

test('空闲阈值、位置与推迟上限校验，改名和恢复默认保留正确偏好', () => {
  const s = session();
  s.call('settings:update', { idleBreakMinutes: Infinity, toastPlacement: 'unknown' });
  assert.equal(s.state().settings.idleBreakMinutes, 5);
  assert.equal(s.state().settings.toastPlacement, 'primary');
  s.call('settings:update', { idleBreakMinutes: 88 });
  assert.equal(s.state().settings.idleBreakMinutes, 60);
  s.call('event:update', water, { presentation: { snoozeLimit: 4 } });
  assert.equal(s.state().events[0].presentation.snoozeLimit, null);
  s.call('event:update', water, { presentation: { snoozeLimit: 2 } });
  s.call('event:update', water, { name: '补水' });
  assert.equal(s.disk().events[0].presentation.snoozeLimit, 2);
  s.call('event:reset-builtin', water);
  assert.equal(s.disk().events[0].presentation.snoozeLimit, null);
  assert.equal(s.disk().settings.idleBreakMinutes, 60);
});

// Phase 3 tests
test('早期 v3 读取时补齐默认值，普通保存写回且重启不重复备份', () => {
  const base = legacyData();
  base.schemaVersion = 3;
  base.settings.idleBreakEnabled = true;
  base.settings.idleBreakMinutes = 7;
  base.settings.toastPlacement = 'cursor';
  for (const ev of base.events) ev.presentation.snoozeLimit = 2;
  const seed = JSON.stringify(base);
  const s = session({ seed });
  assert.equal(s.files.get(s.filename), seed);
  assert.equal(s.state().settings.pet.enabled, false);
  assert.equal(s.state().events[0].presentation.previewSeconds, 30);
  s.call('settings:update', { minimizeToTray: false });
  assert.equal(s.disk().schemaVersion, 3);
  assert.deepEqual(s.disk().dailyGoalOverrides, {});
  assert.equal(s.disk().settings.idleBreakMinutes, 7);
  assert.equal(s.disk().settings.toastPlacement, 'cursor');
  assert.equal(s.disk().settings.dndSyncEnabled, false);
  assert.equal(s.disk().settings.workHoursEnabled, false);
  assert.equal(s.disk().settings.overlayScope, 'primary');
  assert.equal(s.disk().settings.pet.enabled, false);
  assert.equal(s.disk().events[0].presentation.previewSeconds, 30);
  assert.equal(s.disk().events[0].presentation.snoozeLimit, 2);
  assert.equal(s.files.size, 1);
  const second = session({ files: s.files });
  assert.equal(second.state().settings.minimizeToTray, false);
  assert.equal(second.files.size, 1);
});

test('Windows 勿扰联动：关闭不启动进程，与手动暂停重叠互不覆盖，异常静默降级', () => {
  const s = session();
  assert.equal(s.dndStats().spawns, 0);
  s.dnd.code = 1;
  s.call('settings:update', { dndSyncEnabled: true });
  assert.equal(s.dndStats().spawns, 1);
  assert.equal(s.state().dndActive, true);
  assert.equal(s.state().paused, true);
  assert.match(s.state().pauseLabel, /系统勿扰中/);
  const remBefore = remaining(s, water);
  s.advance(30);
  assert.equal(remaining(s, water), remBefore);

  // Overlap with manual pause
  s.choose('1 小时');
  s.dnd.code = 0;
  s.pollDnd();
  assert.equal(s.state().dndActive, false);
  assert.equal(s.state().userPaused, true);
  assert.equal(s.state().paused, true);

  // Disable cleans up worker
  s.call('settings:update', { dndSyncEnabled: false });
  assert.equal(s.dndStats().killed, true);
  s.choose('立即恢复');
  assert.equal(s.state().paused, false);

  // Failure degrades safely without freezing reminders
  s.dnd.fail = true;
  s.call('settings:update', { dndSyncEnabled: true });
  assert.equal(s.state().dndActive, false);
  assert.equal(s.state().paused, false);
});

test('工作与午休时段：精确冻结间隔提醒，固定时间事件照常触发', () => {
  // Monday 2026-12-21 11:59:55
  const s = session({ now: new Date(2026, 11, 21, 11, 59, 55).getTime() });
  s.call('settings:update', {
    workHoursEnabled: true,
    workHours: [
      { weekdays: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' },
      { weekdays: [1, 2, 3, 4, 5], start: '13:30', end: '18:00' },
    ],
  });
  s.call('event:update', rest, {
    schedule: { type: 'daily', times: ['12:00'], weekdays: [1, 2, 3, 4, 5] },
    presentation: { style: 'toast' },
  });
  const waterStart = remaining(s, water);
  s.advance(5); // 12:00:00 -> enters lunch break AND daily rest hits 12:00
  assert.equal(s.state().outsideWorkHours, true);
  assert.equal(remaining(s, water), waterStart - 4);
  assert.equal(s.state().activeToast?.eventId, rest);
  s.act(s.state().activeToast, 'dismiss');

  // During lunch, water stays frozen
  s.advance(60);
  assert.equal(remaining(s, water), waterStart - 4);
  // Manual check-in works during lunch without unfreezing
  s.call('event:check-in', water);
  assert.equal(s.state().eventLogs.filter(l => l.eventId === water && l.status === 'completed').length, 1);
  assert.equal(s.state().outsideWorkHours, true);
  const afterCheckIn = remaining(s, water);
  s.advance(10);
  assert.equal(remaining(s, water), afterCheckIn);

  // Resume at 13:30:00 (currently 12:01:10 -> 13:30:00 is 5330s)
  s.jump(13 * 3600 + 30 * 60 - (12 * 3600 + 70) - 1);
  s.advance(1);
  assert.equal(s.state().outsideWorkHours, false);
  assert.equal(remaining(s, water), afterCheckIn - 1);
});

test('预告时长可配置为 0/15/60 秒，推迟时长不大于预告时长时不重复预告', () => {
  const s = session();
  s.call('event:update', rest, {
    schedule: { type: 'interval', intervalMin: 5 },
    presentation: { style: 'overlay', strictMode: false, snoozeMinutes: 1, previewSeconds: 60 },
  });
  s.advance(239);
  assert.equal(s.state().preview, null);
  s.advance(1); // 60s remaining
  assert.equal(s.state().preview?.seconds, 60);
  assert.equal(s.act(s.state().preview, 'snooze'), true);
  // snooze 1 min == 60s <= previewSeconds(60): skip re-preview
  s.advance(59);
  assert.equal(s.state().preview, null);
  s.advance(1);
  assert.equal(s.state().overlay.active, true);
  s.escape();

  // Disable preview with 0
  s.call('event:update', rest, { presentation: { previewSeconds: 0 } });
  s.advance(299);
  assert.equal(s.state().preview, null);
  assert.equal(s.state().overlay.active, false);
  s.advance(1);
  assert.equal(s.state().overlay.active, true);
});

test('弹窗支持指定显示器并在拔屏后回退主屏', () => {
  const s = session();
  const second = { id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 1024 }, workArea: { x: 1920, y: 0, width: 1280, height: 980 } };
  s.view.displays.push(second);
  s.call('settings:update', { toastPlacement: 'display', toastDisplayId: 2 });
  s.call('test:event-toast', water);
  assert.equal(s.view.bounds.x, 1920 + 1280 - 430 - 18);
  s.act(s.state().activeToast, 'dismiss');
  s.advance(2);

  // Unplug display 2 -> falls back to primary
  s.view.displays.pop();
  s.screen.emit('display-removed');
  s.call('test:event-toast', water);
  assert.equal(s.view.bounds.x, 1920 - 430 - 18);
});

test('多屏全屏遮罩：主操作屏与副屏同步，副屏拒绝操作，拔副屏不中断，紧急退出全关且只记一次', () => {
  const s = session();
  const second = { id: 2, bounds: { x: 1920, y: 0, width: 1280, height: 1024 }, workArea: { x: 1920, y: 0, width: 1280, height: 980 } };
  s.view.displays.push(second);
  s.call('settings:update', { overlayScope: 'all' });
  s.configure(true);
  s.call('event:start-timed', rest);
  assert.equal(s.overlays().length, 2);
  assert.ok(s.overlays().every(w => w.visible));
  // Mirror window cannot operate overlay
  assert.equal(s.mirrorAct(s.state().overlay, 'dismiss'), false);
  s.advance(2);
  assert.equal(s.state().overlay.remainingSec, 298);
  // Remove secondary screen -> no interruption
  s.view.displays.pop();
  s.screen.emit('display-removed');
  assert.equal(s.state().overlay.active, true);
  assert.equal(s.state().overlay.remainingSec, 298);
  // Emergency escape closes all and logs skipped once
  s.escape();
  assert.equal(s.state().overlay.active, false);
  assert.ok(s.overlays().every(w => !w.visible));
  assert.equal(s.state().eventLogs.filter(l => l.eventId === rest && l.status === 'skipped').length, 1);
});

test('自定义角色导入校验、绑定事件、删除回退 auto 并清理目录', () => {
  const s = session();
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const badFile = Buffer.from('not an image');
  const pngPath = '/test/cat.png';
  const badPath = '/test/fake.png';
  s.files.set(pngPath, validPng);
  s.files.set(badPath, badFile);

  const rejected = s.call('character:import', {
    zhName: '假图',
    bg: '#FFAA55',
    includeInAuto: true,
    poseFiles: { idle: badPath },
  });
  assert.equal(rejected.ok, false);
  assert.equal(s.state().customCharacters.length, 0);

  const imported = s.call('character:import', {
    zhName: '橘座',
    bg: '#FFAA55',
    includeInAuto: false,
    poseFiles: { idle: pngPath },
  });
  assert.equal(imported.ok, true);
  assert.equal(s.state().customCharacters.length, 1);
  const customId = s.state().customCharacters[0].id;
  assert.ok(s.files.has(path.join(path.dirname(s.filename), 'characters', customId, 'idle.png')));
  s.call('event:update', water, { visual: { ...s.state().events[0].visual, characterId: customId } });

  // Delete without fallback returns referenced events
  const blocked = s.call('character:delete', customId, false);
  assert.equal(blocked.ok, false);
  assert.equal(blocked.referencedEvents[0].id, water);

  // Confirm delete with fallback to auto
  const deleted = s.call('character:delete', customId, true);
  assert.equal(deleted.ok, true);
  assert.equal(s.state().customCharacters.length, 0);
  assert.equal(s.state().events.find(e => e.id === water).visual.characterId, 'auto');
  assert.equal([...s.files.keys()].some(k => k.includes(customId)), false);
});

test('自定义角色支持导入真实 WebP（绕过 nativeImage 不支持 WebP 的限制）', () => {
  const s = session();
  const realWebp = fs.readFileSync(path.join(__dirname, 'fixtures/custom-character/idle.webp'));
  const webpPath = '/test/orange-idle.webp';
  const badWebpPath = '/test/bad.webp';
  s.files.set(webpPath, realWebp);
  s.files.set(badWebpPath, Buffer.from('RIFF\x10\x00\x00\x00WEBPVP8Xbroken'));

  const badRes = s.call('character:import', {
    zhName: '坏图',
    bg: '#F4A261',
    includeInAuto: true,
    poseFiles: { idle: badWebpPath },
  });
  assert.equal(badRes.ok, false);

  const okRes = s.call('character:import', {
    zhName: '橘座',
    bg: '#F4A261',
    includeInAuto: true,
    poseFiles: { idle: webpPath },
  });
  assert.equal(okRes.ok, true);
  assert.equal(okRes.state.customCharacters[0].poses.idle, 'idle.webp');
});

test('同版本更新设置、编辑事件后保留未知字段，已知字段仍做校验', () => {
  const base = legacyData();
  base.schemaVersion = 3;
  base.future = { tags: [1, 2] };
  base.settings.future = 'settings';
  base.settings.pet = { size: 'invalid', future: 'pet', position: { x: 1, y: 2, displayId: 1, future: 7 } };
  base.settings.workHours = [{ start: '9:00', end: '12:00', weekdays: [1], future: 'rule' }];
  base.customCharacters = [{ id: 'cat', zhName: '橘座', poses: { idle: 'idle.png' }, future: 'cat' }];
  base.dailyGoalOverrides = { [water]: { dateKey: '2026-12-21', extraGoal: 1, stopped: false, future: 42 } };
  const ev = base.events[0];
  ev.visual.characterId = 'cat';
  for (const item of [ev, ev.visual, ev.schedule, ev.completion, ev.presentation]) item.future = 'keep';
  const s = session({ seed: JSON.stringify(base) });
  s.call('settings:update', { pet: { alwaysOnTop: false } });
  s.call('event:update', water, { name: '补水' });
  const data = s.disk();
  assert.deepEqual(data.future, base.future);
  assert.equal(data.settings.future, 'settings');
  assert.equal(data.settings.pet.future, 'pet');
  assert.equal(data.settings.pet.position.future, 7);
  assert.equal(data.settings.pet.size, 'md');
  assert.equal(data.settings.pet.alwaysOnTop, false);
  assert.equal(data.settings.workHours[0].future, 'rule');
  assert.equal(data.settings.workHours[0].start, '09:00');
  assert.equal(data.customCharacters[0].future, 'cat');
  assert.equal(data.dailyGoalOverrides[water].future, 42);
  assert.deepEqual(data.eventLogs, base.eventLogs);
  const updated = data.events[0];
  assert.equal(updated.visual.characterId, 'cat');
  assert.equal(updated.name, '补水');
  for (const item of [updated, updated.visual, updated.schedule, updated.completion, updated.presentation]) {
    assert.equal(item.future, 'keep');
  }
  const newSchedule = { ...daily, weekdays: [1] };
  s.call('event:update', water, { schedule: newSchedule });
  assert.deepEqual(s.disk().events[0].schedule, newSchedule);
  assert.equal(s.files.size, 1);
});

test('达标默认今日停止：Toast 原地停留、+1/+2 仅今日生效、次日自动恢复', () => {
  const s = session();
  const ev = s.state().events.find(e => e.id === water);
  s.call('event:update', water, {
    schedule: { type: 'interval', intervalMin: 10 },
    completion: { ...ev.completion, dailyGoal: 2 },
  });
  s.call('event:check-in', water);
  // Trigger interval toast for 2nd cup
  s.advance(600);
  assert.equal(s.state().activeToast.eventId, water);
  assert.equal(s.state().activeToast.goalReached, undefined);
  assert.ok(s.act(s.state().activeToast, 'complete'));

  // Goal toast stays open across timer ticks; event is already stopped today
  assert.equal(s.state().activeToast.goalReached, true);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);
  assert.equal(s.state().eventRuntime[water].remainingSec, null);
  s.advance(120);
  assert.equal(s.state().activeToast.goalReached, true);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);

  // Add +2 for today only -> base dailyGoal untouched, effectiveDailyGoal becomes 4
  assert.ok(s.act(s.state().activeToast, 'add_goal_2'));
  assert.equal(s.state().events.find(e => e.id === water).completion.dailyGoal, 2);
  assert.equal(s.state().eventRuntime[water].effectiveDailyGoal, 4);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, false);
  assert.equal(s.state().eventRuntime[water].remainingSec, 600);
  assert.equal(s.state().feedback.kind, 'completed');

  // After feedback clears, reach new goal 4 and choose today stop
  s.advance(1);
  assert.equal(s.state().activeToast, null);
  s.call('event:check-in', water);
  s.advance(600);
  assert.equal(s.state().activeToast.eventId, water);
  assert.ok(s.act(s.state().activeToast, 'complete'));
  assert.equal(s.state().activeToast.goalReached, true);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);
  assert.ok(s.act(s.state().activeToast, 'dismiss'));
  assert.equal(s.state().activeToast, null);
  assert.equal(s.state().eventLogs.filter(l => l.eventId === water && l.status === 'skipped').length, 0);

  // Does not fire again today
  s.advance(1800);
  assert.equal(s.state().activeToast, null);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);

  // Cross midnight -> override expires automatically, base goal 2 & interval timer restored
  s.jump(24 * 3600);
  s.advance(1);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, false);
  assert.equal(s.state().eventRuntime[water].effectiveDailyGoal, 2);
  assert.equal(s.state().events.find(e => e.id === water).completion.dailyGoal, 2);
  assert.ok(s.state().eventRuntime[water].remainingSec > 0);
});

test('达标 Toast 点击今日停止释放 FIFO 队列，不阻塞其他事件', () => {
  const s = session();
  const ev = s.state().events.find(e => e.id === water);
  s.call('event:update', water, { completion: { ...ev.completion, dailyGoal: 1 } });
  s.call('test:event-toast', water);
  s.call('test:event-toast', rest);
  assert.equal(s.state().activeToast.eventId, water);
  assert.equal(s.state().pendingToastCount, 1);
  assert.ok(s.act(s.state().activeToast, 'complete'));
  assert.equal(s.state().activeToast.goalReached, true);
  assert.equal(s.state().pendingToastCount, 1);
  assert.ok(s.act(s.state().activeToast, 'dismiss'));
  assert.equal(s.state().activeToast.eventId, rest);
  assert.equal(s.state().pendingToastCount, 0);
});

test('主界面打卡达标不弹 Toast，托盘打卡达标在空闲时补弹 Toast', () => {
  const s = session();
  const ev = s.state().events.find(e => e.id === water);
  s.call('event:update', water, { completion: { ...ev.completion, dailyGoal: 1 } });
  s.call('event:check-in', water);
  assert.equal(s.state().activeToast, null);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);

  // Undo drops below goal -> resumes reminding
  s.call('event:undo-last', water);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, false);
  assert.ok(s.state().eventRuntime[water].remainingSec > 0);

  // Tray check-in hits goal while idle -> shows goalReached toast
  s.choose('喝水提醒');
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);
  assert.equal(s.state().activeToast.goalReached, true);
});

test('严格全屏遮罩归零达标先解除锁定再弹达标 Toast，写入失败不停止今日提醒', () => {
  const s = session();
  const ev = s.state().events.find(e => e.id === rest);
  s.call('event:update', rest, {
    schedule: { type: 'interval', intervalMin: 5 },
    completion: { ...ev.completion, dailyGoal: 1, durationMin: 1 },
    presentation: { style: 'overlay', strictMode: true, snoozeMinutes: 1 },
  });
  s.advance(300);
  assert.equal(s.state().overlay.active, true);
  assert.equal(s.state().overlay.strictMode, true);
  s.advance(60);
  assert.equal(s.state().overlay.active, false);
  assert.equal(s.state().eventRuntime[rest].goalStoppedToday, true);
  assert.equal(s.state().activeToast.goalReached, true);

  // Write failure test on check-in event
  const s2 = session();
  const w = s2.state().events.find(e => e.id === water);
  s2.call('event:update', water, { completion: { ...w.completion, dailyGoal: 1 } });
  s2.fail(true);
  s2.call('event:check-in', water);
  assert.equal(s2.state().eventRuntime[water].goalStoppedToday, false);
  assert.equal(s2.state().eventLogs.length, 0);
});

test('daily 固定时段达标后今日剩余时段不再触发，删除日志/编辑目标/上限保护均正常', () => {
  const s = session({ now: new Date(2026, 11, 21, 8, 59, 0).getTime() });
  const ev = s.state().events.find(e => e.id === water);
  s.call('event:update', water, {
    schedule: { type: 'daily', times: ['09:00', '09:05'], weekdays: [] },
    completion: { ...ev.completion, dailyGoal: 1 },
  });
  s.advance(60);
  assert.equal(s.state().activeToast.eventId, water);
  assert.ok(s.act(s.state().activeToast, 'complete'));
  assert.ok(s.act(s.state().activeToast, 'dismiss'));
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, true);
  // 09:05 must NOT fire because stopped today
  s.advance(300);
  assert.equal(s.state().activeToast, null);

  // Delete today log -> stops being stopped today
  const logId = s.state().eventLogs[0].id;
  s.call('log:delete', logId);
  assert.equal(s.state().eventRuntime[water].goalStoppedToday, false);

  // Cap protection: check_in max is 50
  s.call('event:update', water, { completion: { ...ev.completion, dailyGoal: 49 } });
  s.call('event:increase-goal-today', water, 5);
  assert.equal(s.state().eventRuntime[water].effectiveDailyGoal, 50);
  s.call('event:increase-goal-today', water, 1);
  assert.equal(s.state().eventRuntime[water].effectiveDailyGoal, 50);

  // Manual edit of dailyGoal clears override
  s.call('event:update', water, { completion: { ...ev.completion, dailyGoal: 8 } });
  assert.equal(s.state().eventRuntime[water].effectiveDailyGoal, 8);
  assert.deepEqual(s.disk().dailyGoalOverrides, {});
});

// v1.3.0 Desktop Pet (#pet) tests
test('v2 升级到 v3 自动备份、补齐默认轻桌宠配置并清理超额旧备份', () => {
  const seed = JSON.stringify(legacyData());
  const files = new Map();
  const mtimes = new Map();
  const dir = path.dirname(session().filename);
  for (let i = 1; i <= 6; i++) {
    const bakPath = path.join(dir, `sip-and-rest-data.json.v1-old-${i}.bak`);
    files.set(bakPath, `old-${i}`);
    mtimes.set(bakPath, i * 1000);
  }
  const s = session({ seed, files, mtimes });
  assert.equal(s.disk().schemaVersion, 3);
  assert.deepEqual(s.disk().settings.pet, {
    enabled: false,
    characterId: 'follow-focus',
    size: 'md',
    alwaysOnTop: true,
    position: null,
  });
  const backups = [...s.files.keys()].filter(k => k.endsWith('.bak'));
  assert.equal(backups.length, 5);
  assert.ok(backups.some(k => k.includes('.v2-') && s.files.get(k) === seed));
});

test('轻桌宠窗口生命周期：默认不创建，托盘开启后显示，全屏遮罩期间自动隐藏并恢复，关闭彻底销毁', () => {
  const s = session();
  assert.equal(s.pet(), null);

  // Toggle on via tray menu
  s.choose('显示轻桌宠');
  assert.equal(s.state().settings.pet.enabled, true);
  assert.ok(s.pet());
  assert.equal(s.pet().isVisible(), true);
  assert.equal(s.pet().alwaysOnTop, true);
  assert.deepEqual(s.pet().ignoreMouse, { ignore: true, forward: true });

  // Fullscreen overlay hides pet, then restores when overlay ends
  s.configure(false);
  s.call('event:start-timed', rest);
  assert.equal(s.state().overlay.active, true);
  assert.equal(s.pet().isVisible(), false);
  s.act(s.state().overlay, 'dismiss');
  assert.equal(s.state().overlay.active, false);
  assert.equal(s.pet().isVisible(), true);

  // Toggle off destroys window completely
  s.choose('显示轻桌宠');
  assert.equal(s.state().settings.pet.enabled, false);
  assert.equal(s.view.petDestroys, 1);
  assert.equal(s.pet().isDestroyed(), true);
});

test('轻桌宠拖拽吸附、跨重启记位置、切换尺寸重定位、拔屏回退主屏与重置位置', () => {
  const s = session();
  s.call('settings:update', { pet: { ...s.state().settings.pet, enabled: true } });
  const petWin = s.pet();
  assert.ok(petWin);
  // Default position at primary bottom-right (1920 - 236 - 20 = 1664, 1040 - 250 - 16 = 774)
  assert.deepEqual(petWin.getBounds(), { x: 1664, y: 774, width: 236, height: 250 });

  // Pointer hit toggles mouse ignore off/on
  s.petSend('pet:set-ignore-mouse', false);
  assert.equal(petWin.ignoreMouse.ignore, false);
  s.petSend('pet:set-ignore-mouse', true);
  assert.deepEqual(petWin.ignoreMouse, { ignore: true, forward: true });

  // Drag near top-left edge -> snaps to (8, 8) and persists
  s.view.cursorPoint = { x: 1700, y: 800 };
  s.petSend('pet:drag-start');
  s.view.cursorPoint = { x: 50, y: 40 }; // moves window to (14, 14) -> within 24px snap threshold
  s.petSend('pet:drag-move');
  s.petCall('pet:drag-end');
  assert.deepEqual(s.disk().settings.pet.position, { x: 8, y: 8, displayId: 1 });
  assert.equal(petWin.getBounds().x, 8);
  assert.equal(petWin.getBounds().y, 8);

  // Switch size to lg -> bottom-center reanchor & clamp inside workArea
  s.call('settings:update', { pet: { ...s.state().settings.pet, size: 'lg' } });
  assert.equal(petWin.getBounds().width, 272);
  assert.equal(petWin.getBounds().height, 292);
  assert.equal(petWin.getBounds().x, 0);
  assert.equal(petWin.getBounds().y, 0);

  // Restart preserves pet enabled & position
  const restarted = session({ files: s.files });
  assert.equal(restarted.state().settings.pet.enabled, true);
  assert.equal(restarted.state().settings.pet.size, 'lg');
  assert.ok(restarted.pet());
  assert.equal(restarted.pet().isVisible(), true);

  // Reset position returns to primary bottom-right
  restarted.call('pet:reset-position');
  assert.equal(restarted.disk().settings.pet.position, null);
  assert.equal(restarted.pet().getBounds().x, 1920 - 272 - 20);
  assert.equal(restarted.pet().getBounds().y, 1040 - 292 - 16);
});

test('轻桌宠拖拽暂停时忽略重复移动通知，光标再次移动时继续跟随', () => {
  const s = session();
  s.call('settings:update', { pet: { enabled: true } });
  const petWin = s.pet();

  s.view.cursorPoint = { x: 1700, y: 800 };
  s.petSend('pet:drag-start');
  s.view.cursorPoint = { x: 600, y: 500 };
  s.petSend('pet:drag-move');
  assert.deepEqual(petWin.getPosition(), [564, 474]);
  assert.equal(s.view.petPositionUpdates, 1);

  s.petSend('pet:drag-move');
  s.petSend('pet:drag-move');
  assert.equal(s.view.petPositionUpdates, 1);
  assert.deepEqual(petWin.getPosition(), [564, 474]);

  s.view.cursorPoint = { x: 600, y: 480 };
  s.petSend('pet:drag-move');
  assert.deepEqual(petWin.getPosition(), [564, 454]);
  s.petCall('pet:drag-end');
  assert.equal(s.view.petPositionUpdates, 2);
  assert.deepEqual(s.disk().settings.pet.position, { x: 564, y: 454, displayId: 1 });

  s.view.cursorPoint = { x: 600, y: 550 };
  s.petSend('pet:drag-move');
  assert.equal(s.view.petPositionUpdates, 2);
});

test('轻桌宠快捷打卡触发达标提示、快捷休息启动遮罩、右键原生菜单可操作', () => {
  const s = session();
  const ev = s.state().events.find(e => e.id === water);
  s.call('event:update', water, { completion: { ...ev.completion, dailyGoal: 1 } });
  s.call('settings:update', { pet: { ...s.state().settings.pet, enabled: true } });

  // Quick check-in from #pet hits daily goal -> shows goalReached toast
  s.petCall('event:check-in', water);
  assert.equal(s.state().eventLogs.filter(l => l.eventId === water).length, 1);
  assert.equal(s.state().activeToast?.goalReached, true);
  s.act(s.state().activeToast, 'dismiss');

  // Quick timed start from #pet opens overlay
  s.petCall('event:start-timed', rest);
  assert.equal(s.state().overlay.active, true);
  assert.equal(s.state().overlay.eventId, rest);
  s.act(s.state().overlay, 'dismiss');

  // Context menu pops up and allows toggling alwaysOnTop & hiding pet
  s.petCall('pet:context-menu');
  assert.equal(s.view.contextMenuPopups, 1);
  const topItem = s.view.lastPopupMenu.find(i => i.label === '窗口置顶');
  assert.ok(topItem);
  topItem.click();
  assert.equal(s.state().settings.pet.alwaysOnTop, false);
  assert.equal(s.pet().alwaysOnTop, false);
});

test('轻桌宠防 Toast 重叠与倒计时 IPC 边沿节流', () => {
  const s = session({ hidden: true });
  s.call('settings:update', { pet: { ...s.state().settings.pet, enabled: true } });
  // Pet sits at bottom-right (1664, 774, 236x250), overlapping default toast (1472, 760, 430x264)
  s.call('test:event-toast', water);
  // Toast must shift above the pet (774 - 264 - 12 = 498)
  assert.equal(s.view.bounds.y, 498);
  s.act(s.state().activeToast, 'dismiss');
  s.advance(2);

  // Regular countdown ticks do NOT spam #pet with IPC messages
  const petMsgsBefore = s.view.petMessages;
  s.advance(120);
  assert.equal(s.view.petMessages, petMsgsBefore);

  // Entering 30s urgent window triggers an edge update to #pet
  s.call('event:update', water, { schedule: { type: 'interval', intervalMin: 5 } });
  const afterUpdateMsgs = s.view.petMessages;
  s.advance(269); // 31s remaining -> still no countdown IPC to #pet
  assert.equal(s.view.petMessages, afterUpdateMsgs);
  s.advance(1); // 30s remaining -> enters urgent window -> sends 1 update to #pet
  assert.equal(s.view.petMessages, afterUpdateMsgs + 1);
});

test('删除自定义角色时，引用该角色的轻桌宠自动回退为 follow-focus', () => {
  const s = session();
  const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  s.files.set('/test/pet-cat.png', validPng);
  const imported = s.call('character:import', {
    zhName: '小橘',
    bg: '#F4A261',
    includeInAuto: true,
    poseFiles: { idle: '/test/pet-cat.png' },
  });
  assert.equal(imported.ok, true);
  const customId = imported.state.customCharacters[0].id;
  s.call('settings:update', { pet: { ...s.state().settings.pet, enabled: true, characterId: customId } });
  assert.equal(s.state().settings.pet.characterId, customId);

  const deleted = s.call('character:delete', customId, true);
  assert.equal(deleted.ok, true);
  assert.equal(s.state().settings.pet.characterId, 'follow-focus');
});

test('轻桌宠拖到副屏后拔屏立即回退主屏，缺失副屏重启也回退主屏', () => {
  const s = session();
  const secondary = {
    id: 2,
    bounds: { x: 1920, y: 0, width: 1280, height: 720 },
    workArea: { x: 1920, y: 0, width: 1280, height: 720 },
  };
  s.view.displays = [s.view.primary, secondary];
  s.call('settings:update', { pet: { enabled: true } });
  const petWin = s.pet();

  // Drag pet onto secondary display (from default 1664, 774 with cursor at 1700, 800 -> offset 36, 26)
  s.view.cursorPoint = { x: 1700, y: 800 };
  s.petSend('pet:drag-start');
  s.view.cursorPoint = { x: 2236, y: 226 };
  s.petSend('pet:drag-move');
  s.view.cursor = secondary;
  s.petCall('pet:drag-end');
  assert.deepEqual(s.disk().settings.pet.position, { x: 2200, y: 200, displayId: 2 });
  assert.deepEqual(petWin.getBounds(), { x: 2200, y: 200, width: 236, height: 250 });

  // Unplug secondary display -> pet immediately falls back to primary bottom-right
  s.view.displays = [s.view.primary];
  s.view.cursor = s.view.primary;
  s.screen.emit('display-removed');
  assert.deepEqual(petWin.getBounds(), {
    x: 1920 - 236 - 20,
    y: 1040 - 250 - 16,
    width: 236,
    height: 250,
  });

  // Restart with only primary display while saved position still references displayId 2 -> falls back to primary
  const restarted = session({ files: s.files });
  assert.deepEqual(restarted.pet().getBounds(), {
    x: 1920 - 236 - 20,
    y: 1040 - 250 - 16,
    width: 236,
    height: 250,
  });
});

test('轻桌宠右键菜单与设置页切换尺寸结果完全一致', () => {
  const fromSettings = session();
  const fromMenu = session();

  for (const s of [fromSettings, fromMenu]) {
    s.call('settings:update', { pet: { enabled: true } });
    s.view.cursorPoint = { x: 1700, y: 800 };
    s.petSend('pet:drag-start');
    s.view.cursorPoint = { x: 636, y: 526 };
    s.petSend('pet:drag-move');
    s.petCall('pet:drag-end');
  }

  // md -> lg via settings vs context menu
  fromSettings.call('settings:update', { pet: { ...fromSettings.state().settings.pet, size: 'lg' } });
  fromMenu.petCall('pet:context-menu');
  const lgMenu = fromMenu.view.lastPopupMenu
    .find(i => i.label === '桌宠尺寸')
    .submenu.find(i => i.label === '大');
  assert.ok(lgMenu);
  lgMenu.click();

  assert.deepEqual(fromSettings.pet().getBounds(), fromMenu.pet().getBounds());
  assert.deepEqual(fromSettings.disk().settings.pet.position, fromMenu.disk().settings.pet.position);
  assert.equal(fromSettings.state().settings.pet.size, 'lg');
  assert.equal(fromMenu.state().settings.pet.size, 'lg');

  // lg -> sm via settings vs context menu
  fromSettings.call('settings:update', { pet: { ...fromSettings.state().settings.pet, size: 'sm' } });
  fromMenu.petCall('pet:context-menu');
  const smMenu = fromMenu.view.lastPopupMenu
    .find(i => i.label === '桌宠尺寸')
    .submenu.find(i => i.label === '小');
  assert.ok(smMenu);
  smMenu.click();

  assert.deepEqual(fromSettings.pet().getBounds(), fromMenu.pet().getBounds());
  assert.deepEqual(fromSettings.disk().settings.pet.position, fromMenu.disk().settings.pet.position);
  assert.equal(fromSettings.state().settings.pet.size, 'sm');
  assert.equal(fromMenu.state().settings.pet.size, 'sm');
});

test('轻桌宠窗口重建后旧窗口操作与延迟就绪回调全部失效，遮罩隐藏会清理拖拽锚点', () => {
  const s = session({ deferPet: true });
  s.call('settings:update', { pet: { enabled: true } });
  const oldWin = s.pet();
  const oldSender = oldWin.webContents;
  const oldReady = s.takeReady();
  assert.equal(oldWin.isVisible(), false);

  // Destroy old window before ready-to-show, then rebuild a new window
  s.call('settings:update', { pet: { enabled: false } });
  s.call('settings:update', { pet: { enabled: true } });
  const newWin = s.pet();
  const newReady = s.takeReady();
  assert.notEqual(newWin, oldWin);

  // Firing stale ready-to-show from old window must not reveal new window
  oldReady();
  assert.equal(newWin.isVisible(), false);
  newReady();
  assert.equal(newWin.isVisible(), true);

  // Stale IPC from destroyed old window must be ignored
  const boundsBefore = newWin.getBounds();
  const posUpdatesBefore = s.view.petPositionUpdates;
  const popupsBefore = s.view.contextMenuPopups;
  const logsBefore = s.state().eventLogs.length;

  s.sendAs(oldSender, 'pet:set-ignore-mouse', false);
  assert.deepEqual(newWin.ignoreMouse, { ignore: true, forward: true });

  s.view.cursorPoint = { x: 1700, y: 800 };
  s.sendAs(oldSender, 'pet:drag-start');
  s.view.cursorPoint = { x: 300, y: 300 };
  s.sendAs(oldSender, 'pet:drag-move');
  s.callAs(oldSender, 'pet:drag-end');
  assert.equal(s.view.petPositionUpdates, posUpdatesBefore);
  assert.deepEqual(newWin.getBounds(), boundsBefore);
  assert.equal(s.disk().settings.pet.position, null);

  s.callAs(oldSender, 'pet:context-menu');
  assert.equal(s.view.contextMenuPopups, popupsBefore);
  s.callAs(oldSender, 'event:check-in', water);
  assert.equal(s.state().eventLogs.length, logsBefore);
  s.callAs(oldSender, 'event:start-timed', rest);
  assert.equal(s.state().overlay.active, false);

  // Starting an overlay mid-drag hides pet and clears drag anchor
  s.view.cursorPoint = { x: 1700, y: 800 };
  s.petSend('pet:drag-start');
  s.view.cursorPoint = { x: 900, y: 600 };
  s.petSend('pet:drag-move');
  const updatesMidDrag = s.view.petPositionUpdates;
  s.configure(false);
  s.call('event:start-timed', rest);
  assert.equal(newWin.isVisible(), false);
  s.act(s.state().overlay, 'dismiss');
  assert.equal(newWin.isVisible(), true);

  s.view.cursorPoint = { x: 800, y: 500 };
  s.petSend('pet:drag-move');
  assert.equal(s.view.petPositionUpdates, updatesMidDrag);
});

test('开发模式下检查更新返回明确提示状态而不抛错', async () => {
  const s = session();
  const next = await s.call('update:check');
  assert.equal(next.update.status, 'error');
  assert.ok(next.update.errorMessage.includes('本地开发运行模式'));
});
