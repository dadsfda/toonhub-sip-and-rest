import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Download,
  Monitor,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { AppSettings, RuntimeState } from '../../shared/types';
import { ActiveHeroContext } from '../utils/stats';

interface SettingsViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
  onOpenEvents: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ state, hero, onOpenEvents }) => {
  const s = state.settings;
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportTip, setExportTip] = useState('');

  const enabledCount = state.events.filter((e) => e.enabled).length;

  const update = (partial: Partial<AppSettings>) => {
    window.sipApi.updateSettings(partial);
  };

  const handleExport = async () => {
    const res = await window.sipApi.exportLogs();
    if (!res.canceled && res.filePath) {
      setExportTip(`已导出至：${res.filePath}`);
      setTimeout(() => setExportTip(''), 4000);
    }
  };

  const handleClear = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      setTimeout(() => setConfirmClear(false), 4000);
      return;
    }
    await window.sipApi.clearAllLogs();
    setConfirmClear(false);
  };

  return (
    <div
      className="flex-1 overflow-y-auto px-7 pb-8 pt-3 text-white transition-colors duration-500"
      style={{
        background: `linear-gradient(160deg, ${hero.character.bg} 0%, ${hero.character.bgDeep} 100%)`,
      }}
    >
      <div className="mb-5">
        <h2 className="text-xl font-extrabold tracking-tight">系统与数据设置</h2>
        <p className="text-xs text-white/80">
          管理开机自启、系统托盘、数据备份与自动更新；角色与提醒规则请在「提醒事件」中按事件单独定制
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Shortcut Card to Events Manager */}
        <section className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 flex flex-col justify-between gap-4">
          <div>
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Bell className="w-4 h-4 text-amber-200" />
              <span>提醒事件与 3D 角色定制</span>
            </h3>
            <p className="mt-2 text-xs text-white/80 leading-relaxed">
              当前共有 <span className="font-extrabold text-white">{state.events.length}</span>{' '}
              个提醒事件（已启用{' '}
              <span className="font-extrabold text-white">{enabledCount}</span>{' '}
              项）。每个事件都可在「提醒事件」页自由设置触发规则、文案、提醒强度与专属出镜 3D 角色（或每次随机）。
            </p>
          </div>

          <button
            onClick={onOpenEvents}
            className="self-start px-4 py-2 rounded-xl bg-white text-slate-900 hover:scale-[1.02] font-extrabold text-xs shadow flex items-center gap-1.5 transition"
          >
            <span>前往提醒事件工坊</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </section>

        {/* System Integration & Data */}
        <section className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Monitor className="w-4 h-4 text-emerald-200" />
            <span>Windows 托盘与数据管理</span>
          </h3>

          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl bg-black/15 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-bold">开机自动启动</div>
                <div className="text-[11px] text-white/75">随 Windows 登录自动启动并后台守护</div>
              </div>
              <input
                type="checkbox"
                checked={s.launchAtStartup}
                onChange={(e) => update({ launchAtStartup: e.target.checked })}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </div>

            <div className="flex items-center justify-between rounded-2xl bg-black/15 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-bold">关闭窗口最小化到系统托盘</div>
                <div className="text-[11px] text-white/75">
                  点击右上角关闭时不退出程序，继续后台定时提醒
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.minimizeToTray}
                onChange={(e) => update({ minimizeToTray: e.target.checked })}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </div>
          </div>

          <div className="pt-1 flex flex-wrap items-center gap-2">
            <button
              onClick={handleExport}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出 JSON 备份</span>
            </button>

            <button
              onClick={handleClear}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${
                confirmClear
                  ? 'bg-rose-500 text-white'
                  : 'bg-black/25 hover:bg-rose-500/70 text-white/85'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>{confirmClear ? '再次点击确认清空全部打卡记录' : '清空历史打卡记录'}</span>
            </button>
          </div>
          {exportTip && <div className="text-[11px] text-emerald-200">{exportTip}</div>}
        </section>

        {/* Version & GitHub Releases Auto-Update */}
        <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <ArrowDownToLine className="w-4 h-4 text-sky-200" />
              <span>版本与自动更新（GitHub Releases）</span>
            </h3>
            <p className="mt-1 text-xs text-white/80">
              当前版本：v{state.update.currentVersion} · 更新源：dadsfda/toonhub-sip-and-rest（启动自动检查 + 每 2 小时轮询）
            </p>
            {state.update.status === 'not-available' && (
              <p className="mt-1 text-xs text-emerald-200 font-semibold">当前已是最新版本！</p>
            )}
            {state.update.status === 'available' && (
              <p className="mt-1 text-xs text-amber-200 font-semibold">
                发现新版本 v{state.update.latestVersion}，可立即下载更新。
              </p>
            )}
            {state.update.status === 'downloading' && (
              <p className="mt-1 text-xs text-sky-200 font-semibold">
                正在下载 v{state.update.latestVersion}... {state.update.progressPercent ?? 0}%
              </p>
            )}
            {state.update.status === 'downloaded' && (
              <p className="mt-1 text-xs text-emerald-200 font-semibold">
                v{state.update.latestVersion} 已下载完成，点击右侧按钮重启安装。
              </p>
            )}
            {state.update.status === 'error' && state.update.errorMessage && (
              <p className="mt-1 text-xs text-amber-100/90">{state.update.errorMessage}</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            {state.update.status === 'available' && (
              <button
                onClick={() => window.sipApi.downloadUpdate()}
                className="px-4 py-2 rounded-xl bg-white text-slate-900 font-extrabold text-xs shadow hover:scale-[1.02] transition"
              >
                下载 v{state.update.latestVersion}
              </button>
            )}
            {state.update.status === 'downloaded' && (
              <button
                onClick={() => window.sipApi.installUpdateNow()}
                className="px-4 py-2 rounded-xl bg-emerald-300 text-slate-950 font-extrabold text-xs shadow hover:scale-[1.02] transition"
              >
                立即重启安装
              </button>
            )}
            <button
              onClick={() => window.sipApi.checkForUpdates()}
              disabled={state.update.status === 'checking' || state.update.status === 'downloading'}
              className="px-4 py-2 rounded-xl bg-white/20 hover:bg-white/30 disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 transition"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${state.update.status === 'checking' ? 'animate-spin' : ''}`}
              />
              <span>{state.update.status === 'checking' ? '正在检查...' : '检查更新'}</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};
