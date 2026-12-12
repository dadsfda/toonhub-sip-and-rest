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
import { CheckCircle2, Coffee, Droplets, Flame, Trash2, TrendingUp, XCircle } from 'lucide-react';
import { RuntimeState } from '../../shared/types';
import {
  ActiveHeroContext,
  buildDailySeries,
  computeWaterStreak,
  formatTimeHM,
  getTodayBreakLogs,
  getTodayWaterLogs,
} from '../utils/stats';

interface DashboardViewProps {
  state: RuntimeState;
  hero: ActiveHeroContext;
}

type TimelineItem =
  | { kind: 'water'; id: string; timestamp: number; dateKey: string }
  | {
      kind: 'break';
      id: string;
      timestamp: number;
      dateKey: string;
      status: 'completed' | 'skipped';
      durationSec: number;
    };

export const DashboardView: React.FC<DashboardViewProps> = ({ state, hero }) => {
  const [rangeDays, setRangeDays] = useState<7 | 30>(7);

  const goal = state.settings.dailyWaterGoalCups;
  const streak = computeWaterStreak(state.waterLogs, goal);
  const todayWater = getTodayWaterLogs(state.waterLogs).length;
  const todayBreaks = getTodayBreakLogs(state.breakLogs);

  const series = useMemo(
    () => buildDailySeries(state.waterLogs, state.breakLogs, goal, rangeDays),
    [state.waterLogs, state.breakLogs, goal, rangeDays]
  );

  const rangeStats = useMemo(() => {
    const totalWater = series.reduce((sum, p) => sum + p.waterCups, 0);
    const avgWater = (totalWater / Math.max(1, series.length)).toFixed(1);
    const totalCompleted = series.reduce((sum, p) => sum + p.breaksCompleted, 0);
    const totalSkipped = series.reduce((sum, p) => sum + p.breaksSkipped, 0);
    const totalBreaks = totalCompleted + totalSkipped;
    const breakRate = totalBreaks > 0 ? Math.round((totalCompleted / totalBreaks) * 100) : 0;
    return { totalWater, avgWater, totalCompleted, totalSkipped, totalBreaks, breakRate };
  }, [series]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const merged: TimelineItem[] = [
      ...state.waterLogs.map((w) => ({
        kind: 'water' as const,
        id: w.id,
        timestamp: w.timestamp,
        dateKey: w.dateKey,
      })),
      ...state.breakLogs.map((b) => ({
        kind: 'break' as const,
        id: b.id,
        timestamp: b.timestamp,
        dateKey: b.dateKey,
        status: b.status,
        durationSec: b.durationSec,
      })),
    ];
    return merged.sort((a, b) => b.timestamp - a.timestamp).slice(0, 60);
  }, [state.waterLogs, state.breakLogs]);

  return (
    <div
      className="flex-1 overflow-y-auto px-7 pb-8 pt-3 text-white transition-colors duration-500"
      style={{
        background: `linear-gradient(160deg, ${hero.character.bg} 0%, ${hero.character.bgDeep} 100%)`,
      }}
    >
      {/* Header + Range Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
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
              {hero.character.zhName}正在为你追踪饮水与休息习惯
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
              rangeDays === 30 ? 'bg-white text-slate-900 shadow' : 'text-white/85 hover:text-white'
            }`}
          >
            近 30 天（月）
          </button>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 mb-5">
        <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
          <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
            <Flame className="w-4 h-4 text-amber-200" />
            <span>连续达标天数</span>
          </div>
          <div className="mt-2 font-display text-4xl leading-none">{streak} 天</div>
          <div className="mt-1.5 text-[11px] text-white/75">每日目标 {goal} 杯</div>
        </div>

        <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
          <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
            <Droplets className="w-4 h-4 text-sky-200" />
            <span>近 {rangeDays} 天日均饮水</span>
          </div>
          <div className="mt-2 font-display text-4xl leading-none">{rangeStats.avgWater} 杯</div>
          <div className="mt-1.5 text-[11px] text-white/75">累计 {rangeStats.totalWater} 杯</div>
        </div>

        <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
          <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
            <TrendingUp className="w-4 h-4 text-emerald-200" />
            <span>近 {rangeDays} 天休息完成率</span>
          </div>
          <div className="mt-2 font-display text-4xl leading-none">{rangeStats.breakRate}%</div>
          <div className="mt-1.5 text-[11px] text-white/75">
            完成 {rangeStats.totalCompleted} / 跳过 {rangeStats.totalSkipped}
          </div>
        </div>

        <div className="rounded-2xl bg-black/20 border border-white/20 backdrop-blur-md p-4">
          <div className="flex items-center gap-1.5 text-xs text-white/80 font-semibold">
            <Coffee className="w-4 h-4 text-pink-200" />
            <span>今日打卡状态</span>
          </div>
          <div className="mt-2 font-display text-4xl leading-none">
            {todayWater}/{goal}
          </div>
          <div className="mt-1.5 text-[11px] text-white/75">
            今日休息 {todayBreaks.filter((b) => b.status === 'completed').length} 次完成
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-5">
        {/* Water Trend Chart */}
        <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold flex items-center gap-1.5">
              <Droplets className="w-4 h-4" />
              <span>每日饮水杯数趋势</span>
            </h3>
            <span className="text-[11px] text-white/75">虚线为每日目标（{goal} 杯）</span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.16)" vertical={false} />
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
                  formatter={(value: number) => [`${value} 杯`, '饮水']}
                />
                <ReferenceLine
                  y={goal}
                  stroke="#FFFFFF"
                  strokeDasharray="5 5"
                  strokeOpacity={0.75}
                />
                <Bar
                  dataKey="waterCups"
                  fill="#FFFFFF"
                  fillOpacity={0.92}
                  radius={[8, 8, 2, 2]}
                  maxBarSize={32}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Break Completion vs Skipped Chart */}
        <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-extrabold flex items-center gap-1.5">
              <Coffee className="w-4 h-4" />
              <span>每日休息完成 vs 跳过</span>
            </h3>
            <div className="flex items-center gap-3 text-[11px] text-white/85">
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-emerald-300 inline-block" /> 已完成
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-sm bg-white/35 inline-block" /> 已跳过
              </span>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 10, right: 8, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.16)" vertical={false} />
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
                  dataKey="breaksCompleted"
                  name="已完成休息"
                  stackId="breaks"
                  fill="#6EE7B7"
                  radius={[0, 0, 2, 2]}
                  maxBarSize={32}
                />
                <Bar
                  dataKey="breaksSkipped"
                  name="已跳过休息"
                  stackId="breaks"
                  fill="rgba(255,255,255,0.38)"
                  radius={[8, 8, 0, 0]}
                  maxBarSize={32}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Detailed Activity Timeline */}
      <div className="rounded-3xl bg-black/20 border border-white/20 backdrop-blur-md p-5">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-extrabold">近期饮水与休息明细</h3>
          <span className="text-xs text-white/75">最近 {timeline.length} 条记录</span>
        </div>

        {timeline.length === 0 ? (
          <div className="py-10 text-center text-sm text-white/75">
            还没有打卡记录哦，回首页点一下「喝了一杯 +1」开启第一条记录吧！
          </div>
        ) : (
          <div className="divide-y divide-white/10 max-h-64 overflow-y-auto pr-1">
            {timeline.map((item) => (
              <div
                key={`${item.kind}-${item.id}`}
                className="py-2.5 flex items-center justify-between text-xs"
              >
                <div className="flex items-center gap-3">
                  <span className="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center">
                    {item.kind === 'water' ? (
                      <Droplets className="w-4 h-4 text-sky-200" />
                    ) : item.status === 'completed' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-200" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-200" />
                    )}
                  </span>
                  <div>
                    <div className="font-bold">
                      {item.kind === 'water'
                        ? '喝了一杯水 (+1)'
                        : item.status === 'completed'
                        ? `完成一次休息（${Math.max(1, Math.round(item.durationSec / 60))} 分钟）`
                        : '跳过了一次休息'}
                    </div>
                    <div className="text-[11px] text-white/70">
                      {item.dateKey} · {formatTimeHM(item.timestamp)}
                    </div>
                  </div>
                </div>

                <button
                  onClick={() =>
                    item.kind === 'water'
                      ? window.sipApi.deleteWaterLog(item.id)
                      : window.sipApi.deleteBreakLog(item.id)
                  }
                  className="p-1.5 rounded-lg text-white/60 hover:text-white hover:bg-white/15 transition"
                  title="删除此条记录"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
