import React, { useEffect, useRef, useState } from 'react';
import {
  Flame,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { getCharacterById } from '../../shared/characters';
import {
  getDailyGoalMax,
  getEffectiveDailyGoal,
  isEventStoppedToday,
} from '../../shared/events';
import { CharacterId, ReminderEvent, RuntimeState } from '../../shared/types';
import {
  ActiveHeroContext,
  computeEventStreak,
  formatCountdown,
  getTodayCompletedCount,
} from '../utils/stats';
import { EventIcon } from './EventIcon';
import { PoseImage } from './PoseImage';

interface HeroHomeProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
  onOpenEvents: () => void;
}

export const HeroHome: React.FC<HeroHomeProps> = ({ state, hero, onOpenEvents }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [popKey, setPopKey] = useState(0);
  const [isHoveringHero, setIsHoveringHero] = useState(false);
  const [exitingCharId, setExitingCharId] = useState<CharacterId | null>(null);
  const [hasSwitched, setHasSwitched] = useState(false);
  const prevCharIdRef = useRef<CharacterId>(hero.character.id);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCharIdRef.current !== hero.character.id) {
      setExitingCharId(prevCharIdRef.current);
      setHasSwitched(true);
      setIsHoveringHero(false);
      prevCharIdRef.current = hero.character.id;

      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
      }
      exitTimerRef.current = window.setTimeout(() => {
        setExitingCharId(null);
      }, 500);
    }
  }, [hero.character.id]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const focusedEvent = hero.focusedEvent;
  const focusedTodayCount = focusedEvent
    ? getTodayCompletedCount(state.eventLogs, focusedEvent.id)
    : 0;
  const focusedStreak = focusedEvent ? computeEventStreak(state.eventLogs, focusedEvent) : 0;

  const dockEvents = [...state.events]
    .filter((e) => e.enabled)
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || a.order - b.order);

  useEffect(() => {
    if (hero.isCelebrating) {
      setPopKey((k) => k + 1);
    }
  }, [hero.isCelebrating, state.eventLogs.length]);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    el.style.setProperty('--cursor-depth-x', nx.toFixed(3));
    el.style.setProperty('--cursor-depth-y', ny.toFixed(3));
  };

  const handleMouseLeave = () => {
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty('--cursor-depth-x', '0');
    el.style.setProperty('--cursor-depth-y', '0');
  };

  const handlePrimaryAction = async (ev: ReminderEvent) => {
    if (ev.completion.mode === 'check_in') {
      await window.sipApi.checkInEvent(ev.id);
      setPopKey((k) => k + 1);
    } else {
      await window.sipApi.startTimedEventNow(ev.id);
    }
  };

  const selectFocused = (eventId: string) => {
    if (state.settings.focusedEventId !== eventId) {
      window.sipApi.updateSettings({ focusedEventId: eventId });
    }
  };

  const displayPose = hero.pose === 'idle' && isHoveringHero ? 'waving' : hero.pose;

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="toon-stage relative flex-1 flex flex-col justify-between overflow-hidden px-7 pb-5 pt-3 text-white"
      style={{ backgroundColor: hero.character.bg }}
    >
      <div className="toon-stage-light" />
      <div className="toon-scanlines" />

      {/* Top info bar */}
      <div className="relative z-20 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="rounded-full bg-black/20 px-3 py-1 text-xs font-bold tracking-wider uppercase backdrop-blur-md border border-white/20 shrink-0">
            {hero.character.channel} · {hero.character.zhName}
          </span>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur-md truncate">
            {hero.statusLabel}
          </span>
          {hero.urgentEvent && hero.urgentEvent.id !== focusedEvent?.id && (
            <button
              type="button"
              onClick={() => selectFocused(hero.urgentEvent!.id)}
              className="app-no-drag shrink-0 rounded-full bg-amber-300/90 text-slate-950 px-3 py-1 text-xs font-extrabold shadow-sm animate-pulse hover:scale-[1.03] transition"
              title="点击切换到即将到点的事件"
            >
              即将到点 · {hero.urgentEvent.name}
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {focusedEvent && (
            <div className="flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/15">
              <Flame className="w-3.5 h-3.5 text-amber-200" />
              <span>
                {focusedEvent.name} 连续 {focusedStreak} 天
              </span>
            </div>
          )}

          <button
            disabled={state.paused && !state.userPaused}
            onClick={() => window.sipApi.togglePause(!state.userPaused)}
            className="app-no-drag flex items-center gap-1.5 rounded-full bg-black/20 hover:bg-black/30 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/20 transition"
            title={state.userPaused ? '立即恢复' : state.pauseLabel || '暂停全部提醒'}
          >
            {state.paused ? (
              <>
                <Play className="w-3.5 h-3.5 text-emerald-200" />
                <span>{state.pauseLabel}</span>
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>暂停全部</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Center Hero Stage */}
      <div className="relative z-10 flex-1 flex items-center justify-center min-h-[280px] my-1">
        {/* Giant Backdrop Typography */}
        <div className="toon-title-parallax pointer-events-none select-none absolute inset-0 flex items-center justify-center">
          <span className="font-display text-[clamp(84px,14vw,175px)] leading-none tracking-tight text-white/95 uppercase drop-shadow-[0_12px_30px_rgba(0,0,0,0.12)] whitespace-nowrap">
            {hero.backdropWord}
          </span>
        </div>

        {/* Outgoing Center 3D Figurine */}
        {exitingCharId && (
          <div
            key={`exit-${exitingCharId}`}
            className="pointer-events-none absolute z-10 flex flex-col items-center toon-exit-to-left"
          >
            <div className="mb-1 opacity-0 px-4 py-2 text-xs">placeholder</div>
            <img
              src={getCharacterById(exitingCharId, state.customCharacters).src}
              alt="exiting"
              className="h-[285px] md:h-[315px] w-auto object-contain drop-shadow-[0_26px_38px_rgba(0,0,0,0.28)]"
              draggable={false}
            />
          </div>
        )}

        {/* Center Active 3D Figurine */}
        <div className="toon-figure-parallax relative z-20 flex flex-col items-center">
          <div
            key={`quote-${hero.character.id}-${hero.quote}`}
            className="mb-1 max-w-xs rounded-2xl bg-white/95 text-slate-800 px-4 py-2 text-xs font-semibold shadow-lg border border-white/60 text-center transition-all duration-300"
          >
            {hero.quote}
          </div>

          <div
            key={`enter-${hero.character.id}`}
            className={hasSwitched ? 'toon-enter-from-right' : ''}
            onPointerEnter={() => setIsHoveringHero(true)}
            onPointerLeave={() => setIsHoveringHero(false)}
          >
            <div key={popKey} className={hero.isCelebrating ? 'toon-celebrate' : 'toon-float'}>
              <PoseImage
                character={hero.character}
                pose={displayPose}
                alt={hero.character.name}
                className="h-[285px] md:h-[315px] w-auto object-contain drop-shadow-[0_26px_38px_rgba(0,0,0,0.32)]"
              />
            </div>
          </div>
        </div>

        {/* Right-bottom Primary Focused Event CTA + Undo + Goal Decision */}
        {focusedEvent && (() => {
          const focusedEffectiveGoal = getEffectiveDailyGoal(focusedEvent, state.dailyGoalOverrides);
          const focusedGoalMax = getDailyGoalMax(focusedEvent);
          const focusedStoppedToday = isEventStoppedToday(focusedEvent, state.dailyGoalOverrides);
          const canAdd1 = focusedEffectiveGoal > 0 && focusedEffectiveGoal + 1 <= focusedGoalMax;
          const canAdd2 = focusedEffectiveGoal > 0 && focusedEffectiveGoal + 2 <= focusedGoalMax;
          return (
          <div className="app-no-drag absolute right-0 bottom-2 z-30 flex items-center gap-2 flex-wrap justify-end">
            {focusedStoppedToday && (
              <div className="flex items-center gap-1.5 rounded-2xl bg-black/30 border border-white/25 backdrop-blur-md px-3 py-1.5">
                <span className="text-[11px] font-bold text-amber-200 whitespace-nowrap">
                  {canAdd1 ? '今日已停' : '已达上限'}
                </span>
                {canAdd1 && (
                  <button
                    onClick={() => window.sipApi.increaseDailyGoalToday(focusedEvent.id, 1)}
                    className="px-2.5 py-1 rounded-xl bg-white text-slate-900 text-[11px] font-extrabold hover:scale-[1.03] transition whitespace-nowrap"
                    title="仅今日目标 +1，并继续今日提醒"
                  >
                    +1 {focusedEvent.completion.unit}
                  </button>
                )}
                {canAdd2 && (
                  <button
                    onClick={() => window.sipApi.increaseDailyGoalToday(focusedEvent.id, 2)}
                    className="px-2.5 py-1 rounded-xl bg-white/20 hover:bg-white/30 text-white text-[11px] font-extrabold transition whitespace-nowrap"
                    title="仅今日目标 +2，并继续今日提醒"
                  >
                    +2 {focusedEvent.completion.unit}
                  </button>
                )}
              </div>
            )}
            {focusedEvent.completion.mode === 'check_in' && focusedTodayCount > 0 && (
              <button
                onClick={() => window.sipApi.undoLastEventLog(focusedEvent.id)}
                className="h-11 px-3 rounded-2xl bg-black/20 hover:bg-black/30 border border-white/25 backdrop-blur-md flex items-center gap-1 text-xs font-semibold transition"
                title={`撤销今天最后一条「${focusedEvent.name}」记录`}
              >
                <Undo2 className="w-4 h-4" />
                <span>撤销</span>
              </button>
            )}
            <button
              onClick={() => handlePrimaryAction(focusedEvent)}
              className="h-12 px-6 rounded-2xl bg-white text-slate-900 hover:scale-[1.03] active:scale-[0.98] shadow-[0_12px_30px_rgba(0,0,0,0.22)] font-extrabold text-sm flex items-center gap-2 transition"
            >
              <EventIcon icon={focusedEvent.visual.icon} className="w-5 h-5 text-slate-800" />
              <span>{focusedEvent.completion.actionLabel}</span>
            </button>
          </div>
          );
        })()}
      </div>

      {/* Bottom Dock: Horizontal Scrollable Event Cards Strip */}
      <div className="relative z-20 pt-2">
        <div className="flex items-stretch gap-3 overflow-x-auto pb-1">
          {dockEvents.map((ev) => {
            const rt = state.eventRuntime[ev.id];
            const todayCnt = getTodayCompletedCount(state.eventLogs, ev.id);
            const goal = getEffectiveDailyGoal(ev, state.dailyGoalOverrides);
            const stoppedToday = Boolean(rt?.goalStoppedToday || isEventStoppedToday(ev, state.dailyGoalOverrides));
            const pct = goal > 0 ? Math.min(100, Math.round((todayCnt / goal) * 100)) : 0;
            const isFocused = focusedEvent?.id === ev.id;
            const isUrgent = hero.urgentEventIds.includes(ev.id);

            return (
              <div
                key={ev.id}
                onClick={() => selectFocused(ev.id)}
                className={`app-no-drag shrink-0 w-[268px] rounded-2xl backdrop-blur-md p-3.5 cursor-pointer transition flex flex-col justify-between border ${
                  isUrgent
                    ? 'bg-black/30 border-amber-300 ring-2 ring-amber-300/60 shadow-[0_0_24px_rgba(252,211,77,0.35)]'
                    : isFocused
                    ? 'bg-black/30 border-white/75 shadow-[0_10px_28px_rgba(0,0,0,0.2)]'
                    : 'bg-black/20 border-white/20 hover:bg-black/25 hover:border-white/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-white/95 min-w-0">
                    <EventIcon icon={ev.visual.icon} className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{ev.name}</span>
                    {ev.pinned && <Pin className="w-3 h-3 text-amber-200 shrink-0" />}
                    {isUrgent && (
                      <span className="rounded-md bg-amber-300 text-slate-950 px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 animate-pulse">
                        即将到点
                      </span>
                    )}
                  </div>

                  <span className="text-[11px] font-bold text-white/85 shrink-0">
                    {goal > 0
                      ? `${todayCnt}/${goal} ${ev.completion.unit}`
                      : `今日 ${todayCnt} ${ev.completion.unit}`}
                  </span>
                </div>

                <div className="mt-2 flex items-end justify-between gap-2">
                  <div>
                    <div className="font-display text-2xl tracking-wide leading-none">
                      {formatCountdown(rt?.remainingSec)}
                    </div>
                    <div className="mt-1 text-[10px] text-white/75">
                      {stoppedToday ? '今日已达标 · 已停止'
                        : rt?.idle ? '离席中，返回后重新计时'
                        : rt?.workPaused ? '非工作时段，已冻结'
                        : rt?.nextTimeLabel
                        ? `${ev.schedule.type === 'daily' ? '下次' : ''} ${rt.nextTimeLabel}`
                        : ev.schedule.type === 'interval'
                        ? `每 ${ev.schedule.intervalMin} 分钟`
                        : '待触发'}
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-1"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {ev.schedule.type === 'interval' && (
                      <button
                        onClick={() => window.sipApi.resetEventTimer(ev.id)}
                        className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 transition"
                        title="重置计时"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => handlePrimaryAction(ev)}
                      className="px-2.5 py-1.5 rounded-xl bg-white/25 hover:bg-white/35 text-[11px] font-extrabold transition whitespace-nowrap"
                    >
                      {ev.completion.mode === 'check_in' ? '+1' : '开始'}
                    </button>
                  </div>
                </div>

                {goal > 0 && (
                  <div className="mt-2.5 h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-white transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}

          {/* Add / Manage Events Quick Card */}
          <button
            onClick={onOpenEvents}
            className="app-no-drag shrink-0 w-[132px] rounded-2xl bg-black/15 hover:bg-black/25 border border-dashed border-white/35 hover:border-white/70 backdrop-blur-md p-3.5 flex flex-col items-center justify-center gap-1.5 text-white/85 hover:text-white transition"
          >
            <span className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center">
              <Plus className="w-5 h-5" />
            </span>
            <span className="text-xs font-extrabold">管理事件</span>
            <span className="text-[10px] text-white/70">共 {state.events.length} 项</span>
          </button>
        </div>
      </div>
    </div>
  );
};
