import React, { useState } from 'react';
import {
  Bell,
  Clock,
  Lock,
  Pin,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getAllCharacterProfiles } from '../../shared/characters';
import {
  ALL_WEEKDAYS,
  EVENT_ICON_OPTIONS,
  normalizeHHMM,
  normalizePreviewSeconds,
  normalizeSnoozeLimit,
  resolveEventCharacter,
  WEEKDAY_LABELS,
  WORK_WEEKDAYS,
} from '../../shared/events';
import {
  CharacterId,
  CustomCharacterMeta,
  EventIconId,
  PreviewSeconds,
  ReminderEvent,
  ReminderEventDraft,
} from '../../shared/types';
import { EventIcon } from './EventIcon';

interface EventEditorModalProps {
  mode: 'create' | 'edit';
  initialDraft: ReminderEventDraft;
  editingEvent?: ReminderEvent;
  customCharacters?: CustomCharacterMeta[];
  onClose: () => void;
  onSave: (draft: ReminderEventDraft) => Promise<void>;
}

function clampInt(raw: string, min: number, max: number, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '') return fallback;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, Math.round(parsed)));
}

function blockInvalidIntegerKeys(e: React.KeyboardEvent<HTMLInputElement>): void {
  if (['e', 'E', '+', '-', '.'].includes(e.key)) {
    e.preventDefault();
  }
}

