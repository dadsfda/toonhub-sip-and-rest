import React, { useEffect, useState } from 'react';
import { ArrowDownToLine, BarChart3, Bell, Home, RefreshCw, Settings } from 'lucide-react';
import { createDefaultBuiltInEvents } from '../shared/events';
import { DEFAULT_SETTINGS, RuntimeState } from '../shared/types';
import { resolveActiveHero } from './utils/stats';
import { HeroHome } from './components/HeroHome';
import { EventsView } from './components/EventsView';
import { DashboardView } from './components/DashboardView';
import { SettingsView } from './components/SettingsView';
import { ToastView } from './components/ToastView';
import { OverlayView } from './components/OverlayView';
import { PetView } from './components/PetView';

const INITIAL_STATE: RuntimeState = {
  paused: false,
  userPaused: false,
  pauseUntil: null,
  pauseLabel: '',
  dndActive: false,
  outsideWorkHours: false,
  nextWorkStartAt: null,
  eventRuntime: {},
  activeToast: null,
  preview: null,
  feedback: null,
  pendingToastCount: 0,
  overlay: {
    active: false,
    eventId: null,
    remainingSec: 0,
    totalSec: 5 * 60,
    strictMode: false,
  },
  celebrateUntil: 0,
  celebrateEventId: null,
  update: {
    status: 'idle',
    currentVersion: '1.0.0',
  },
  settings: DEFAULT_SETTINGS,
  events: createDefaultBuiltInEvents(),
  eventLogs: [],
  dailyGoalOverrides: {},
  customCharacters: [],
  displays: [],
};

type TabId = 'home' | 'events' | 'dashboard' | 'settings';

export const App: React.FC = () => {
  const [state, setState] = useState<RuntimeState>(INITIAL_STATE);
  const [activeTab, setActiveTab] = useState<TabId>('home');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const route = window.location.hash.replace('#', '') || 'main';

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;

    if (window.sipApi) {
      window.sipApi.getState().then((s) => {
        setState(s);
        setNowMs(Date.now());
      });
      unsubscribe = window.sipApi.onStateChange((next) => {
        setState(next);
        setNowMs(Date.now());
      });
    }

    return () => {
      unsubscribe?.();
    };
  }, []);

  if (route === 'toast') {
    return <ToastView state={state} />;
  }

  if (route === 'overlay') {
    return <OverlayView state={state} />;
  }

  if (route === 'overlay-mirror') {
    return <OverlayView state={state} mirror />;
  }

  if (route === 'pet') {
    return <PetView state={state} />;
  }

  const hero = resolveActiveHero(state, nowMs);

  return (
    <div
      className="w-full h-full flex flex-col overflow-hidden transition-colors duration-500"
      style={{ backgroundColor: hero.character.bg }}
    >
      {/* Frameless Custom Titlebar + Top Nav */}
      <header className="app-drag relative z-30 h-11 px-5 pr-36 flex items-center justify-between text-white shrink-0">
        <div className="flex items-center gap-2 font-display tracking-wider text-base">
          <span>TOONHUB</span>
          <span className="font-sans text-[11px] font-bold opacity-80 tracking-normal">
            SIP &amp; REST
          </span>
        </div>

        <nav className="app-no-drag flex items-center gap-1 rounded-full bg-black/20 p-1 border border-white/20 backdrop-blur-md">
          <button
            onClick={() => setActiveTab('home')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'home'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <Home className="w-3.5 h-3.5" />
            <span>今日陪伴</span>
          </button>
          <button
            onClick={() => setActiveTab('events')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'events'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>提醒事件</span>
          </button>
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'dashboard'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span>健康看板</span>
          </button>
          <button
            onClick={() => setActiveTab('settings')}
            className={`px-3.5 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 transition ${
              activeTab === 'settings'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-white/85 hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>设置</span>
          </button>
        </nav>
      </header>

      {/* Auto-Update Notification Banner */}
      {(state.update.status === 'available' ||
        state.update.status === 'downloading' ||
        state.update.status === 'downloaded') && (
        <div className="relative z-30 mx-5 mb-1.5 rounded-2xl bg-slate-900/80 text-white border border-white/25 backdrop-blur-md px-4 py-2 flex items-center justify-between gap-3 text-xs shadow-lg">
          <div className="flex items-center gap-2 font-semibold">
            <ArrowDownToLine className="w-4 h-4 text-sky-300 shrink-0" />
            {state.update.status === 'available' && (
              <span>
                发现新版本 v{state.update.latestVersion}（当前 v{state.update.currentVersion}）
              </span>
            )}
            {state.update.status === 'downloading' && (
              <span>
                正在下载新版本 v{state.update.latestVersion}... {state.update.progressPercent ?? 0}%
              </span>
            )}
            {state.update.status === 'downloaded' && (
              <span>新版本 v{state.update.latestVersion} 已下载完成，重启即可生效！</span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {state.update.status === 'available' && (
              <button
                onClick={() => window.sipApi.downloadUpdate()}
                className="px-3 py-1 rounded-xl bg-white text-slate-900 font-extrabold hover:scale-[1.02] transition"
              >
                立即下载更新
              </button>
            )}
            {state.update.status === 'downloading' && (
              <div className="w-28 h-2 rounded-full bg-white/20 overflow-hidden">
                <div
                  className="h-full bg-sky-300 transition-all duration-300"
                  style={{ width: `${state.update.progressPercent ?? 0}%` }}
                />
              </div>
            )}
            {state.update.status === 'downloaded' && (
              <button
                onClick={() => window.sipApi.installUpdateNow()}
                className="px-3 py-1 rounded-xl bg-emerald-400 text-slate-950 font-extrabold hover:scale-[1.02] transition flex items-center gap-1"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>立即重启安装</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      {activeTab === 'home' && (
        <HeroHome state={state} hero={hero} onOpenEvents={() => setActiveTab('events')} />
      )}
      {activeTab === 'events' && <EventsView state={state} hero={hero} />}
      {activeTab === 'dashboard' && <DashboardView state={state} hero={hero} />}
      {activeTab === 'settings' && (
        <SettingsView state={state} hero={hero} onOpenEvents={() => setActiveTab('events')} />
      )}
    </div>
  );
};

export default App;
