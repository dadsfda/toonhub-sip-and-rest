import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Clock,
  Edit3,
  Monitor,
  Pin,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EVENT_PRESET_TEMPLATES,
  EventPresetTemplate,
  formatScheduleSummary,
  getEffectiveDailyGoal,
  getExtraDailyGoalToday,
  isEventStoppedToday,
  resolveEventCharacter,
} from '../../shared/events';
import { ReminderEvent, ReminderEventDraft, RuntimeState } from '../../shared/types';
import { ActiveHeroContext, formatCountdown, getTodayCompletedCount } from '../utils/stats';
import { EventEditorModal } from './EventEditorModal';
import { EventIcon } from './EventIcon';

interface EventsViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
}

const BLANK_DRAFT: ReminderEventDraft = {
  name: '',
  enabled: true,
  pinned: false,
  schedule: { type: 'interval', intervalMin: 45 },
  completion: {
    mode: 'check_in',
    dailyGoal: 1,
    unit: '次',
    actionLabel: '完成打卡 +1',
  },
  presentation: {
    style: 'toast',
    strictMode: false,
    snoozeMinutes: 5,
    snoozeLimit: null,
    previewSeconds: 30,
  },
  visual: {
    icon: 'bell',
    characterId: 'auto',
    promptText: '',
    subText: '',
  },
};