export const EventEditorModal: React.FC<EventEditorModalProps> = ({
  mode,
  initialDraft,
  editingEvent,
  customCharacters = [],
  onClose,
  onSave,
}) => {
  const [name, setName] = useState(initialDraft.name);
  const [enabled, setEnabled] = useState(initialDraft.enabled);
  const [pinned, setPinned] = useState(initialDraft.pinned);

  const [scheduleType, setScheduleType] = useState<'interval' | 'daily'>(
    initialDraft.schedule.type
  );
  const [intervalMinInput, setIntervalMinInput] = useState(
    String(initialDraft.schedule.type === 'interval' ? initialDraft.schedule.intervalMin : 45)
  );
  const [dailyTimes, setDailyTimes] = useState<string[]>(
    initialDraft.schedule.type === 'daily' && initialDraft.schedule.times.length > 0
      ? initialDraft.schedule.times
      : ['09:30']
  );
  const [newTimeInput, setNewTimeInput] = useState('14:00');
  const [weekdays, setWeekdays] = useState<number[]>(
    initialDraft.schedule.type === 'daily' && initialDraft.schedule.weekdays.length > 0
      ? initialDraft.schedule.weekdays
      : [...ALL_WEEKDAYS]
  );

  const [completionMode, setCompletionMode] = useState<'check_in' | 'timed'>(
    initialDraft.completion.mode
  );
  const [dailyGoalInput, setDailyGoalInput] = useState(String(initialDraft.completion.dailyGoal));
  const [durationMinInput, setDurationMinInput] = useState(
    String(initialDraft.completion.mode === 'timed' ? initialDraft.completion.durationMin : 5)
  );
  const [unit, setUnit] = useState(initialDraft.completion.unit);
  const [actionLabel, setActionLabel] = useState(initialDraft.completion.actionLabel);

  const [presentationStyle, setPresentationStyle] = useState<'toast' | 'overlay'>(
    initialDraft.presentation.style
  );
  const [strictMode, setStrictMode] = useState(initialDraft.presentation.strictMode);
  const [snoozeLimit, setSnoozeLimit] = useState(initialDraft.presentation.snoozeLimit);
  const [previewSeconds, setPreviewSeconds] = useState<PreviewSeconds>(
    normalizePreviewSeconds(initialDraft.presentation.previewSeconds)
  );
  const [snoozeMinutesInput, setSnoozeMinutesInput] = useState(
    String(initialDraft.presentation.snoozeMinutes || 5)
  );

  const [icon, setIcon] = useState<EventIconId>(initialDraft.visual.icon);
  const [characterId, setCharacterId] = useState<CharacterId | 'auto'>(
    initialDraft.visual.characterId
  );
  const [promptText, setPromptText] = useState(initialDraft.visual.promptText);
  const [subText, setSubText] = useState(initialDraft.visual.subText ?? '');
  const [saving, setSaving] = useState(false);

  const dailyGoalMax = completionMode === 'timed' ? 30 : 50;
  const intervalMin = clampInt(intervalMinInput, 5, 240, 45);
  const durationMin = clampInt(durationMinInput, 1, 60, 5);
  const dailyGoal = clampInt(dailyGoalInput, 0, dailyGoalMax, 0);
  const snoozeMinutes = clampInt(snoozeMinutesInput, 1, 60, 5);

  const previewEvent: ReminderEvent = {
    id: editingEvent?.id ?? 'preview',
    name: name.trim() || '自定义提醒',
    enabled,
    pinned,
    order: editingEvent?.order ?? 0,
    schedule:
      scheduleType === 'interval'
        ? { type: 'interval', intervalMin }
        : { type: 'daily', times: dailyTimes, weekdays },
    completion:
      completionMode === 'timed'
        ? {
            mode: 'timed',
            durationMin,
            dailyGoal,
            unit: unit.trim() || '次',
            actionLabel: actionLabel.trim() || '开始倒计时',
          }
        : {
            mode: 'check_in',
            dailyGoal,
            unit: unit.trim() || '次',
            actionLabel: actionLabel.trim() || '完成打卡 +1',
          },
    presentation: {
      style: presentationStyle,
      strictMode: presentationStyle === 'overlay' && completionMode === 'timed' && strictMode,
      snoozeMinutes,
      snoozeLimit,
      previewSeconds,
    },
    visual: {
      icon,
      characterId,
      promptText: promptText.trim() || `该「${name.trim() || '自定义提醒'}」啦！`,
      subText: subText.trim(),
    },
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const allCharacters = getAllCharacterProfiles(customCharacters);
  const previewChar = resolveEventCharacter(previewEvent, undefined, customCharacters);

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) => {
      if (prev.includes(day)) {
        const next = prev.filter((d) => d !== day);
        return next.length > 0 ? next : [day];
      }
      return [...prev, day].sort();
    });
  };

  const addDailyTime = () => {
    const normalized = normalizeHHMM(newTimeInput);
    if (!normalized) return;
    if (!dailyTimes.includes(normalized) && dailyTimes.length < 8) {
      setDailyTimes([...dailyTimes, normalized].sort());
    }
  };

  const removeDailyTime = (t: string) => {
    if (dailyTimes.length <= 1) return;
    setDailyTimes(dailyTimes.filter((x) => x !== t));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({
        name: previewEvent.name,
        enabled,
        pinned,
        schedule: previewEvent.schedule,
        completion: previewEvent.completion,
        presentation: previewEvent.presentation,
        visual: previewEvent.visual,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-md p-4">
      <div className="relative w-full max-w-2xl max-h-[88vh] flex flex-col rounded-3xl bg-slate-900/95 border border-white/20 text-white shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/15 flex items-center justify-between shrink-0">
          <div>
            <h3 className="text-base font-extrabold">
              {mode === 'create' ? '新建提醒事件' : `编辑事件：${editingEvent?.name ?? ''}`}
            </h3>
            <p className="text-[11px] text-white/65">
              自定义触发规则、打卡方式、提醒强度与专属 3D 陪伴角色
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-4 space-y-5">
          {/* Live Toast Preview */}
          <div
            className="relative rounded-2xl p-4 pl-28 min-h-[108px] border border-white/25 overflow-hidden flex flex-col justify-between shadow-lg"
            style={{
              background: `linear-gradient(135deg, ${previewChar.bg} 0%, ${previewChar.bgDeep} 100%)`,
            }}
          >
            <img
              src={previewChar.src}
              alt={previewChar.name}
              className="pointer-events-none select-none absolute -bottom-2 left-2 h-28 w-auto object-contain drop-shadow-lg"
              draggable={false}
            />
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-0.5 text-[10px] font-bold">
                <EventIcon icon={icon} className="w-3 h-3" />
                <span>
                  {previewEvent.name} · {previewChar.zhName}
                </span>
              </span>
              <span className="rounded-full bg-white/20 px-2 py-0.5 text-[10px] font-bold">
                实时弹窗预览
              </span>
            </div>
            <div className="mt-1.5 text-sm font-extrabold leading-snug">
              {previewEvent.visual.promptText}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="px-3 py-1 rounded-lg bg-white text-slate-900 text-[11px] font-extrabold">
                {previewEvent.completion.actionLabel}
              </span>
              <span className="px-2.5 py-1 rounded-lg bg-black/20 border border-white/20 text-[11px] font-bold">
                {snoozeMinutes}分钟后
              </span>
            </div>
          </div>

          {/* 1. Basic Info */}
          <section className="space-y-3">
            <div className="text-xs font-extrabold uppercase tracking-wider text-white/60">
              1. 基本信息与文案
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-white/80">事件名称</span>
                <input
                  type="text"
                  required
                  maxLength={24}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如：起身拉伸 / 吃维生素"
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-white/80">动作按钮文案</span>
                <input
                  type="text"
                  maxLength={14}
                  value={actionLabel}
                  onChange={(e) => setActionLabel(e.target.value)}
                  placeholder={completionMode === 'timed' ? '开始拉伸' : '完成打卡 +1'}
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                />
              </label>
            </div>

            <div>
              <span className="text-xs font-semibold text-white/80">事件图标</span>
              <div className="mt-1.5 grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                {EVENT_ICON_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIcon(opt.id)}
                    title={opt.label}
                    className={`h-9 rounded-xl border flex items-center justify-center transition ${
                      icon === opt.id
                        ? 'bg-white text-slate-900 border-white shadow'
                        : 'bg-white/5 text-white/80 border-white/15 hover:bg-white/15'
                    }`}
                  >
                    <EventIcon icon={opt.id} className="w-4 h-4" />
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-xs font-semibold text-white/80">提醒主文案</span>
                <input
                  type="text"
                  maxLength={80}
                  value={promptText}
                  onChange={(e) => setPromptText(e.target.value)}
                  placeholder="弹窗大标题提示语"
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-white/80">补充提示（可选）</span>
                <input
                  type="text"
                  maxLength={80}
                  value={subText}
                  onChange={(e) => setSubText(e.target.value)}
                  placeholder="例如：配一杯温水服下更舒服"
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-xs font-semibold text-white focus:outline-none focus:border-white"
                />
              </label>
            </div>
          </section>

          {/* 2. Schedule */}
          <section className="space-y-3 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> 2. 触发时间规则
              </span>
              <div className="inline-flex rounded-xl bg-white/10 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setScheduleType('interval')}
                  className={`px-3 py-1 rounded-lg transition ${
                    scheduleType === 'interval' ? 'bg-white text-slate-900' : 'text-white/75'
                  }`}
                >
                  循环间隔
                </button>
                <button
                  type="button"
                  onClick={() => setScheduleType('daily')}
                  className={`px-3 py-1 rounded-lg transition ${
                    scheduleType === 'daily' ? 'bg-white text-slate-900' : 'text-white/75'
                  }`}
                >
                  每日固定时间点
                </button>
              </div>
            </div>

            {scheduleType === 'interval' ? (
              <label className="block max-w-xs">
                <span className="text-xs font-semibold text-white/80">每隔多少分钟提醒一次</span>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={5}
                    max={240}
                    value={intervalMinInput}
                    onKeyDown={blockInvalidIntegerKeys}
                    onChange={(e) => setIntervalMinInput(e.target.value)}
                    onBlur={() => setIntervalMinInput(String(clampInt(intervalMinInput, 5, 240, 45)))}
                    className="w-28 rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                  />
                  <span className="text-xs text-white/75">分钟（5 ~ 240）</span>
                </div>
              </label>
            ) : (
              <div className="space-y-3">
                <div>
                  <span className="text-xs font-semibold text-white/80">提醒时间点（可添加多个）</span>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {dailyTimes.map((t) => (
                      <span
                        key={t}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 border border-white/25 px-3 py-1.5 text-xs font-extrabold"
                      >
                        <span>{t}</span>
                        {dailyTimes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeDailyTime(t)}
                            className="text-white/65 hover:text-rose-300"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </span>
                    ))}

                    <div className="inline-flex items-center gap-1.5">
                      <input
                        type="time"
                        value={newTimeInput}
                        onChange={(e) => setNewTimeInput(e.target.value)}
                        className="rounded-xl bg-white/10 border border-white/20 px-2.5 py-1.5 text-xs font-bold text-white focus:outline-none focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={addDailyTime}
                        disabled={dailyTimes.length >= 8}
                        className="px-2.5 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 disabled:opacity-40 text-xs font-bold flex items-center gap-1 transition"
                      >
                        <Plus className="w-3.5 h-3.5" /> 添加时段
                      </button>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white/80">重复周期</span>
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setWeekdays([...ALL_WEEKDAYS])}
                        className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold"
                      >
                        每天
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekdays([...WORK_WEEKDAYS])}
                        className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold"
                      >
                        工作日
                      </button>
                      <button
                        type="button"
                        onClick={() => setWeekdays([0, 6])}
                        className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 font-semibold"
                      >
                        周末
                      </button>
                    </div>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {WEEKDAY_LABELS.map((d) => {
                      const active = weekdays.includes(d.value);
                      return (
                        <button
                          key={d.value}
                          type="button"
                          onClick={() => toggleWeekday(d.value)}
                          className={`w-9 h-9 rounded-xl text-xs font-extrabold border transition ${
                            active
                              ? 'bg-white text-slate-900 border-white'
                              : 'bg-white/5 text-white/65 border-white/15 hover:bg-white/15'
                          }`}
                        >
                          周{d.short}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Completion & Presentation */}
          <section className="space-y-3 pt-1 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold uppercase tracking-wider text-white/60 flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5" /> 3. 完成方式与提醒强度
              </span>
              <div className="inline-flex rounded-xl bg-white/10 p-1 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => {
                    setCompletionMode('check_in');
                    setStrictMode(false);
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    completionMode === 'check_in' ? 'bg-white text-slate-900' : 'text-white/75'
                  }`}
                >
                  计数打卡
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCompletionMode('timed');
                    setDailyGoalInput((prev) => String(clampInt(prev, 0, 30, 0)));
                  }}
                  className={`px-3 py-1 rounded-lg transition ${
                    completionMode === 'timed' ? 'bg-white text-slate-900' : 'text-white/75'
                  }`}
                >
                  时长倒计时
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {completionMode === 'timed' && (
                <label className="block">
                  <span className="text-xs font-semibold text-white/80">单次时长（分）</span>
                  <input
                    type="number"
                    inputMode="numeric"
                    step={1}
                    min={1}
                    max={60}
                    value={durationMinInput}
                    onKeyDown={blockInvalidIntegerKeys}
                    onChange={(e) => setDurationMinInput(e.target.value)}
                    onBlur={() =>
                      setDurationMinInput(String(clampInt(durationMinInput, 1, 60, 5)))
                    }
                    className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                  />
                </label>
              )}

              <label className="block">
                <span className="text-xs font-semibold text-white/80">每日目标（0=不设）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={0}
                  max={dailyGoalMax}
                  value={dailyGoalInput}
                  onKeyDown={blockInvalidIntegerKeys}
                  onChange={(e) => setDailyGoalInput(e.target.value)}
                  onBlur={() =>
                    setDailyGoalInput(String(clampInt(dailyGoalInput, 0, dailyGoalMax, 0)))
                  }
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-white/80">计数单位</span>
                <input
                  type="text"
                  maxLength={6}
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  placeholder="杯 / 次 / 颗"
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                />
              </label>

              <label className="block">
                <span className="text-xs font-semibold text-white/80">默认推迟（分）</span>
                <input
                  type="number"
                  inputMode="numeric"
                  step={1}
                  min={1}
                  max={60}
                  value={snoozeMinutesInput}
                  onKeyDown={blockInvalidIntegerKeys}
                  onChange={(e) => setSnoozeMinutesInput(e.target.value)}
                  onBlur={() =>
                    setSnoozeMinutesInput(String(clampInt(snoozeMinutesInput, 1, 60, 5)))
                  }
                  className="mt-1.5 w-full rounded-xl bg-white/10 border border-white/20 px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-white"
                />
              </label>
            </div>

            <div className="rounded-2xl bg-black/15 px-3.5 py-3">
              <label className="flex items-center justify-between gap-3 text-xs font-semibold">
                每轮最多推迟
                <select className="rounded-xl bg-white px-3 py-2 text-slate-800"
                  value={snoozeLimit ?? ''}
                  onChange={e => setSnoozeLimit(normalizeSnoozeLimit(Number(e.target.value)))}>
                  <option value="">沿用原规则</option>
                  {[1, 2, 3].map(n => <option key={n} value={n}>{n} 次</option>)}
                </select>
              </label>
              <p className="mt-2 text-[11px] text-white/80">
                {snoozeLimit == null ? '预告可推迟一次，普通弹窗和非严格遮罩不限次数。' : '预告、弹窗和非严格遮罩共用本轮次数。'}
                严格遮罩开始后不能推迟。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setPresentationStyle('toast');
                  setStrictMode(false);
                }}
                className={`rounded-2xl p-3 text-left border transition ${
                  presentationStyle === 'toast'
                    ? 'bg-white/20 border-white'
                    : 'bg-white/5 border-white/15 hover:bg-white/10'
                }`}
              >
                <div className="text-xs font-extrabold">右下角轻弹窗</div>
                <div className="mt-0.5 text-[11px] text-white/70">不打断当前工作画面，轻松打卡或推迟</div>
              </button>

              <button
                type="button"
                onClick={() => setPresentationStyle('overlay')}
                className={`rounded-2xl p-3 text-left border transition ${
                  presentationStyle === 'overlay'
                    ? 'bg-white/20 border-white'
                    : 'bg-white/5 border-white/15 hover:bg-white/10'
                }`}
              >
                <div className="text-xs font-extrabold">全屏遮罩提醒</div>
                <div className="mt-0.5 text-[11px] text-white/70">强提醒全屏护眼/专注执行，适合休息与拉伸</div>
              </button>
            </div>

            {presentationStyle === 'overlay' && completionMode === 'timed' && scheduleType === 'interval' && (
              <div className="rounded-2xl bg-black/15 px-3.5 py-3">
                <label className="flex items-center justify-between gap-3 text-xs font-semibold">
                  全屏休息提前预告
                  <select
                    className="rounded-xl bg-white px-3 py-2 text-slate-800"
                    value={previewSeconds}
                    onChange={(e) => setPreviewSeconds(normalizePreviewSeconds(Number(e.target.value)))}
                  >
                    <option value={0}>关闭预告</option>
                    <option value={15}>提前 15 秒</option>
                    <option value={30}>提前 30 秒</option>
                    <option value={60}>提前 60 秒</option>
                  </select>
                </label>
                <p className="mt-1.5 text-[11px] text-white/75">
                  仅作用于间隔型自动全屏计时事件。推迟时长不大于预告时长时将跳过再次预告。
                </p>
              </div>
            )}

            {presentationStyle === 'overlay' && completionMode === 'timed' && (
              <label className="flex items-center justify-between rounded-2xl bg-amber-400/15 border border-amber-300/30 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-xs font-bold flex items-center gap-1.5 text-amber-200">
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>严格不可跳过模式（泡泡队长督导）</span>
                  </div>
                  <div className="text-[11px] text-white/70">
                    全屏倒计时归零前隐藏跳过按钮（紧急退出：Ctrl+Shift+Alt+E）
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={strictMode}
                  onChange={(e) => setStrictMode(e.target.checked)}
                  className="w-4 h-4 accent-amber-300"
                />
              </label>
            )}
          </section>

          {/* 4. Character & Home Pin */}
          <section className="space-y-3 pt-1 border-t border-white/10">
            <div className="text-xs font-extrabold uppercase tracking-wider text-white/60 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> 4. 出镜 3D 陪伴角色与首页展示
            </div>

            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                onClick={() => setCharacterId('auto')}
                className={`rounded-2xl p-2 border flex flex-col items-center justify-center gap-1 transition ${
                  characterId === 'auto'
                    ? 'bg-white/25 border-white shadow'
                    : 'bg-white/5 border-white/15 hover:bg-white/10'
                }`}
              >
                <Sparkles className="w-6 h-6 text-amber-200" />
                <span className="text-[11px] font-bold">每次随机</span>
              </button>

              {allCharacters.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCharacterId(c.id)}
                  className={`rounded-2xl p-2 border flex flex-col items-center gap-1 transition ${
                    characterId === c.id
                      ? 'bg-white/25 border-white shadow'
                      : 'bg-white/5 border-white/15 hover:bg-white/10'
                  }`}
                >
                  <img
                    src={c.src}
                    alt={c.name}
                    className="h-10 w-auto object-contain"
                    draggable={false}
                  />
                  <span className="text-[10px] font-bold truncate max-w-full">{c.zhName}</span>
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={pinned}
                  onChange={(e) => setPinned(e.target.checked)}
                  className="w-4 h-4 accent-white"
                />
                <Pin className="w-3.5 h-3.5 text-amber-200" />
                <span>优先置顶显示在首页底部与系统托盘</span>
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={enabled}
                  onChange={(e) => setEnabled(e.target.checked)}
                  className="w-4 h-4 accent-white"
                />
                <Lock className="w-3.5 h-3.5 text-emerald-200" />
                <span>立即启用提醒</span>
              </label>
            </div>
          </section>
        </form>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/15 flex items-center justify-end gap-2.5 shrink-0 bg-black/20">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold transition"
          >
            取消
          </button>
          <button
            type="button"
            onClick={(e) => handleSubmit(e as unknown as React.FormEvent)}
            disabled={saving}
            className="px-5 py-2 rounded-xl bg-white text-slate-900 hover:scale-[1.02] disabled:opacity-50 text-xs font-extrabold shadow transition"
          >
            {saving ? '保存中...' : mode === 'create' ? '创建提醒事件' : '保存更改'}
          </button>
        </div>
      </div>
    </div>
  );
};
