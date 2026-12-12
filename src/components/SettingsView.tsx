import React, { useState } from 'react';
import {
  ArrowDownToLine,
  Bell,
  Coffee,
  Download,
  Droplets,
  Lock,
  Monitor,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CHARACTERS } from '../../shared/characters';
import { AppSettings, RuntimeState } from '../../shared/types';
import { ActiveHeroContext } from '../utils/stats';

interface SettingsViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ state, hero }) => {
  const s = state.settings;
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportTip, setExportTip] = useState('');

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
        <h2 className="text-xl font-extrabold tracking-tight">偏好设置与提醒模式</h2>
        <p className="text-xs text-white/80">
          所有更改实时生效，立即同步到后台计时引擎与系统托盘
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Water Reminder Settings */}
        <section className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Droplets className="w-4 h-4 text-sky-200" />
              <span>喝水独立计时</span>
            </h3>
            <label className="inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={s.waterEnabled}
                onChange={(e) => update({ waterEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-black/30 rounded-full peer peer-checked:bg-white transition relative after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:rounded-full after:bg-slate-800 peer-checked:after:translate-x-5 after:transition" />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-white/80 font-semibold">提醒间隔（分钟）</span>
              <input
                type="number"
                min={5}
                max={240}
                value={s.waterIntervalMin}
                onChange={(e) =>
                  update({ waterIntervalMin: Math.max(5, Math.min(240, Number(e.target.value) || 45)) })
                }
                className="mt-1.5 w-full rounded-xl bg-black/25 border border-white/25 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
              />
            </label>

            <label className="block">
              <span className="text-xs text-white/80 font-semibold">每日目标（杯）</span>
              <input
                type="number"
                min={1}
                max={30}
                value={s.dailyWaterGoalCups}
                onChange={(e) =>
                  update({ dailyWaterGoalCups: Math.max(1, Math.min(30, Number(e.target.value) || 8)) })
                }
                className="mt-1.5 w-full rounded-xl bg-black/25 border border-white/25 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
              />
            </label>
          </div>
        </section>

        {/* Break Reminder Settings */}
        <section className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Coffee className="w-4 h-4 text-pink-200" />
              <span>休息独立计时</span>
            </h3>
            <label className="inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={s.breakEnabled}
                onChange={(e) => update({ breakEnabled: e.target.checked })}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-black/30 rounded-full peer peer-checked:bg-white transition relative after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:rounded-full after:bg-slate-800 peer-checked:after:translate-x-5 after:transition" />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-xs text-white/80 font-semibold">工作间隔（分钟）</span>
              <input
                type="number"
                min={5}
                max={240}
                value={s.breakIntervalMin}
                onChange={(e) =>
                  update({ breakIntervalMin: Math.max(5, Math.min(240, Number(e.target.value) || 60)) })
                }
                className="mt-1.5 w-full rounded-xl bg-black/25 border border-white/25 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
              />
            </label>

            <label className="block">
              <span className="text-xs text-white/80 font-semibold">每次休息时长（分钟）</span>
              <input
                type="number"
                min={1}
                max={60}
                value={s.breakDurationMin}
                onChange={(e) =>
                  update({ breakDurationMin: Math.max(1, Math.min(60, Number(e.target.value) || 5)) })
                }
                className="mt-1.5 w-full rounded-xl bg-black/25 border border-white/25 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
              />
            </label>
          </div>
        </section>

        {/* Reminder Intensity & Preview */}
        <section className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-200" />
            <span>提醒强度与弹窗体验</span>
          </h3>

          <div className="space-y-3">
            <div className="flex items-center justify-between rounded-2xl bg-black/15 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-bold">开启全屏护眼休息遮罩</div>
                <div className="text-[11px] text-white/75">
                  关闭时默认仅右下角轻弹窗，不遮挡工作画面
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.useFullscreenOverlay}
                onChange={(e) =>
                  update({
                    useFullscreenOverlay: e.target.checked,
                    strictMode: e.target.checked ? s.strictMode : false,
                  })
                }
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </div>

            <div
              className={`flex items-center justify-between rounded-2xl bg-black/15 px-3.5 py-2.5 transition ${
                s.useFullscreenOverlay ? 'opacity-100' : 'opacity-45 pointer-events-none'
              }`}
            >
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-200" />
                  <span>严格不可跳过模式（泡泡队长督导）</span>
                </div>
                <div className="text-[11px] text-white/75">
                  全屏休息期间隐藏跳过按钮（紧急退出：Ctrl+Shift+Alt+E）
                </div>
              </div>
              <input
                type="checkbox"
                checked={s.strictMode}
                disabled={!s.useFullscreenOverlay}
                onChange={(e) => update({ strictMode: e.target.checked })}
                className="w-4 h-4 accent-white cursor-pointer"
              />
            </div>
          </div>

          <div className="pt-1 flex flex-wrap gap-2">
            <button
              onClick={() => window.sipApi.triggerTestToast('water')}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-bold transition"
            >
              预览喝水轻弹窗
            </button>
            <button
              onClick={() => window.sipApi.triggerTestToast('break')}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-bold transition"
            >
              预览休息轻弹窗
            </button>
            <button
              onClick={() => window.sipApi.triggerTestOverlay()}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-xs font-bold transition"
            >
              预览全屏遮罩
            </button>
          </div>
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
              <span>{confirmClear ? '再次点击确认清空全部记录' : '清空历史记录'}</span>
            </button>
          </div>
          {exportTip && <div className="text-[11px] text-emerald-200">{exportTip}</div>}
        </section>

        {/* Character Roster Selection */}
        <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-sm font-extrabold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-200" />
              <span>TOONHUB 3D 陪伴角色模式</span>
            </h3>
            <div className="flex items-center rounded-xl bg-black/25 p-1 border border-white/15 text-xs font-bold">
              <button
                onClick={() => update({ characterMode: 'auto' })}
                className={`px-3 py-1 rounded-lg transition ${
                  s.characterMode === 'auto' ? 'bg-white text-slate-900' : 'text-white/80'
                }`}
              >
                自动场景切换
              </button>
              <button
                onClick={() => update({ characterMode: 'locked' })}
                className={`px-3 py-1 rounded-lg transition flex items-center gap-1 ${
                  s.characterMode === 'locked' ? 'bg-white text-slate-900' : 'text-white/80'
                }`}
              >
                <Lock className="w-3 h-3" /> 锁定本命角色
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {CHARACTERS.map((c) => {
              const isSelected = s.characterMode === 'locked' && s.lockedCharacterId === c.id;
              return (
                <button
                  key={c.id}
                  onClick={() => update({ characterMode: 'locked', lockedCharacterId: c.id })}
                  className={`group rounded-2xl p-3 text-left border transition flex flex-col items-center ${
                    isSelected
                      ? 'border-white bg-white/25 shadow-lg scale-[1.02]'
                      : 'border-white/20 bg-black/15 hover:bg-white/15'
                  }`}
                >
                  <img
                    src={c.src}
                    alt={c.name}
                    className="h-24 w-auto object-contain drop-shadow-md group-hover:scale-105 transition"
                    draggable={false}
                  />
                  <div className="mt-2 text-xs font-extrabold">{c.zhName}</div>
                  <div className="text-[10px] text-white/75">{c.roleTag}</div>
                </button>
              );
            })}
          </div>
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
              <p className="mt-1 text-xs text-emerald-200 font-semibold">
                当前已是最新版本！
              </p>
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
