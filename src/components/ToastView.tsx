import React from 'react';
import { CheckCircle2, Clock, Sparkles, X } from 'lucide-react';
import { getCharacterById } from '../../shared/characters';
import {
  createBuiltInBreakEvent,
  createBuiltInWaterEvent,
  getDailyGoalMax,
  getEffectiveDailyGoal,
} from '../../shared/events';
import { BUILTIN_WATER_ID, CharacterPose, RuntimeState } from '../../shared/types';
import { getTodayCompletedCount } from '../utils/stats';
import { EventIcon } from './EventIcon';
import { PoseImage } from './PoseImage';
import { useReminderAction } from './useReminderAction';

const defaults = [createBuiltInBreakEvent(), createBuiltInWaterEvent()];
const button = 'flex items-center justify-center gap-1 rounded-xl py-2 px-2 text-xs font-bold hover:scale-[1.03] transition';
const primary = button + ' flex-1 bg-white text-slate-900 shadow-md min-w-0';
const secondary = button + ' bg-black/20 hover:bg-black/30 border border-white/20';

export function ToastView({ state }: { state: RuntimeState }) {
  const { preview, feedback, activeToast } = state;
  const payload = feedback ?? preview ?? activeToast;
  const { act, busy, failed } = useReminderAction(payload?.displayId);
  const event = state.events.find(e => e.id === payload?.eventId);
  if (!event || !payload) return null;

  const character = getCharacterById(payload.characterId, state.customCharacters);
  const { completion, presentation, visual } = event;
  const original = defaults.find(e => e.id === event.id);
  const timed = completion.mode === 'timed';
  const count = getTodayCompletedCount(state.eventLogs, event.id);
  const effectiveGoal = getEffectiveDailyGoal(event, state.dailyGoalOverrides);
  const goalMax = getDailyGoalMax(event);
  const isGoalPrompt = Boolean(activeToast?.goalReached && !feedback && !preview);
  const canAdd1 = effectiveGoal > 0 && effectiveGoal + 1 <= goalMax;
  const canAdd2 = effectiveGoal > 0 && effectiveGoal + 2 <= goalMax;
  const goal = feedback?.kind === 'goal' || isGoalPrompt;
  const dismiss = feedback?.kind === 'dismiss';
  const deferred = feedback?.kind === 'snooze';
  const pose: CharacterPose = isGoalPrompt
    ? 'celebrate'
    : feedback
    ? goal
      ? 'celebrate'
      : deferred || dismiss
      ? 'waving'
      : event.id === BUILTIN_WATER_ID
      ? 'drinking'
      : 'celebrate'
    : 'idle';
  const useQuote = payload.quote && visual.promptText === original?.visual.promptText;
  let title = useQuote ? payload.quote : visual.promptText;
  if (preview) title = `还有 ${preview.seconds} 秒进入全屏休息`;
  if (isGoalPrompt) title = '今日目标已达成！';
  if (feedback) title = feedback.quote;
  const detail = failed ? '操作失败，请重试'
    : isGoalPrompt
    ? canAdd1
      ? `已完成 ${count}/${effectiveGoal} ${completion.unit}，今日提醒已停止`
      : `已达每日上限 ${goalMax} ${completion.unit}，今日提醒已停止`
    : preview ? (payload.quote || '请保存工作，准备休息。')
    : visual.subText && visual.subText !== original?.visual.subText ? visual.subText
    : effectiveGoal > 0 ? `今日已完成 ${count} / ${effectiveGoal} ${completion.unit}`
    : visual.subText || `今日已完成 ${count} ${completion.unit}`;

  return (
    <div className="w-full h-full flex items-end justify-center p-2 bg-transparent">
      <div
        key={payload.displayId}
        className={`${feedback ? '' : 'toon-toast-enter'} relative w-full rounded-3xl text-white shadow-xl border border-white/30 py-4 pr-4 pl-[136px] min-h-[172px] flex flex-col justify-between`}
        style={{ background: `linear-gradient(135deg, ${character.bg}, ${character.bgDeep})` }}
      >
        <PoseImage
          character={character}
          pose={pose}
          alt={character.name}
          className={`pointer-events-none select-none absolute -top-14 -left-1 h-[215px] w-[138px] object-contain object-bottom drop-shadow-xl ${feedback ? dismiss ? 'toast-leave' : deferred ? 'toast-nod' : 'toon-celebrate' : ''}`}
        />
        {goal && <Sparkles className="absolute left-24 top-1 text-yellow-200 toon-celebrate" />}
        <div className="flex items-start justify-between gap-1">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-[10px] font-bold">
              <span className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-0.5 min-w-0">
                <EventIcon icon={visual.icon} className="w-3 h-3 shrink-0" />
                <span className="truncate">{event.name} · {character.zhName}</span>
              </span>
              {state.pendingToastCount > 0 && <span className="shrink-0">+{state.pendingToastCount} 待提醒</span>}
            </div>
            <h3 className="mt-2 text-sm font-extrabold line-clamp-2 break-all" title={title}>{title}</h3>
            {!feedback && <p role="status" className="mt-1 text-xs line-clamp-2 break-all" title={detail}>{detail}</p>}
          </div>
          {activeToast && <button disabled={busy} onClick={() => act('dismiss')} title={isGoalPrompt ? '今日停止提醒（明日恢复）' : '忽略本次提醒'}
            className="rounded-full bg-black/15 p-1 hover:bg-black/30"><X className="w-3.5 h-3.5" /></button>}
        </div>
        {feedback ? (
          <div role="status" className="flex items-center gap-2 text-xs font-bold mb-2">
            {deferred ? <Clock size={18} /> : !dismiss && <CheckCircle2 size={18} />}
            {deferred ? '已推迟提醒' : dismiss ? '已忽略本次提醒' : feedback.quote}
          </div>
        ) : isGoalPrompt ? (
          <fieldset className="flex items-center gap-1.5 mt-3 min-w-0 disabled:opacity-70" disabled={busy}>
            {canAdd1 && (
              <button className={primary} onClick={() => act('add_goal_1')}>
                <span className="truncate">+1 {completion.unit}</span>
              </button>
            )}
            {canAdd2 && (
              <button className={secondary} onClick={() => act('add_goal_2')}>
                <span className="truncate">+2 {completion.unit}</span>
              </button>
            )}
            <button className={canAdd1 ? secondary : primary} onClick={() => act('dismiss')}>
              <span className="truncate">今日停止</span>
            </button>
          </fieldset>
        ) : (
          <fieldset className="flex items-center gap-1.5 mt-3 min-w-0 disabled:opacity-70" disabled={busy}>
            <button className={primary} onClick={() => act(timed ? 'start' : 'complete')}>
              <EventIcon icon={visual.icon} className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate" title={completion.actionLabel}>{preview ? '立即休息' : completion.actionLabel}</span>
            </button>
            {timed && !preview && <button className={secondary} onClick={() => act('complete')} title="直接标记为已完成">已完成</button>}
            {(preview?.canSnooze ?? activeToast?.canSnooze) && <button className={secondary} onClick={() => act('snooze')}>
              <Clock size={13} />{preview ? `推迟 ${presentation.snoozeMinutes} 分钟` : `${presentation.snoozeMinutes}分钟后`}
            </button>}
          </fieldset>
        )}
      </div>
    </div>
  );
}
