import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Home, Sparkles } from 'lucide-react';
import { getEffectiveDailyGoal } from '../../shared/events';
import {
  PET_SIZE_SPECS,
  pickPetClickLine,
  resolvePetCharacter,
  resolvePetQuickActions,
  resolvePetVisualState,
} from '../../shared/pet';
import { RuntimeState } from '../../shared/types';
import { formatDateKey, getTodayCompletedCount } from '../utils/stats';
import { EventIcon } from './EventIcon';
import { PoseImage } from './PoseImage';

interface PetViewProps {
  state: RuntimeState;
}

const DRAG_THRESHOLD_PX = 5;
const DOUBLE_CLICK_DELAY_MS = 220;
const CLICK_BUBBLE_MS = 3000;
const HOVER_SHOW_DELAY_MS = 220;
const HOVER_HIDE_DELAY_MS = 320;

export const PetView: React.FC<PetViewProps> = ({ state }) => {
  const [hovered, setHovered] = useState(false);
  const [capsuleVisible, setCapsuleVisible] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [clickBubbleText, setClickBubbleText] = useState<string | null>(null);
  const [clickInteractUntil, setClickInteractUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionBusy, setActionBusy] = useState(false);

  const ignoreMouseRef = useRef(true);
  const draggingRef = useRef(false);
  const pointerStateRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    startY: number;
    moved: boolean;
  }>({ active: false, pointerId: null, startX: 0, startY: 0, moved: false });
  const dragRafRef = useRef<number | null>(null);
  const clickTimerRef = useRef<number | null>(null);
  const bubbleExpireTimerRef = useRef<number | null>(null);
  const hoverShowTimerRef = useRef<number | null>(null);
  const hoverHideTimerRef = useRef<number | null>(null);
  const lastClickLineRef = useRef<string | null>(null);

  const petSettings = state.settings.pet;
  const spec = PET_SIZE_SPECS[petSettings?.size ?? 'md'];
  const character = resolvePetCharacter(state);
  const { checkInEvent, timedEvent } = resolvePetQuickActions(state);
  const todayKey = formatDateKey(new Date(nowMs));

  const visual = resolvePetVisualState(
    state,
    { hovered, dragging, clickBubbleText, clickInteractUntil },
    nowMs,
    todayKey
  );

  const setIgnoreMouse = useCallback((ignore: boolean) => {
    if (ignoreMouseRef.current === ignore) return;
    ignoreMouseRef.current = ignore;
    window.sipApi?.setPetIgnoreMouse(ignore);
  }, []);

  const clearHoverTimers = useCallback(() => {
    if (hoverShowTimerRef.current !== null) {
      window.clearTimeout(hoverShowTimerRef.current);
      hoverShowTimerRef.current = null;
    }
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }
  }, []);

  const handleHitZoneEnter = useCallback(() => {
    if (draggingRef.current) return;
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }
    setHovered(true);
    if (!capsuleVisible && hoverShowTimerRef.current === null) {
      hoverShowTimerRef.current = window.setTimeout(() => {
        hoverShowTimerRef.current = null;
        if (!draggingRef.current) {
          setCapsuleVisible(true);
        }
      }, HOVER_SHOW_DELAY_MS);
    }
  }, [capsuleVisible]);

  const handleHitZoneLeave = useCallback(() => {
    if (draggingRef.current) return;
    if (hoverShowTimerRef.current !== null) {
      window.clearTimeout(hoverShowTimerRef.current);
      hoverShowTimerRef.current = null;
    }
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
    }
    hoverHideTimerRef.current = window.setTimeout(() => {
      hoverHideTimerRef.current = null;
      setHovered(false);
      setCapsuleVisible(false);
    }, HOVER_HIDE_DELAY_MS);
  }, []);

  // Refresh nowMs precisely when celebration ends so we never need a polling interval
  useEffect(() => {
    setNowMs(Date.now());
    if (state.celebrateUntil > Date.now()) {
      const delay = Math.max(50, state.celebrateUntil - Date.now() + 60);
      const timer = window.setTimeout(() => setNowMs(Date.now()), delay);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [state.celebrateUntil]);

  // Global transparent click-through hit testing + drag move tracking
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (pointerStateRef.current.active) {
        setIgnoreMouse(false);
        const dx = e.screenX - pointerStateRef.current.startX;
        const dy = e.screenY - pointerStateRef.current.startY;
        if (!pointerStateRef.current.moved && Math.hypot(dx, dy) >= DRAG_THRESHOLD_PX) {
          pointerStateRef.current.moved = true;
          draggingRef.current = true;
          setDragging(true);
          clearHoverTimers();
          setCapsuleVisible(false);
          if (clickTimerRef.current !== null) {
            window.clearTimeout(clickTimerRef.current);
            clickTimerRef.current = null;
          }
        }
        if (pointerStateRef.current.moved && dragRafRef.current === null) {
          dragRafRef.current = window.requestAnimationFrame(() => {
            dragRafRef.current = null;
            if (draggingRef.current) {
              window.sipApi?.movePetDrag();
            }
          });
        }
        return;
      }

      const target = document.elementFromPoint(e.clientX, e.clientY);
      const isHit = Boolean(target?.closest('[data-pet-hit="true"]'));
      setIgnoreMouse(!isHit);
    };

    const finishPointer = (canceled: boolean) => {
      if (!pointerStateRef.current.active) return;
      const wasMoved = pointerStateRef.current.moved;
      pointerStateRef.current = { active: false, pointerId: null, startX: 0, startY: 0, moved: false };
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      if (wasMoved) {
        draggingRef.current = false;
        setDragging(false);
        window.sipApi?.endPetDrag();
        return;
      }
      if (canceled) return;

      // Single vs double click differentiation
      if (clickTimerRef.current !== null) {
        window.clearTimeout(clickTimerRef.current);
        clickTimerRef.current = null;
        window.sipApi?.openMainWindow();
      } else {
        clickTimerRef.current = window.setTimeout(() => {
          clickTimerRef.current = null;
          const now = Date.now();
          const line = pickPetClickLine(state, character, lastClickLineRef.current, formatDateKey(new Date(now)));
          lastClickLineRef.current = line;
          setNowMs(now);
          setClickBubbleText(line);
          setClickInteractUntil(now + CLICK_BUBBLE_MS);
          if (bubbleExpireTimerRef.current !== null) {
            window.clearTimeout(bubbleExpireTimerRef.current);
          }
          bubbleExpireTimerRef.current = window.setTimeout(() => {
            bubbleExpireTimerRef.current = null;
            setNowMs(Date.now());
            setClickBubbleText(null);
            setClickInteractUntil(0);
          }, CLICK_BUBBLE_MS + 60);
        }, DOUBLE_CLICK_DELAY_MS);
      }
    };

    const onPointerUp = () => finishPointer(false);
    const onPointerCancel = () => finishPointer(true);
    const onMouseLeave = () => {
      if (!draggingRef.current) {
        setIgnoreMouse(true);
        handleHitZoneLeave();
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    document.documentElement.addEventListener('mouseleave', onMouseLeave);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
    };
  }, [character, clearHoverTimers, handleHitZoneLeave, setIgnoreMouse, state]);

  useEffect(() => {
    return () => {
      clearHoverTimers();
      if (clickTimerRef.current !== null) window.clearTimeout(clickTimerRef.current);
      if (bubbleExpireTimerRef.current !== null) window.clearTimeout(bubbleExpireTimerRef.current);
      if (dragRafRef.current !== null) window.cancelAnimationFrame(dragRafRef.current);
      window.sipApi?.setPetIgnoreMouse(true);
    };
  }, [clearHoverTimers]);

  const handleFigurePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    setIgnoreMouse(false);
    pointerStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.screenX,
      startY: e.screenY,
      moved: false,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unavailable
    }
    window.sipApi?.startPetDrag();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    window.sipApi?.openPetContextMenu();
  };

  const handleQuickCheckIn = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!checkInEvent || actionBusy) return;
    setActionBusy(true);
    try {
      await window.sipApi?.checkInEvent(checkInEvent.id);
    } finally {
      setActionBusy(false);
    }
  };

  const handleQuickTimed = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (actionBusy) return;
    setActionBusy(true);
    try {
      if (timedEvent) {
        await window.sipApi?.startTimedEventNow(timedEvent.id);
      } else {
        await window.sipApi?.openMainWindow();
      }
    } finally {
      setActionBusy(false);
    }
  };

  const checkInCount = checkInEvent ? getTodayCompletedCount(state.eventLogs, checkInEvent.id) : 0;
  const checkInGoal = checkInEvent ? getEffectiveDailyGoal(checkInEvent, state.dailyGoalOverrides, todayKey) : 0;
  const checkInProgress = checkInGoal > 0 ? `${checkInCount}/${checkInGoal}` : '+1';

  const figureAnimClass = dragging
    ? 'pet-drag-tilt'
    : visual.mood === 'celebrating'
    ? 'toon-celebrate'
    : visual.mood === 'toast_react'
    ? 'toast-nod'
    : visual.mood === 'resting'
    ? 'pet-rest-breathe opacity-90'
    : visual.mood === 'interactive' || visual.mood === 'urgent'
    ? 'pet-hover-lift'
    : 'pet-float';

  const showCapsule = capsuleVisible && !dragging;

  return (
    <div className="w-full h-full bg-transparent select-none overflow-hidden flex flex-col items-center justify-end pb-1.5 px-2">
      {/* Top lightweight speech bubble zone */}
      <div className="w-full flex items-end justify-center min-h-[54px] mb-1 pointer-events-none">
        {visual.bubbleText && !dragging && (
          <div
            data-pet-hit="true"
            onPointerEnter={handleHitZoneEnter}
            onPointerLeave={handleHitZoneLeave}
            onContextMenu={handleContextMenu}
            className="pet-bubble-in pointer-events-auto relative max-w-[96%] rounded-2xl px-3 py-1.5 text-[11px] font-bold leading-snug text-white shadow-lg border border-white/25 backdrop-blur-md"
            style={{
              background: `linear-gradient(135deg, ${character.bg}EB, ${character.bgDeep}F2)`,
            }}
          >
            <p className="line-clamp-2 text-center break-words">{visual.bubbleText}</p>
            <span
              className="absolute left-1/2 -bottom-1.5 -translate-x-1/2 w-2.5 h-2.5 rotate-45 border-r border-b border-white/25"
              style={{ backgroundColor: character.bgDeep }}
            />
          </div>
        )}
      </div>

      {/* Interactive 3D character body */}
      <div
        data-pet-hit="true"
        role="button"
        aria-label={`${character.zhName} 轻桌宠`}
        onPointerEnter={handleHitZoneEnter}
        onPointerLeave={handleHitZoneLeave}
        onPointerDown={handleFigurePointerDown}
        onContextMenu={handleContextMenu}
        className={`relative flex flex-col items-center justify-end ${
          dragging ? 'cursor-grabbing' : 'cursor-grab'
        }`}
        style={{ height: spec.figureHeight + 10, width: Math.round(spec.figureHeight * 0.96) }}
      >
        {visual.showSparkles && !dragging && (
          <Sparkles className="pointer-events-none absolute -top-1 right-1 w-4 h-4 text-amber-200 drop-shadow toon-celebrate" />
        )}
        {visual.showUrgentDot && !dragging && (
          <span
            className="pointer-events-none absolute top-1 right-2 w-2.5 h-2.5 rounded-full bg-amber-300 ring-4 ring-amber-300/35 animate-pulse"
            title={visual.urgentEvent ? `即将到点：${visual.urgentEvent.name}` : undefined}
          />
        )}

        <PoseImage
          character={character}
          pose={visual.pose}
          alt={character.zhName}
          className={`pointer-events-none select-none object-contain object-bottom drop-shadow-[0_10px_14px_rgba(15,23,42,0.34)] transition-transform duration-200 ${figureAnimClass}`}
          style={{ height: spec.figureHeight, width: '100%' }}
        />

        {/* Soft grounding shadow */}
        <div
          className="pointer-events-none -mt-1.5 h-2.5 rounded-full bg-slate-950/25 blur-[3px] transition-all duration-200"
          style={{ width: dragging ? '42%' : '56%', opacity: dragging ? 0.45 : 0.85 }}
        />
      </div>

      {/* Bottom hover quick-action pill */}
      <div className="w-full h-9 mt-1 flex items-center justify-center pointer-events-none">
        {showCapsule && (
          <div
            data-pet-hit="true"
            onPointerEnter={handleHitZoneEnter}
            onPointerLeave={handleHitZoneLeave}
            onContextMenu={handleContextMenu}
            className="pet-capsule-in pointer-events-auto inline-flex items-center gap-1 rounded-full bg-slate-900/82 text-white border border-white/25 backdrop-blur-md px-1.5 py-1 shadow-xl"
          >
            {checkInEvent && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleQuickCheckIn}
                title={`${checkInEvent.name} · ${checkInEvent.completion.actionLabel}`}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-extrabold text-slate-900 bg-white hover:scale-[1.03] active:scale-95 disabled:opacity-60 transition"
              >
                <EventIcon icon={checkInEvent.visual.icon} className="w-3 h-3 shrink-0" />
                <span>{checkInProgress}</span>
              </button>
            )}
            <button
              type="button"
              disabled={actionBusy}
              onClick={handleQuickTimed}
              title={
                timedEvent
                  ? `${timedEvent.name} · ${timedEvent.completion.actionLabel}`
                  : '打开主界面'
              }
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-white/95 bg-white/15 hover:bg-white/25 active:scale-95 disabled:opacity-60 transition"
            >
              {timedEvent ? (
                <>
                  <EventIcon icon={timedEvent.visual.icon} className="w-3 h-3 shrink-0" />
                  <span className="max-w-[52px] truncate">
                    {timedEvent.name.slice(0, 4)}
                  </span>
                </>
              ) : (
                <>
                  <Home className="w-3 h-3 shrink-0" />
                  <span>主界面</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
