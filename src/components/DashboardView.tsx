import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Award, CheckCircle2, Flame, LayoutGrid, Target, Trash2, TrendingUp, XCircle } from 'lucide-react';
import { computeAchievements } from '../utils/achievements';
import { getEffectiveDailyGoal, getExtraDailyGoalToday } from '../../shared/events';
import { ReminderEvent, RuntimeState } from '../../shared/types';
import {
  ActiveHeroContext,
  buildEventDailySeries,
  buildOverviewDailySeries,
  computeEventStreak,
  formatTimeHM,
  getTodayCompletedCount,
  getTodayLogs,
} from '../utils/stats';
import { EventIcon } from './EventIcon';

interface DashboardViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
}

export const DashboardView: React.FC<DashboardViewProps> = ({ state, hero }) => {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);
  const [selectedEventId, setSelectedEventId] = useState<'all' | string>('all');

  const events = useMemo(
    () => [...state.events].sort((a, b) => a.order - b.order),
    [state.events]
  );

  const eventMap = useMemo(() => {
    const map = new Map<string, ReminderEvent>();
    for (const ev of events) map.set(ev.id, ev);
    return map;
  }, [events]);

  const selectedEvent =
    selectedEventId === 'all' ? undefined : eventMap.get(selectedEventId);

  // Overview stats
  const overviewSeries = useMemo(
    () => buildOverviewDailySeries(state.eventLogs, rangeDays),
    [state.eventLogs, rangeDays]
  );

  const overviewStats = useMemo(() => {
    const todayLogs = getTodayLogs(state.eventLogs);
    const todayCompleted = todayLogs.filter((l) => l.status === 'completed').length;

    const totalCompleted = overviewSeries.reduce((s, p) => s + p.completed, 0);
    const totalSkipped = overviewSeries.reduce((s, p) => s + p.skipped, 0);
    const activeDays = overviewSeries.filter((p) => p.completed > 0).length;

    const goalEvents = events.filter((e) => e.enabled && e.completion.dailyGoal > 0);
    const goalMetCount = goalEvents.filter(
      (e) => getTodayCompletedCount(state.eventLogs, e.id) >= e.completion.dailyGoal
    ).length;

    let bestStreak = 0;
    let bestEventName = '暂无';
    for (const ev of events) {
      const st = computeEventStreak(state.eventLogs, ev);
      if (st > bestStreak) {
        bestStreak = st;
        bestEventName = ev.name;
      }
    }

    return {
      todayCompleted,
      totalCompleted,
      totalSkipped,
      activeDays,
      goalTotal: goalEvents.length,
      goalMetCount,
      bestStreak,
      bestEventName,
    };
  }, [state.eventLogs, overviewSeries, events]);

  // Single-event stats
  const singleSeries = useMemo(
    () =>
      selectedEvent
        ? buildEventDailySeries(state.eventLogs, selectedEvent, rangeDays)
        : [],
    [state.eventLogs, selectedEvent, rangeDays]
  );

  const singleStats = useMemo(() => {
    if (!selectedEvent) return null;
    const streak = computeEventStreak(state.eventLogs, selectedEvent);
    const todayCount = getTodayCompletedCount(state.eventLogs, selectedEvent.id);
    const totalCompleted = singleSeries.reduce((s, p) => s + p.completed, 0);
    const totalSkipped = singleSeries.reduce((s, p) => s + p.skipped, 0);
    const avg = (totalCompleted / Math.max(1, singleSeries.length)).toFixed(1);
    const totalAttempts = totalCompleted + totalSkipped;
    const rate =
      totalAttempts > 0 ? Math.round((totalCompleted / totalAttempts) * 100) : 0;
    const goalMetDays =
      selectedEvent.completion.dailyGoal > 0
        ? singleSeries.filter((p) => p.completed >= selectedEvent.completion.dailyGoal)
            .length
        : singleSeries.filter((p) => p.completed > 0).length;

    return {
      streak,
      todayCount,
      totalCompleted,
      totalSkipped,
      avg,
      rate,
      goalMetDays,
    };
  }, [selectedEvent, state.eventLogs, singleSeries]);

  const timeline = useMemo(() => {
    const filtered =
      selectedEvent
        ? state.eventLogs.filter((l) => l.eventId === selectedEvent.id)
        : state.eventLogs;
    return [...filtered].sort((a, b) => b.timestamp - a.timestamp).slice(0, 80);
  }, [state.eventLogs, selectedEvent]);

  const achievements = useMemo(
    () => computeAchievements(state.eventLogs, events),
    [state.eventLogs, events]
  );

  return (
    <div
      className="flex-1 overflow-y-auto px-7 pb-8 pt-3 text-white transition-colors duration-500"
      style={{
        background: `linear-gradient(160deg, ${hero.character.bg} 0%, ${hero.character.bgDeep} 100%)`,
      }}
    >
      {/* Header + Range Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <img
            src={hero.character.src}
            alt={hero.character.name}
            className="h-12 w-12 object-contain drop-shadow-md"
            draggable={false}
          />
          <div>
            <h2 className="text-xl font-extrabold tracking-tight">健康数据看板</h2>
            <p className="text-xs text-white/80">
              {hero.character.zhName}正在为你追踪全部 {events.length} 项提醒习惯
            </p>
          </div>
        </div>

        <div className="flex items-center rounded-2xl bg-black/20 p-1 border border-white/20">
          <button
            onClick={() => setRangeDays(7)}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition ${
              rangeDays === 7 ? 'bg-white text-slate-900 shadow' : 'text-white/85 hover:text-white'
            }`}
          >
            近 7 天（周）
          </button>
          <button
            onClick={() => setRangeDays(30)}
            className={`px-4 py-1.5 rounded-xl text-xs font-bold transition ${
              rangeDays === 30
                ? 'bg-white text-slate-900 shadow'
                : 'text-white/85 hover:text-white'
            }`}
          >
            近 30 天（月）
          </button>
        </div>
      </div>

      {/* Event Filter Pills */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4">
        <button
          onClick={() => setSelectedEventId('all')}
          className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition ${
            selectedEventId === 'all'
              ? 'bg-white text-slate-900 border-white shadow'
              : 'bg-black/20 text-white/85 border-white/20 hover:bg-white/15'
          }`}
        >
          <LayoutGrid className="w-3.5 h-3.5" />
          <span>全部总览</span>
        </button>

        {events.map((ev) => {
          const active = selectedEventId === ev.id;
          return (
            <button
              key={ev.id}
              onClick={() => setSelectedEventId(ev.id)}
              className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-bold flex items-center gap-1.5 border transition ${
                active
                  ? 'bg-white text-slate-900 border-white shadow'
                  : 'bg-black/20 text-white/85 border-white/20 hover:bg-white/15'
              }`}
            >
              <EventIcon icon={ev.visual.icon} className="w-3.5 h-3.5" />
              <span>{ev.name}</span>
              {!ev.enabled && <span className="text-[10px] opacity-65">(停用)</span>}
            </button>
          );
        })}
      </div>

      {/* OVERVIEW MODE */}
      {!selectedEvent ? (
        <>
          {/* Overview KPI Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
            <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
              <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                <span>今日累计完成</span>
              </div>
              <div className="mt-2 font-display text-4xl leading-none">
                {overviewStats.todayCompleted} 次
              </div>
              <div className="mt-1.5 text-[11px] text-white/75">
                涵盖全部提醒事件
              </div>
            </div>

            <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
              <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                <Target className="w-4 h-4 text-sky-200" />
                <span>今日目标达标</span>
              </div>
              <div className="mt-2 font-display text-4xl leading-none">
                {overviewStats.goalTotal > 0
                  ? `${overviewStats.goalMetCount}/${overviewStats.goalTotal}`
                  : '--'}
              </div>
              <div className="mt-1.5 text-[11px] text-white/75">
                {overviewStats.goalTotal > 0
                  ? `${overviewStats.goalTotal} 个已设每日目标的习惯`
                  : '暂无设置每日目标的事件'}
              </div>
            </div>

            <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
              <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                <TrendingUp className="w-4 h-4 text-pink-200" />
                <span>近 {rangeDays} 天总完成</span>
              </div>
              <div className="mt-2 font-display text-4xl leading-none">
                {overviewStats.totalCompleted} 次
              </div>
              <div className="mt-1.5 text-[11px] text-white/75">
                活跃 {overviewStats.activeDays} / {rangeDays} 天 · 跳过 {overviewStats.totalSkipped} 次
              </div>
            </div>

            <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
              <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                <Flame className="w-4 h-4 text-amber-200" />
                <span>最佳连续达标</span>
              </div>
              <div className="mt-2 font-display text-4xl leading-none">
                {overviewStats.bestStreak} 天
              </div>
              <div className="mt-1.5 text-[11px] text-white/75 truncate">
                {overviewStats.bestStreak > 0 ? overviewStats.bestEventName : '今天开始第一天'}
              </div>
            </div>
          </div>

          {/* Overview Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
            <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold">每日全部事件打卡趋势</h3>
                <div className="flex items-center gap-3 text-[11px] text-white/85">
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-white inline-block" /> 已完成
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-sm bg-white/35 inline-block" /> 已跳过
                  </span>
                </div>
              </div>
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={overviewSeries} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.16)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: 'rgba(255,255,255,0.85)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      interval={rangeDays === 30 ? 4 : 0}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: 'rgba(255,255,255,0.85)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.12)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        border: '1px solid rgba(255,255,255,0.18)',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    <Bar
                      dataKey="completed"
                      name="已完成"
                      stackId="all"
                      fill="#FFFFFF"
                      fillOpacity={0.92}
                      radius={[0, 0, 2, 2]}
                      maxBarSize={30}
                    />
                    <Bar
                      dataKey="skipped"
                      name="已跳过"
                      stackId="all"
                      fill="rgba(255,255,255,0.35)"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={30}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Today Per-Event Progress Breakdown */}
            <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 flex flex-col">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold">今日各事件完成进度</h3>
                <span className="text-[11px] text-white/75">点击条目查看单事件趋势</span>
              </div>
              <div className="space-y-2.5 overflow-y-auto max-h-56 pr-1">
                {events.map((ev) => {
                  const cnt = getTodayCompletedCount(state.eventLogs, ev.id);
                  const goal = getEffectiveDailyGoal(ev, state.dailyGoalOverrides);
                  const extra = getExtraDailyGoalToday(ev, state.dailyGoalOverrides);
                  const pct = goal > 0 ? Math.min(100, Math.round((cnt / goal) * 100)) : cnt > 0 ? 100 : 0;
                  return (
                    <button
                      key={ev.id}
                      onClick={() => setSelectedEventId(ev.id)}
                      className="w-full text-left rounded-2xl bg-black/15 hover:bg-black/25 border border-white/15 px-3.5 py-2.5 transition"
                    >
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="flex items-center gap-2 min-w-0">
                          <EventIcon icon={ev.visual.icon} className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{ev.name}</span>
                        </span>
                        <span className="shrink-0">
                          {goal > 0
                            ? `${cnt} / ${goal} ${ev.completion.unit}${extra > 0 ? ` (+${extra})` : ''} (${pct}%)`
                            : `${cnt} ${ev.completion.unit}`}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-white transition-all duration-500"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      ) : (
        /* SINGLE EVENT MODE */
        singleStats && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
              <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
                <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                  <Flame className="w-4 h-4 text-amber-200" />
                  <span>连续达标天数</span>
                </div>
                <div className="mt-2 font-display text-4xl leading-none">
                  {singleStats.streak} 天
                </div>
                <div className="mt-1.5 text-[11px] text-white/75">
                  {selectedEvent.completion.dailyGoal > 0
                    ? `每日目标 ${selectedEvent.completion.dailyGoal} ${selectedEvent.completion.unit}`
                    : '每日至少完成 1 次'}
                </div>
              </div>

              <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
                <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                  <EventIcon icon={selectedEvent.visual.icon} className="w-4 h-4 text-sky-200" />
                  <span>近 {rangeDays} 天日均完成</span>
                </div>
                <div className="mt-2 font-display text-4xl leading-none">
                  {singleStats.avg} {selectedEvent.completion.unit}
                </div>
                <div className="mt-1.5 text-[11px] text-white/75">
                  累计 {singleStats.totalCompleted} {selectedEvent.completion.unit}
                </div>
              </div>

              <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
                <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                  <TrendingUp className="w-4 h-4 text-emerald-200" />
                  <span>
                    {selectedEvent.completion.mode === 'timed'
                      ? `近 ${rangeDays} 天完成率`
                      : `近 ${rangeDays} 天达标天数`}
                  </span>
                </div>
                <div className="mt-2 font-display text-4xl leading-none">
                  {selectedEvent.completion.mode === 'timed'
                    ? `${singleStats.rate}%`
                    : `${singleStats.goalMetDays} 天`}
                </div>
                <div className="mt-1.5 text-[11px] text-white/75">
                  {selectedEvent.completion.mode === 'timed'
                    ? `完成 ${singleStats.totalCompleted} / 跳过 ${singleStats.totalSkipped}`
                    : `共统计 ${rangeDays} 天`}
                </div>
              </div>

              <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
                <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
                  <Target className="w-4 h-4 text-pink-200" />
                  <span>今日打卡状态</span>
                </div>
                {(() => {
                  const todayGoal = getEffectiveDailyGoal(selectedEvent, state.dailyGoalOverrides);
                  const todayExtra = getExtraDailyGoalToday(selectedEvent, state.dailyGoalOverrides);
                  return (
                    <>
                      <div className="mt-2 font-display text-4xl leading-none">
                        {todayGoal > 0
                          ? `${singleStats.todayCount}/${todayGoal}`
                          : `${singleStats.todayCount} ${selectedEvent.completion.unit}`}
                      </div>
                      <div className="mt-1.5 text-[11px] text-white/75">
                        {todayGoal > 0
                          ? singleStats.todayCount >= todayGoal
                            ? '今日已达成目标 🎉'
                            : `还差 ${todayGoal - singleStats.todayCount} ${selectedEvent.completion.unit}${todayExtra > 0 ? `（含临时+${todayExtra}）` : ''}`
                          : '保持好习惯！'}
                      </div>
                    </>
                  );
                })()}
              </div>
            </div>

            {/* Adaptive Single-Event Chart */}
            <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 mb-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold flex items-center gap-1.5">
                  <EventIcon icon={selectedEvent.visual.icon} className="w-4 h-4" />
                  <span>
                    {selectedEvent.name} ·{' '}
                    {selectedEvent.completion.mode === 'timed'
                      ? '每日完成 vs 跳过'
                      : '每日打卡趋势'}
                  </span>
                </h3>
                {selectedEvent.completion.dailyGoal > 0 && (
                  <span className="text-[11px] text-white/75">
                    虚线为每日目标（{selectedEvent.completion.dailyGoal}{' '}
                    {selectedEvent.completion.unit}）
                  </span>
                )}
              </div>

              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={singleSeries} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.16)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: 'rgba(255,255,255,0.85)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      interval={rangeDays === 30 ? 4 : 0}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: 'rgba(255,255,255,0.85)', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(255,255,255,0.12)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(15, 23, 42, 0.92)',
                        border: '1px solid rgba(255,255,255,0.18)',
                        borderRadius: '14px',
                        fontSize: '12px',
                        color: '#fff',
                      }}
                    />
                    {selectedEvent.completion.dailyGoal > 0 && (
                      <ReferenceLine
                        y={selectedEvent.completion.dailyGoal}
                        stroke="#FFFFFF"
                        strokeDasharray="5 5"
                        strokeOpacity={0.75}
                      />
                    )}
                    {selectedEvent.completion.mode === 'timed' ? (
                      <>
                        <Bar
                          dataKey="completed"
                          name="已完成"
                          stackId="timed"
                          fill="#6EE7B7"
                          radius={[0, 0, 2, 2]}
                          maxBarSize={32}
                        />
                        <Bar
                          dataKey="skipped"
                          name="已跳过"
                          stackId="timed"
                          fill="rgba(255,255,255,0.38)"
                          radius={[8, 8, 0, 0]}
                          maxBarSize={32}
                        />
                      </>
                    ) : (
                      <Bar
                        dataKey="completed"
                        name={`完成 (${selectedEvent.completion.unit})`}
                        fill="#FFFFFF"
                        fillOpacity={0.92}
                        radius={[8, 8, 2, 2]}
                        maxBarSize={32}
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </>
        )
      )}

      {/* Derived Milestone Badges (Zero Duplicate Rewards) */}
      <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5 mb-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5">
            <Award className="w-4 h-4 text-amber-200" />
            <span>里程碑徽章</span>
          </h3>
          <span className="text-[11px] text-white/75">
            已解锁 {achievements.filter((a) => a.unlocked).length} / {achievements.length}（随记录实时更新）
          </span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          {achievements.map((badge) => (
            <div
              key={badge.id}
              className={`rounded-2xl p-3 border text-left transition ${
                badge.unlocked
                  ? 'bg-white/20 border-white/50 shadow'
                  : 'bg-black/15 border-white/10 opacity-75'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-xs font-extrabold">
                <span className="truncate">{badge.title}</span>
                <Award className={`w-3.5 h-3.5 shrink-0 ${badge.unlocked ? 'text-amber-200' : 'text-white/40'}`} />
              </div>
              <p className="mt-1 text-[10px] text-white/75 line-clamp-1">{badge.description}</p>
              <div className="mt-2 h-1.5 w-full rounded-full bg-black/25 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white transition-all duration-500"
                  style={{ width: `${Math.round((badge.progress / Math.max(1, badge.target)) * 100)}%` }}
                />
              </div>
              <div className="mt-1 text-[10px] text-white/80 font-semibold">
                {badge.progress} / {badge.target} {badge.unlocked ? '· 已解锁' : ''}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Detailed Activity Timeline */}
      <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold">
            {selectedEvent ? `「${selectedEvent.name}」打卡明细` : '近期全部事件打卡明细'}
          </h3>
          <span className="text-xs text-white/75">最近 {timeline.length} 条记录</span>
        </div>

        {timeline.length === 0 ? (
          <div className="py-10 text-center text-sm text-white/75">
            还没有打卡记录哦，回首页点一下快捷打卡按钮开启第一条记录吧！
          </div>
        ) : (
          <div className="divide-y divide-white/10 max-h-64 overflow-y-auto pr-1">
            {timeline.map((item) => {
              const ev = eventMap.get(item.eventId);
              const titleName = ev?.name ?? item.eventNameSnapshot;
              const unit = ev?.completion.unit ?? '次';

              return (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                      {item.status === 'skipped' ? (
                        <XCircle className="w-4 h-4 text-rose-200" />
                      ) : ev ? (
                        <EventIcon icon={ev.visual.icon} className="w-4 h-4 text-sky-100" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                      )}
                    </span>
                    <div>
                      <div className="font-bold">
                        {item.mode === 'timed'
                          ? item.status === 'completed'
                            ? `${titleName} · 完成（${Math.max(1, Math.round((item.durationSec ?? 60) / 60))} 分钟）`
                            : `${titleName} · 已跳过`
                          : `${titleName} · 打卡 (+1 ${unit})`}
                      </div>
                      <div className="text-[11px] text-white/70">
                        {item.dateKey} · {formatTimeHM(item.timestamp)}
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => window.sipApi.deleteEventLog(item.id)}
                    className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/15 transition"
                    title="删除此条记录"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
