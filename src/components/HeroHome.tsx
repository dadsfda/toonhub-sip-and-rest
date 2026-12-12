import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Coffee,
  Droplets,
  Flame,
  Lock,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Undo2,
} from 'lucide-react';
import { CHARACTERS, getCharacterById } from '../../shared/characters';
import { CharacterId, RuntimeState } from '../../shared/types';
import {
  ActiveHeroContext,
  computeWaterStreak,
  formatMMSS,
  getTodayBreakLogs,
  getTodayWaterLogs,
} from '../utils/stats';

interface HeroHomeProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
}

export const HeroHome: React.FC<HeroHomeProps> = ({ state, hero }) => {
  const stageRef = useRef<HTMLDivElement>(null);
  const [popKey, setPopKey] = useState(0);
  const [slideDir, setSlideDir] = useState<-1 | 1>(1);
  const [exitingCharId, setExitingCharId] = useState<CharacterId | null>(null);
  const [hasSwitched, setHasSwitched] = useState(false);
  const prevCharIdRef = useRef<CharacterId>(hero.character.id);
  const exitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (prevCharIdRef.current !== hero.character.id) {
      setExitingCharId(prevCharIdRef.current);
      setHasSwitched(true);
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

  const todayWaterCount = getTodayWaterLogs(state.waterLogs).length;
  const todayBreaks = getTodayBreakLogs(state.breakLogs);
  const completedBreaksToday = todayBreaks.filter((b) => b.status === 'completed').length;
  const goal = state.settings.dailyWaterGoalCups;
  const progressPct = Math.min(100, Math.round((todayWaterCount / Math.max(1, goal)) * 100));
  const streak = computeWaterStreak(state.waterLogs, goal);

  const currentIdx = CHARACTERS.findIndex((c) => c.id === hero.character.id);
  const prevChar = CHARACTERS[(currentIdx - 1 + CHARACTERS.length) % CHARACTERS.length];
  const nextChar = CHARACTERS[(currentIdx + 1) % CHARACTERS.length];

  useEffect(() => {
    if (hero.isCelebrating) {
      setPopKey((k) => k + 1);
    }
  }, [hero.isCelebrating, todayWaterCount]);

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

  const switchCharacter = (dir: -1 | 1) => {
    setSlideDir(dir);
    const nextIndex = (currentIdx + dir + CHARACTERS.length) % CHARACTERS.length;
    const target = CHARACTERS[nextIndex];
    window.sipApi.updateSettings({
      characterMode: 'locked',
      lockedCharacterId: target.id,
    });
  };

  const toggleCharacterMode = () => {
    if (state.settings.characterMode === 'auto') {
      window.sipApi.updateSettings({
        characterMode: 'locked',
        lockedCharacterId: hero.character.id,
      });
    } else {
      window.sipApi.updateSettings({
        characterMode: 'auto',
      });
    }
  };

  const handleDrink = async () => {
    await window.sipApi.drinkCup();
    setPopKey((k) => k + 1);
  };

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="toon-stage relative flex-1 flex flex-col justify-between overflow-hidden px-7 pb-6 pt-3 text-white"
      style={{ backgroundColor: hero.character.bg }}
    >
      <div className="toon-stage-light" />
      <div className="toon-scanlines" />

      {/* Top info bar: Character Signal Badge + Streak + Auto/Lock toggle */}
      <div className="relative z-20 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="rounded-full bg-black/20 px-3 py-1 text-xs font-bold tracking-wider uppercase backdrop-blur-md border border-white/20">
            {hero.character.channel} · {hero.character.zhName}
          </span>
          <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-semibold backdrop-blur-md">
            {hero.statusLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 rounded-full bg-black/20 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/15">
            <Flame className="w-3.5 h-3.5 text-amber-200" />
            <span>连续达标 {streak} 天</span>
          </div>

          <button
            onClick={toggleCharacterMode}
            className="app-no-drag flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 px-3 py-1 text-xs font-semibold backdrop-blur-md border border-white/25 transition"
            title="点击切换「自动场景切人」或「锁定当前本命角色」"
          >
            {state.settings.characterMode === 'auto' ? (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>自动切人</span>
              </>
            ) : (
              <>
                <Lock className="w-3.5 h-3.5" />
                <span>已锁定本命</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Center Hero Stage: Giant Display Backdrop + Side Preview Figures + Center 3D Figurine */}
      <div className="relative z-10 flex-1 flex items-center justify-center min-h-[300px] my-1">
        {/* Giant TOONHUB Backdrop Typography */}
        <div className="toon-title-parallax pointer-events-none select-none absolute inset-0 flex items-center justify-center">
          <span className="font-display text-[clamp(96px,15vw,185px)] leading-none tracking-tight text-white/95 uppercase drop-shadow-[0_12px_30px_rgba(0,0,0,0.12)] whitespace-nowrap">
            {hero.backdropWord}
          </span>
        </div>

        {/* Left Side Preview Character */}
        <button
          key={`left-${prevChar.id}`}
          onClick={() => switchCharacter(-1)}
          className="app-no-drag toon-side-enter group hidden md:flex flex-col items-center absolute left-6 bottom-6 z-10 opacity-65 hover:opacity-100 transition duration-300"
          title={`切换到 ${prevChar.zhName}`}
        >
          <img
            src={prevChar.src}
            alt={prevChar.name}
            className="h-32 w-auto object-contain blur-[1.2px] group-hover:blur-0 group-hover:scale-110 transition duration-300 drop-shadow-[0_14px_20px_rgba(0,0,0,0.22)]"
            draggable={false}
          />
        </button>

        {/* Right Side Preview Character */}
        <button
          key={`right-${nextChar.id}`}
          onClick={() => switchCharacter(1)}
          className="app-no-drag toon-side-enter group hidden md:flex flex-col items-center absolute right-6 bottom-6 z-10 opacity-65 hover:opacity-100 transition duration-300"
          title={`切换到 ${nextChar.zhName}`}
        >
          <img
            src={nextChar.src}
            alt={nextChar.name}
            className="h-32 w-auto object-contain blur-[1.2px] group-hover:blur-0 group-hover:scale-110 transition duration-300 drop-shadow-[0_14px_20px_rgba(0,0,0,0.22)]"
            draggable={false}
          />
        </button>

        {/* Outgoing Center 3D Figurine sliding & shrinking away */}
        {exitingCharId && (
          <div
            key={`exit-${exitingCharId}-${slideDir}`}
            className={`pointer-events-none absolute z-10 flex flex-col items-center ${
              slideDir === 1 ? 'toon-exit-to-left' : 'toon-exit-to-right'
            }`}
          >
            <div className="mb-1 opacity-0 px-4 py-2 text-xs">placeholder</div>
            <img
              src={getCharacterById(exitingCharId).src}
              alt="exiting"
              className="h-[295px] md:h-[325px] w-auto object-contain drop-shadow-[0_26px_38px_rgba(0,0,0,0.28)]"
              draggable={false}
            />
          </div>
        )}

        {/* Center Active 3D Figurine sliding & scaling up into center */}
        <div className="toon-figure-parallax relative z-20 flex flex-col items-center">
          {/* Speech Bubble */}
          <div
            key={`quote-${hero.character.id}-${hero.quote}`}
            className="mb-1 max-w-xs rounded-2xl bg-white/95 text-slate-800 px-4 py-2 text-xs font-semibold shadow-lg border border-white/60 text-center transition-all duration-300"
          >
            {hero.quote}
          </div>

          <div
            key={`enter-${hero.character.id}`}
            className={
              hasSwitched
                ? slideDir === 1
                  ? 'toon-enter-from-right'
                  : 'toon-enter-from-left'
                : ''
            }
          >
            <div key={popKey} className={hero.isCelebrating ? 'toon-celebrate' : 'toon-float'}>
              <img
                src={hero.character.src}
                alt={hero.character.name}
                className="h-[295px] md:h-[325px] w-auto object-contain drop-shadow-[0_26px_38px_rgba(0,0,0,0.32)]"
                draggable={false}
              />
            </div>
          </div>
        </div>

        {/* Left/Right Circular Switch Arrows (TOONHUB signature) */}
        <div className="app-no-drag absolute left-0 bottom-2 z-30 flex items-center gap-2.5">
          <button
            onClick={() => switchCharacter(-1)}
            className="w-10 h-10 rounded-full border border-white/65 bg-black/10 hover:bg-white/25 flex items-center justify-center backdrop-blur-md transition"
            title="上一位 3D 角色"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            onClick={() => switchCharacter(1)}
            className="w-10 h-10 rounded-full border border-white/65 bg-black/10 hover:bg-white/25 flex items-center justify-center backdrop-blur-md transition"
            title="下一位 3D 角色"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Right-bottom Primary +1 Cup CTA + Undo */}
        <div className="app-no-drag absolute right-0 bottom-2 z-30 flex items-center gap-2">
          {todayWaterCount > 0 && (
            <button
              onClick={() => window.sipApi.undoLastCup()}
              className="h-11 px-3 rounded-2xl bg-black/20 hover:bg-black/30 border border-white/25 backdrop-blur-md flex items-center gap-1 text-xs font-semibold transition"
              title="撤销今天最后一杯记录"
            >
              <Undo2 className="w-4 h-4" />
              <span>撤销</span>
            </button>
          )}
          <button
            onClick={handleDrink}
            className="h-12 px-6 rounded-2xl bg-white text-slate-900 hover:scale-[1.03] active:scale-[0.98] shadow-[0_12px_30px_rgba(0,0,0,0.22)] font-extrabold text-sm flex items-center gap-2 transition"
          >
            <Droplets className="w-5 h-5 text-sky-500 fill-sky-400" />
            <span>喝了一杯 +1</span>
          </button>
        </div>
      </div>

      {/* Bottom Dock: Water Progress Bar + Dual Independent Timers */}
      <div className="relative z-20 grid grid-cols-1 md:grid-cols-12 gap-3.5 pt-2">
        {/* Daily Water Progress Card */}
        <div className="md:col-span-4 rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4 flex flex-col justify-between">
          <div className="flex items-center justify-between text-xs font-semibold text-white/85">
            <span className="flex items-center gap-1.5">
              <Droplets className="w-4 h-4" /> 今日饮水进度
            </span>
            <span className="font-bold text-white">
              {todayWaterCount} / {goal} 杯 ({progressPct}%)
            </span>
          </div>
          <div className="mt-2.5 h-2.5 w-full rounded-full bg-black/25 overflow-hidden">
            <div
              className="h-full rounded-full bg-white transition-all duration-500"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-white/75">
            <span>今日已完成休息：{completedBreaksToday} 次</span>
            <span>{todayWaterCount >= goal ? '已达成目标 🎉' : `还差 ${goal - todayWaterCount} 杯`}</span>
          </div>
        </div>

        {/* Water Timer Card */}
        <div className="md:col-span-4 rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
              <Droplets className="w-3.5 h-3.5" />
              <span>下次喝水提醒</span>
              {!state.settings.waterEnabled && (
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">已关闭</span>
              )}
            </div>
            <div className="mt-1 font-display text-3xl tracking-wide leading-none">
              {state.settings.waterEnabled ? formatMMSS(state.waterRemainingSec) : '--:--'}
            </div>
          </div>
          <div className="app-no-drag flex items-center gap-1.5">
            <button
              onClick={() => window.sipApi.resetWaterTimer()}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition"
              title="重置喝水计时"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={() => window.sipApi.togglePause()}
              className="p-2 rounded-xl bg-white/20 hover:bg-white/30 transition"
              title={state.paused ? '恢复全部提醒' : '暂停全部提醒'}
            >
              {state.paused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Break Timer Card */}
        <div className="md:col-span-4 rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4 flex items-center justify-between">
          <div>
            <div className="text-xs font-semibold text-white/80 flex items-center gap-1.5">
              <Coffee className="w-3.5 h-3.5" />
              <span>下次休息提醒</span>
              {!state.settings.breakEnabled && (
                <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px]">已关闭</span>
              )}
            </div>
            <div className="mt-1 font-display text-3xl tracking-wide leading-none">
              {state.settings.breakEnabled ? formatMMSS(state.breakRemainingSec) : '--:--'}
            </div>
          </div>
          <div className="app-no-drag flex items-center gap-1.5">
            <button
              onClick={() => window.sipApi.resetBreakTimer()}
              className="p-2 rounded-xl bg-white/15 hover:bg-white/25 transition"
              title="重置休息计时"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={() => window.sipApi.startBreakNow()}
              className="px-3 py-2 rounded-xl bg-white/25 hover:bg-white/35 text-xs font-bold transition"
              title="立即进入休息倒计时"
            >
              立即休息
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