export const EventsView: React.FC<EventsViewProps> = ({ state, hero }) => {
  const [editorState, setEditorState] = useState<{
    mode: 'create' | 'edit';
    draft: ReminderEventDraft;
    editingEvent?: ReminderEvent;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const events = [...state.events].sort((a, b) => a.order - b.order);

  const openCreateBlank = () => {
    setEditorState({
      mode: 'create',
      draft: BLANK_DRAFT,
    });
  };

  const openCreateFromTemplate = (tpl: EventPresetTemplate) => {
    setEditorState({
      mode: 'create',
      draft: tpl.draft,
    });
  };

  const openEdit = (ev: ReminderEvent) => {
    setEditorState({
      mode: 'edit',
      editingEvent: ev,
      draft: {
        name: ev.name,
        enabled: ev.enabled,
        pinned: ev.pinned,
        schedule: ev.schedule,
        completion: ev.completion,
        presentation: ev.presentation,
        visual: ev.visual,
      },
    });
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= events.length) return;
    const ids = events.map((e) => e.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    window.sipApi.reorderEvents(ids);
  };

  const handleDelete = async (ev: ReminderEvent) => {
    if (ev.builtIn) return;
    if (confirmDeleteId !== ev.id) {
      setConfirmDeleteId(ev.id);
      setTimeout(() => setConfirmDeleteId((cur) => (cur === ev.id ? null : cur)), 3500);
      return;
    }
    await window.sipApi.deleteEvent(ev.id);
    setConfirmDeleteId(null);
  };

  return (
    <div
      className="flex-1 overflow-y-auto px-7 pb-8 pt-3 text-white transition-colors duration-500"
      style={{
        background: `linear-gradient(160deg, ${hero.character.bg} 0%, ${hero.character.bgDeep} 100%)`,
      }}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight">提醒事件工坊</h2>
          <p className="text-xs text-white/80">
            统一管理内置与自定义提醒，支持循环间隔、每日固定时段、全屏遮罩与专属 3D 陪伴角色
          </p>
        </div>

        <button
          onClick={openCreateBlank}
          className="px-4 py-2.5 rounded-2xl bg-white text-slate-900 hover:scale-[1.02] active:scale-[0.98] font-extrabold text-xs shadow-lg flex items-center gap-1.5 transition"
        >
          <Plus className="w-4 h-4" />
          <span>新建提醒事件</span>
        </button>
      </div>

      {/* Quick Preset Templates */}
      <section className="mb-5 rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
        <div className="flex items-center justify-between mb-3">
          <div className="text-xs font-extrabold flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-200" />
            <span>常用提醒模板（点击快速预填创建）</span>
          </div>
        </div>
        <div className="flex items-center gap-2.5 overflow-x-auto pb-1">
          {EVENT_PRESET_TEMPLATES.map((tpl) => (
            <button
              key={tpl.key}
              onClick={() => openCreateFromTemplate(tpl)}
              className="shrink-0 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/20 px-3.5 py-2.5 text-left transition flex items-center gap-2.5 group"
            >
              <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0 group-hover:scale-105 transition">
                <EventIcon icon={tpl.draft.visual.icon} className="w-4 h-4" />
              </span>
              <div>
                <div className="text-xs font-extrabold flex items-center gap-1">
                  <span>{tpl.draft.name}</span>
                  <Plus className="w-3 h-3 opacity-70" />
                </div>
                <div className="text-[10px] text-white/75">{tpl.tag}</div>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Event List */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {events.map((ev, index) => {
          const rt = state.eventRuntime[ev.id];
          const todayCount = getTodayCompletedCount(state.eventLogs, ev.id);
          const effectiveGoal = getEffectiveDailyGoal(ev, state.dailyGoalOverrides);
          const extraGoal = getExtraDailyGoalToday(ev, state.dailyGoalOverrides);
          const stoppedToday = Boolean(rt?.goalStoppedToday || isEventStoppedToday(ev, state.dailyGoalOverrides));
          const char = resolveEventCharacter(ev, undefined, state.customCharacters);

          return (
            <div
              key={ev.id}
              className={`rounded-3xl bg-black/20 border backdrop-blur-md p-5 flex flex-col justify-between gap-4 transition ${
                ev.enabled ? 'border-white/25' : 'border-white/10 opacity-75'
              }`}
            >
              {/* Top Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border border-white/25 shadow-inner relative overflow-hidden"
                    style={{ backgroundColor: `${char.bg}99` }}
                  >
                    <EventIcon icon={ev.visual.icon} className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <h3 className="text-sm font-extrabold truncate">{ev.name}</h3>
                      {ev.builtIn && (
                        <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-[10px] font-bold">
                          内置
                        </span>
                      )}
                      {ev.pinned && (
                        <span className="rounded-md bg-amber-300/25 text-amber-100 px-1.5 py-0.5 text-[10px] font-bold inline-flex items-center gap-0.5">
                          <Pin className="w-2.5 h-2.5" /> 置顶
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-white/80 line-clamp-1">{ev.visual.promptText}</p>
                  </div>
                </div>

                {/* Enable Switch */}
                <label className="inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={ev.enabled}
                    onChange={(e) => window.sipApi.toggleEventEnabled(ev.id, e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-black/35 rounded-full peer peer-checked:bg-white transition relative after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:rounded-full after:bg-slate-800 peer-checked:after:translate-x-5 after:transition" />
                </label>
              </div>

              {/* Metadata Pills */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 rounded-xl bg-black/20 border border-white/15 px-2.5 py-1 font-semibold">
                  <Clock className="w-3 h-3 text-sky-200" />
                  <span>{formatScheduleSummary(ev.schedule)}</span>
                </span>

                <span className="inline-flex items-center gap-1 rounded-xl bg-black/20 border border-white/15 px-2.5 py-1 font-semibold">
                  {ev.completion.mode === 'timed' ? (
                    <span>
                      时长 {ev.completion.durationMin} 分钟
                      {effectiveGoal > 0 ? ` · ${todayCount}/${effectiveGoal} ${ev.completion.unit}` : ''}
                    </span>
                  ) : effectiveGoal > 0 ? (
                    <span>
                      目标 {todayCount}/{effectiveGoal} {ev.completion.unit}
                      {extraGoal > 0 ? `（含临时+${extraGoal}）` : ''}
                    </span>
                  ) : (
                    <span>今日已打卡 {todayCount} {ev.completion.unit}</span>
                  )}
                </span>

                <span className="inline-flex items-center gap-1 rounded-xl bg-black/20 border border-white/15 px-2.5 py-1 font-semibold">
                  {ev.presentation.style === 'overlay' ? (
                    <>
                      {ev.presentation.strictMode ? (
                        <ShieldAlert className="w-3 h-3 text-amber-200" />
                      ) : (
                        <Monitor className="w-3 h-3 text-emerald-200" />
                      )}
                      <span>
                        {ev.presentation.strictMode ? '严格全屏遮罩' : '全屏遮罩'}
                        {ev.completion.mode === 'timed' && ev.schedule.type === 'interval' && ev.presentation.previewSeconds !== 30
                          ? `（${ev.presentation.previewSeconds === 0 ? '无预告' : `预告${ev.presentation.previewSeconds}秒`}）`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <>
                      <Bell className="w-3 h-3 text-pink-200" />
                      <span>轻弹窗</span>
                    </>
                  )}
                </span>

                <span className="inline-flex items-center gap-1.5 rounded-xl bg-black/20 border border-white/15 px-2 py-0.5 font-semibold">
                  <img
                    src={char.src}
                    alt={char.name}
                    className="h-4 w-4 object-contain"
                    draggable={false}
                  />
                  <span>
                    {ev.visual.characterId === 'auto' ? '每次随机' : char.zhName}
                  </span>
                </span>
              </div>

              {/* Bottom Status & Action Bar */}
              <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                <div className="text-[11px] font-semibold text-white/75">
                  {!ev.enabled ? (
                    <span>已暂停启用</span>
                  ) : stoppedToday ? (
                    <span>今日已达标，已停止（明日恢复）</span>
                  ) : rt?.idle ? (
                    <span>离席中，返回后重新计时</span>
                  ) : rt?.workPaused ? (
                    <span>非工作时段，已冻结</span>
                  ) : state.paused ? (
                    <span>{state.pauseLabel}</span>
                  ) : rt?.nextTimeLabel && ev.schedule.type === 'daily' ? (
                    <span>
                      下次提醒：{rt.nextTimeLabel}（{formatCountdown(rt.remainingSec)}）
                    </span>
                  ) : (
                    <span>下次倒计时：{formatCountdown(rt?.remainingSec)}</span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => handleMove(index, -1)}
                    disabled={index === 0}
                    className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 transition"
                    title="上移排序"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleMove(index, 1)}
                    disabled={index === events.length - 1}
                    className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-30 transition"
                    title="下移排序"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      window.sipApi.updateEvent(ev.id, { pinned: !ev.pinned })
                    }
                    className={`p-1.5 rounded-xl transition ${
                      ev.pinned
                        ? 'bg-amber-300/30 text-amber-100'
                        : 'bg-white/10 hover:bg-white/20 text-white/75'
                    }`}
                    title={ev.pinned ? '取消首页置顶' : '置顶到首页与托盘'}
                  >
                    <Pin className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() =>
                      ev.presentation.style === 'overlay'
                        ? window.sipApi.triggerTestOverlay(ev.id)
                        : window.sipApi.triggerTestToast(ev.id)
                    }
                    className="px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold transition"
                    title="立即预览此事件的提醒效果"
                  >
                    预览
                  </button>
                  <button
                    onClick={() => openEdit(ev)}
                    className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-[11px] font-bold flex items-center gap-1 transition"
                  >
                    <Edit3 className="w-3 h-3" />
                    <span>编辑</span>
                  </button>
                  {ev.builtIn ? (
                    <button
                      onClick={() => window.sipApi.resetBuiltInEvent(ev.id)}
                      className="p-1.5 rounded-xl bg-black/25 hover:bg-white/20 text-white/80 transition"
                      title="恢复内置事件默认设置"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  ) : (
                    <button
                      onClick={() => handleDelete(ev)}
                      className={`px-2 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1 transition ${
                        confirmDeleteId === ev.id
                          ? 'bg-rose-500 text-white'
                          : 'bg-black/25 hover:bg-rose-500/75 text-white/80'
                      }`}
                      title="删除自定义事件"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {confirmDeleteId === ev.id && <span>确认删除</span>}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Create / Edit Modal */}
      {editorState && (
        <EventEditorModal
          mode={editorState.mode}
          initialDraft={editorState.draft}
          editingEvent={editorState.editingEvent}
          customCharacters={state.customCharacters}
          onClose={() => setEditorState(null)}
          onSave={async (draft) => {
            if (editorState.mode === 'create') {
              await window.sipApi.createEvent(draft);
            } else if (editorState.editingEvent) {
              await window.sipApi.updateEvent(editorState.editingEvent.id, draft);
            }
          }}
        />
      )}
    </div>
  );
};
