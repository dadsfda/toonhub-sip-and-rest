import React, { useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Bell,
  Clock,
  Download,
  Monitor,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { CHARACTERS } from '../../shared/characters';
import { WEEKDAY_LABELS, WORK_WEEKDAYS } from '../../shared/events';
import { PET_SIZE_SPECS } from '../../shared/pet';
import {
  AppSettings,
  DEFAULT_PET_SETTINGS,
  DEFAULT_WORK_HOURS,
  PetSettings,
  PetSize,
  RuntimeState,
  WorkHoursRule,
} from '../../shared/types';
import { ActiveHeroContext } from '../utils/stats';
import { CustomCharacterSection } from './CustomCharacterSection';

interface SettingsViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
  onOpenEvents: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({ state, hero, onOpenEvents }) => {
  const s = state.settings;
  const pet: PetSettings = s.pet ?? DEFAULT_PET_SETTINGS;
  const workHours = Array.isArray(s.workHours) ? s.workHours : [];
  const displays = Array.isArray(state.displays) ? state.displays : [];
  const customCharacters = Array.isArray(state.customCharacters) ? state.customCharacters : [];
  const [confirmClear, setConfirmClear] = useState(false);
  const [exportTip, setExportTip] = useState('');

  const enabledCount = state.events.filter((e) => e.enabled).length;

  const update = (partial: Partial<AppSettings>) => {
    window.sipApi.updateSettings(partial);
  };

  const updatePet = (patch: Partial<PetSettings>) => {
    update({ pet: { ...pet, ...patch } });
  };

  const updateWorkRule = (index: number, patch: Partial<WorkHoursRule>) => {
    const next = workHours.map((r, i) => (i === index ? { ...r, ...patch } : r));
    update({ workHours: next });
  };

  const toggleRuleWeekday = (index: number, day: number) => {
    const cur = workHours[index]?.weekdays ?? [];
    const nextDays = cur.includes(day)
      ? cur.filter((d) => d !== day)
      : [...cur, day].sort();
    if (!nextDays.length) return;
    updateWorkRule(index, { weekdays: nextDays });
  };

  const addWorkRule = () => {
    update({
      workHours: [
        ...workHours,
        { weekdays: [...WORK_WEEKDAYS], start: '09:00', end: '18:00' },
      ],
    });
  };

  const removeWorkRule = (index: number) => {
    update({ workHours: workHours.filter((_, i) => i !== index) });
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
        <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 p-5 space-y-4">
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Monitor className="w-4 h-4 text-emerald-200" />智能提醒
          </h3>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold">
                离开电脑后重新计算休息时间
                <input type="checkbox" className="w-4 h-4 accent-white cursor-pointer"
                  checked={s.idleBreakEnabled} onChange={e => update({ idleBreakEnabled: e.target.checked })} />
              </label>
              {s.idleBreakEnabled && (
                <label className="flex items-center gap-2 text-xs">
                  连续无操作
                  <input type="number" min={1} max={60} step={1} key={s.idleBreakMinutes}
                    defaultValue={s.idleBreakMinutes}
                    className="w-16 rounded-lg bg-white/15 border border-white/20 px-2 py-1"
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                    onBlur={e => {
                      const v = e.target.valueAsNumber;
                      const minutes = Number.isFinite(v) ? Math.min(60, Math.max(1, Math.round(v))) : s.idleBreakMinutes;
                      e.target.value = String(minutes);
                      if (minutes !== s.idleBreakMinutes) update({ idleBreakMinutes: minutes });
                    }} />
                  分钟后视为离席
                </label>
              )}
              <p className="text-[11px] text-white/80 leading-relaxed">
                仅重算内置护眼休息的间隔，不自动打卡。阅读或看视频时也可能被判定为离席。
              </p>
            </div>
            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold">
                弹窗和预告位置
                <select value={s.toastPlacement} className="rounded-lg bg-white px-2 py-1.5 text-slate-800"
                  onChange={e => {
                    const val = e.target.value;
                    if (val === 'cursor' || val === 'display') {
                      update({
                        toastPlacement: val,
                        ...(val === 'display' && (s.toastDisplayId === null || s.toastDisplayId === undefined) && displays[0]
                          ? { toastDisplayId: displays[0].id }
                          : {}),
                      });
                    } else {
                      update({ toastPlacement: 'primary' });
                    }
                  }}>
                  <option value="primary">主屏</option>
                  <option value="cursor">鼠标所在屏幕</option>
                  <option value="display">指定显示器</option>
                </select>
              </label>
              {s.toastPlacement === 'display' && (
                <label className="flex items-center justify-between gap-2 text-xs">
                  目标屏幕
                  <select
                    value={s.toastDisplayId ?? ''}
                    className="rounded-lg bg-white px-2 py-1 text-slate-800 max-w-[200px]"
                    onChange={(e) => update({ toastDisplayId: Number(e.target.value) || null })}
                  >
                    {displays.map((d) => (
                      <option key={d.id} value={d.id}>{d.label}</option>
                    ))}
                  </select>
                </label>
              )}
              <p className="text-[11px] text-white/80 leading-relaxed">
                从下一条提醒开始生效。显示后弹窗固定在原处；指定屏幕断开时自动回退主屏。
              </p>
            </div>

            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold">
                跟随 Windows 系统勿扰
                <input type="checkbox" className="w-4 h-4 accent-white cursor-pointer"
                  checked={Boolean(s.dndSyncEnabled)} onChange={e => update({ dndSyncEnabled: e.target.checked })} />
              </label>
              <p className="text-[11px] text-white/80 leading-relaxed">
                检测到系统勿扰 / 专注模式开启时暂缓新提醒。不会解除你的手动暂停，也不中断已开始的严格遮罩。关闭时不常驻任何后台检测进程。
              </p>
            </div>

            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold">
                全屏遮罩覆盖范围
                <select value={s.overlayScope ?? 'primary'} className="rounded-lg bg-white px-2 py-1.5 text-slate-800"
                  onChange={e => update({ overlayScope: e.target.value === 'all' ? 'all' : 'primary' })}>
                  <option value="primary">仅主屏</option>
                  <option value="all">覆盖所有屏幕</option>
                </select>
              </label>
              <p className="text-[11px] text-white/80 leading-relaxed">
                多屏模式下仅主操作屏显示操作按钮，副屏显示同步倒计时；紧急退出 Ctrl+Shift+Alt+E 同时关闭全部遮罩。
              </p>
            </div>
          </div>
          <p className="text-xs text-white/80">锁屏或休眠时自动暂停。右键托盘图标可定时暂停，完全退出应用后暂停失效。</p>
        </section>

        {/* Work & Lunch Hours */}
        <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Clock className="w-4 h-4 text-sky-200" />
                工作与午休时段
              </h3>
              <p className="mt-1 text-[11px] text-white/75">
                开启后仅在时段内推进<strong>间隔型提醒</strong>（如喝水、护眼休息），午休期间冻结剩余秒数；每日固定时间事件照常提醒。
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-white cursor-pointer"
                checked={Boolean(s.workHoursEnabled)}
                onChange={(e) => update({ workHoursEnabled: e.target.checked })}
              />
              启用时段限制
            </label>
          </div>

          {Boolean(s.workHoursEnabled) && (
            <div className="space-y-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => update({ workHours: DEFAULT_WORK_HOURS.map((r) => ({ ...r, weekdays: [...r.weekdays] })) })}
                  className="px-3 py-1 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold transition"
                >
                  套用预设：工作日 09:00–12:00 / 13:30–18:00
                </button>
                <button
                  type="button"
                  onClick={addWorkRule}
                  className="px-3 py-1 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold inline-flex items-center gap-1 transition"
                >
                  <Plus className="w-3 h-3" /> 添加时段
                </button>
              </div>

              {workHours.length === 0 && (
                <p className="text-[11px] text-amber-200 font-semibold">
                  当前未配置任何时段，所有间隔提醒将处于冻结状态。请添加时段或点击预设按钮。
                </p>
              )}

              {workHours.map((rule, idx) => (
                <div key={idx} className="rounded-2xl bg-black/15 p-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {WEEKDAY_LABELS.map((w) => (
                      <button
                        key={w.value}
                        type="button"
                        onClick={() => toggleRuleWeekday(idx, w.value)}
                        className={`w-6 h-6 rounded-lg text-[11px] font-bold transition ${
                          rule.weekdays.includes(w.value)
                            ? 'bg-white text-slate-900'
                            : 'bg-white/10 text-white/65 hover:bg-white/20'
                        }`}
                      >
                        {w.short}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <input
                      type="time"
                      value={rule.start}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v && v < rule.end) updateWorkRule(idx, { start: v });
                      }}
                      className="rounded-lg bg-white text-slate-800 px-2 py-1 text-xs font-semibold"
                    />
                    <span>至</span>
                    <input
                      type="time"
                      value={rule.end}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v && v > rule.start) updateWorkRule(idx, { end: v });
                      }}
                      className="rounded-lg bg-white text-slate-800 px-2 py-1 text-xs font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => removeWorkRule(idx)}
                      title="删除此时段"
                      className="p-1.5 rounded-lg bg-black/25 hover:bg-rose-500/70 transition"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Desktop Pet Mode */}
        <section className="lg:col-span-2 rounded-3xl bg-black/20 border border-white/20 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-amber-200" />
                轻桌宠常驻模式
              </h3>
              <p className="mt-1 text-[11px] text-white/75">
                在桌面角落常驻迷你 3D 角色陪伴：悬停挥手并浮出快捷打卡胶囊，单击说台词，双击打开主界面，支持拖拽吸附与右键菜单。
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                className="w-4 h-4 accent-white cursor-pointer"
                checked={pet.enabled}
                onChange={(e) => updatePet({ enabled: e.target.checked })}
              />
              开启轻桌宠
            </label>
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <label className="flex items-center justify-between gap-2 text-xs font-bold">
                桌宠角色
                <select
                  value={pet.characterId}
                  onChange={(e) => updatePet({ characterId: e.target.value })}
                  className="rounded-lg bg-white px-2 py-1.5 text-slate-800 max-w-[170px]"
                >
                  <option value="follow-focus">跟随今日焦点事件</option>
                  {CHARACTERS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.zhName}
                    </option>
                  ))}
                  {customCharacters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.zhName}（自定义）
                    </option>
                  ))}
                </select>
              </label>
              <p className="text-[11px] text-white/80 leading-relaxed">
                仅控制桌面小人外观，不影响各事件单独设置的提醒弹窗角色。
              </p>
            </div>

            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span>桌宠尺寸</span>
                <div className="inline-flex items-center gap-1 rounded-xl bg-black/25 p-1">
                  {(['sm', 'md', 'lg'] as PetSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => updatePet({ size: sz })}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition ${
                        pet.size === sz
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-white/80 hover:text-white'
                      }`}
                    >
                      {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-[11px] text-white/80 leading-relaxed">
                当前档位：{PET_SIZE_SPECS[pet.size].label}（透明空白区点击穿透，不干扰桌面操作）。
              </p>
            </div>

            <div className="rounded-2xl bg-black/15 p-3.5 space-y-2.5">
              <label className="flex items-center justify-between gap-2 text-xs font-bold cursor-pointer">
                窗口置顶显示
                <input
                  type="checkbox"
                  className="w-4 h-4 accent-white cursor-pointer"
                  checked={pet.alwaysOnTop}
                  onChange={(e) => updatePet({ alwaysOnTop: e.target.checked })}
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-white/80">全屏休息遮罩时自动避让隐藏</span>
                <button
                  type="button"
                  onClick={() => window.sipApi.resetPetPosition()}
                  className="shrink-0 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold inline-flex items-center gap-1 transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  重置位置
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Custom Character Workshop */}
        <CustomCharacterSection customCharacters={customCharacters} />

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
