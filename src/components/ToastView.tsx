import React from 'react';
import { Clock, Coffee, Droplets, X } from 'lucide-react';
import { getCharacterById } from '../../shared/characters';
import { RuntimeState } from '../../shared/types';
import { getTodayWaterLogs } from '../utils/stats';

interface ToastViewProps {
  state: RuntimeState;
}

export const ToastView: React.FC<ToastViewProps> = ({ state }) => {
  const kind = state.activeToast?.kind ?? 'water';
  const isWater = kind === 'water';
  const character = getCharacterById(isWater ? 'sky-runner' : 'pink-signal');
  const todayCups = getTodayWaterLogs(state.waterLogs).length;

  return (
    <div className="w-full h-full flex items-end justify-center p-2 bg-transparent">
      <div
        className="toon-toast-enter relative w-full rounded-3xl text-white shadow-[0_22px_50px_rgba(0,0,0,0.34)] border border-white/30 pt-4 pb-4 pr-4 pl-[136px] min-h-[168px] flex flex-col justify-between"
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
          <div>
            <div className="inline-flex items-center gap-1 rounded-full bg-black/20 px-2.5 py-0.5 text-[10px] font-bold tracking-wider uppercase">
              {isWater ? <Droplets className="w-3 h-3" /> : <Coffee className="w-3 h-3" />}
              <span>{isWater ? '喝水信号' : '休息信号'} · {character.zhName}</span>
            </div>
            <h3 className="mt-1.5 text-sm font-extrabold leading-snug">
              {isWater ? character.waterQuote : character.breakQuote}
            </h3>
            <p className="mt-0.5 text-[11px] text-white/80">
              {isWater
                ? `今日已喝 ${todayCups} / ${state.settings.dailyWaterGoalCups} 杯`
                : `建议休息 ${state.settings.breakDurationMin} 分钟，活动一下肩颈`}
            </p>
          </div>
          <button
            onClick={() => window.sipApi.dismissToast(kind)}
            className="p-1 rounded-full bg-black/15 hover:bg-black/30 transition shrink-0"
            title="忽略本次提醒"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Action Buttons */}
        <div className="mt-3 flex items-center gap-2">
          {isWater ? (
            <button
              onClick={() => window.sipApi.drinkCup()}
              className="flex-1 py-2 px-3 rounded-xl bg-white text-slate-900 hover:scale-[1.02] active:scale-[0.98] font-extrabold text-xs shadow-md transition flex items-center justify-center gap-1 whitespace-nowrap"
            >
              <Droplets className="w-3.5 h-3.5 text-sky-500 fill-sky-400 shrink-0" />
              <span>喝了一杯 +1</span>
            </button>
          ) : (
            <>
              <button
                onClick={() =>
                  state.settings.useFullscreenOverlay
                    ? window.sipApi.startBreakNow()
                    : window.sipApi.completeBreakNow()
                }
                className="flex-1 py-2 px-2.5 rounded-xl bg-white text-slate-900 hover:scale-[1.02] active:scale-[0.98] font-extrabold text-xs shadow-md transition flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Coffee className="w-3.5 h-3.5 text-pink-500 shrink-0" />
                <span>{state.settings.useFullscreenOverlay ? '全屏休息' : '休息好了'}</span>
              </button>
              <button
                onClick={() => window.sipApi.drinkCup()}
                className="py-2 px-2.5 rounded-xl bg-white/25 hover:bg-white/35 border border-white/30 text-[11px] font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0"
                title="顺便记录喝了一杯水"
              >
                <Droplets className="w-3 h-3 shrink-0" />
                <span>+1杯</span>
              </button>
            </>
          )}

          <button
            onClick={() => window.sipApi.snoozeToast(kind, 5)}
            className="py-2 px-2.5 rounded-xl bg-black/20 hover:bg-black/30 border border-white/20 text-[11px] font-bold transition flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Clock className="w-3 h-3 shrink-0" />
            <span>5分钟后</span>
          </button>
        </div>
      </div>
    </div>
  );
};
