import React from 'react';
import { Clock, X } from 'lucide-react';
import { resolveEventCharacter } from '../../shared/events';
import { RuntimeState } from '../../shared/types';
import { getTodayCompletedCount } from '../utils/stats';
import { EventIcon } from './EventIcon';

interface ToastViewProps {
  state: RuntimeState;
}

export const ToastView: React.FC<ToastViewProps> = ({ state }) => {
  const payload = state.activeToast;
  const event =
    (payload ? state.events.find((e) => e.id === payload.eventId) : undefined) ?? state.events[0];

  if (!event) return null;

  const character = resolveEventCharacter(event, payload?.characterId);
  const todayCount = getTodayCompletedCount(state.eventLogs, event.id);
  const isCheckIn = event.completion.mode === 'check_in';
  const snoozeMin = event.presentation.snoozeMinutes || 5;

  const subLine = (() => {
    if (event.completion.mode === 'check_in') {
      if (event.completion.dailyGoal > 0) {
        return `今日已完成 ${todayCount} / ${event.completion.dailyGoal} ${event.completion.unit}`;
      }
      return event.visual.subText || `今日已打卡 ${todayCount} ${event.completion.unit}`;
    }
    return (
      event.visual.subText ||
      `建议执行 ${event.completion.durationMin} 分钟 · 今日已完成 ${todayCount} ${event.completion.unit}`
    );
  })();

  return (
    <div className="w-full h-full flex items-end justify-center p-2 bg-transparent">
      <div
        className="toon-toast-enter relative w-full rounded-3xl text-white shadow-[0_22px_50px_rgba(0,0,0,0.34)] border border-white/30 pt-4 pb-4 pr-4 pl-[136px] min-h-[172px] flex flex-col justify-between"
        style={{
          background: `linear-gradient(135deg, ${character.bg} 0%, ${character.bgDeep} 100%)`,
        }}
      >
        {/* 3D Pop-out Figurine overflowing top-left */}
        <img
          src={character.src}
          alt={character.name}
          className="pointer-events-none select-none absolute -top-14 -left-1 h-[215px] w-auto object-contain drop-shadow-[0_18px_24px_rgba(0,0,0,0.35)]"
          draggable={false}
        />

        {/* Top Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <div className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wider">
                <EventIcon icon={event.visual.icon} className="w-3 h-3 shrink-0" />
                <span className="truncate max-w-[140px]">
                  {event.name} · {character.zhName}
                </span>
              </div>
              {state.pendingToastCount > 0 && (
                <span className="rounded-full bg-white/25 px-2 py-0.5 text-[10px] font-bold">
                  +{state.pendingToastCount} 待提醒
                </span>
              )}
            </div>
            <h3 className="mt-1.5 text-sm font-extrabold leading-snug line-clamp-2">
              {event.visual.promptText}
            </h3>
            <p className="mt-0.5 text-[11px] text-white/85 truncate">{subLine}</p>
          </div>
          <button
            onClick={() => window.sipApi.dismissToast(event.id)}
            className="p-1 rounded-full bg-black/15 hover:bg-black/30 transition shrink-0"
            title="忽略本次提醒"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Action Buttons */}
        <div className="mt-3 flex items-center gap-2">
          {isCheckIn ? (
            <button
              onClick={() => window.sipApi.checkInEvent(event.id)}
              className="flex-1 py-2 px-3 rounded-xl bg-white text-slate-900 hover:scale-[1.02] active:scale-[0.98] font-extrabold text-xs shadow-md transition flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <EventIcon icon={event.visual.icon} className="w-3.5 h-3.5 shrink-0" />
              <span>{event.completion.actionLabel}</span>
            </button>
          ) : (
            <>
              <button
                onClick={() => window.sipApi.startTimedEventNow(event.id)}
                className="flex-1 py-2 px-2.5 rounded-xl bg-white text-slate-900 hover:scale-[1.02] active:scale-[0.98] font-extrabold text-xs shadow-md transition flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <EventIcon icon={event.visual.icon} className="w-3.5 h-3.5 shrink-0" />
                <span>{event.completion.actionLabel}</span>
              </button>
              <button
                onClick={() => window.sipApi.completeTimedEventNow(event.id)}
                className="py-2 px-2.5 rounded-xl bg-white/25 hover:bg-white/35 border border-white/30 text-[11px] font-bold transition whitespace-nowrap shrink-0"
                title="直接标记为已完成"
              >
                已完成
              </button>
            </>
          )}

          <button
            onClick={() => window.sipApi.snoozeToast(event.id, snoozeMin)}
            className="py-2 px-2.5 rounded-xl bg-black/20 hover:bg-black/30 border border-white/20 text-[11px] font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>{snoozeMin}分钟后</span>
          </button>
        </div>
      </div>
    </div>
  );
};
