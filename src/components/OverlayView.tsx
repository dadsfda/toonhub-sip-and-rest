import React from 'react';
import { CheckCircle2, Clock, Lock, SkipForward } from 'lucide-react';
import { resolveEventCharacter } from '../../shared/events';
import { RuntimeState } from '../../shared/types';
import { formatMMSS } from '../utils/stats';
import { EventIcon } from './EventIcon';

interface OverlayViewProps {
  state: RuntimeState;
}

export const OverlayView: React.FC<OverlayViewProps> = ({ state }) => {
  const { eventId, remainingSec, totalSec, strictMode, characterId } = state.overlay;
  const event = eventId ? state.events.find((e) => e.id === eventId) : state.events[0];
  const character = resolveEventCharacter(event, characterId);
  const isTimed = totalSec > 0;
  const snoozeMin = event?.presentation.snoozeMinutes ?? 5;
  const progressPct =
    totalSec > 0 ? Math.min(100, Math.round(((totalSec - remainingSec) / totalSec) * 100)) : 0;

  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-center text-white overflow-hidden select-none"
      style={{
        background: `radial-gradient(circle at 50% 42%, ${character.bg}F2 0%, ${character.bgDeep}FA 100%)`,
        backdropFilter: 'blur(18px)',
      }}
    >
      <div className="toon-stage-light" />
      <div className="toon-scanlines" />

      {/* Top Signal Badge */}
      <div className="relative z-20 flex items-center gap-2 rounded-full bg-black/25 border border-white/25 px-4 py-1.5 text-xs font-bold tracking-widest uppercase mb-4">
        {strictMode ? (
          <Lock className="w-3.5 h-3.5 text-amber-200" />
        ) : event ? (
          <EventIcon icon={event.visual.icon} className="w-3.5 h-3.5" />
        ) : null}
        <span>
          {character.channel} · {event?.name ?? '专注提醒'}
          {strictMode ? '（严格不可跳过）' : ''}
        </span>
      </div>

      {/* Giant Countdown Backdrop + 3D Character */}
      <div className="relative z-10 flex flex-col items-center justify-center">
        <div className="pointer-events-none font-display text-[clamp(96px,16vw,210px)] leading-none tracking-tight text-white/90 drop-shadow-[0_16px_40px_rgba(0,0,0,0.2)]">
          {isTimed ? formatMMSS(remainingSec) : 'TIME UP!'}
        </div>

        <div className="-mt-16 md:-mt-24 toon-float">
          <img
            src={character.src}
            alt={character.name}
            className="h-[280px] md:h-[330px] w-auto object-contain drop-shadow-[0_30px_44px_rgba(0,0,0,0.38)]"
            draggable={false}
          />
        </div>
      </div>

      {/* Message & Progress Bar */}
      <div className="relative z-20 mt-2 max-w-md w-full px-6 text-center">
        <p className="text-lg font-extrabold drop-shadow-sm">
          {strictMode
            ? character.strictQuote
            : event?.visual.promptText || character.breakQuote}
        </p>
        <p className="mt-1 text-xs text-white/85">
          {event?.visual.subText || '短暂离开屏幕，调整一下呼吸和状态吧'}
        </p>

        {isTimed && (
          <div className="mt-5 h-2.5 w-full rounded-full bg-black/25 overflow-hidden border border-white/15">
            <div
              className="h-full rounded-full bg-white transition-all duration-700"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}

        {/* Controls */}
        <div className="mt-6 flex items-center justify-center gap-3 flex-wrap">
          {strictMode ? (
            <div className="inline-flex items-center gap-2 rounded-2xl bg-black/30 border border-white/20 px-5 py-2.5 text-xs font-semibold text-white/90">
              <Lock className="w-4 h-4 text-amber-200" />
              <span>已开启严格模式，倒计时归零后自动解除遮罩</span>
            </div>
          ) : !isTimed && event ? (
            <>
              <button
                onClick={() => window.sipApi.checkInEvent(event.id)}
                className="px-6 py-2.5 rounded-2xl bg-white text-slate-900 hover:scale-[1.02] text-sm font-extrabold flex items-center gap-2 shadow-lg transition"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                <span>{event.completion.actionLabel}</span>
              </button>
              <button
                onClick={() => window.sipApi.snoozeOverlay(snoozeMin)}
                className="px-5 py-2.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 text-sm font-bold flex items-center gap-2 transition"
              >
                <Clock className="w-4 h-4" />
                <span>推迟 {snoozeMin} 分钟</span>
              </button>
              <button
                onClick={() => window.sipApi.skipTimedEvent(event.id)}
                className="px-5 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 border border-white/20 text-sm font-bold flex items-center gap-2 transition"
              >
                <SkipForward className="w-4 h-4" />
                <span>忽略关闭</span>
              </button>
            </>
          ) : event ? (
            <>
              <button
                onClick={() => window.sipApi.snoozeOverlay(snoozeMin)}
                className="px-5 py-2.5 rounded-2xl bg-white/20 hover:bg-white/30 border border-white/30 text-sm font-bold flex items-center gap-2 transition"
              >
                <Clock className="w-4 h-4" />
                <span>推迟 {snoozeMin} 分钟</span>
              </button>
              <button
                onClick={() => window.sipApi.skipTimedEvent(event.id)}
                className="px-5 py-2.5 rounded-2xl bg-black/25 hover:bg-black/35 border border-white/20 text-sm font-bold flex items-center gap-2 transition"
              >
                <SkipForward className="w-4 h-4" />
                <span>跳过本次</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {strictMode && (
        <div className="absolute bottom-4 text-[11px] text-white/45">
          紧急情况逃生快捷键：Ctrl + Shift + Alt + E
        </div>
      )}
    </div>
  );
};
