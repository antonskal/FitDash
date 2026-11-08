import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { EChartsOption } from 'echarts';
import type { CalendarDay } from '@/api/types';
import EChart from '@/components/charts/EChart';
import { base, categoryAxis, valueAxis } from '@/components/charts/theme';
import { C, SLEEP_HOUR_COLORS } from '@/lib/colors';
import { addDays, dayjs, fmtTs, hms, todayStr, tzDate } from '@/lib/format';
import { sleepHourLevel } from '@/lib/heatmap';
import { useDashboard } from '@/store/dashboard';

export type ScheduleView = 'bars' | 'heatmap' | 'scatter';

export const SCHEDULE_VIEWS: { id: ScheduleView; label: string }[] = [
  { id: 'bars', label: 'Floating bars' },
  { id: 'heatmap', label: 'Heatmap' },
  { id: 'scatter', label: 'Scatter + trend' },
];

interface Props {
  days: CalendarDay[];
  view: ScheduleView;
  height?: number;
}

/**
 * Evening-anchored clock axis. Times after the pivot (14:00) stay as-is, earlier
 * times get +24, so 23:30 = 23.5, 07:00 = 31 and a 13:30 wake-up = 37.5. The
 * axis defaults to 18:00 → 12:00 and stretches to fit unusual nights.
 */
const PIVOT = 14;
const DEFAULT_MIN = 18;
const DEFAULT_MAX = 36;
const SLOT_MIN = 30; // heatmap resolution in minutes

const clockLabel = (v: number) => `${String(Math.floor(((v % 24) + 24) % 24)).padStart(2, '0')}:00`;

interface Night {
  date: string;
  dayIndex: number;
  bed: number;
  wake: number;
  durationS: number;
  startTs: number;
  endTs: number;
}

export default function SleepScheduleChart({ days, view, height = 240 }: Props) {
  const activeDate = useDashboard((s) => s.activeDate);
  const setActiveDate = useDashboard((s) => s.setActiveDate);
  const tz = useDashboard((s) => s.timezone);
  const [month, setMonth] = useState(activeDate.slice(0, 7));

  useEffect(() => {
    setMonth(activeDate.slice(0, 7));
  }, [activeDate]);

  const monthStart = `${month}-01`;
  const dim = dayjs(monthStart);
  const nDays = dim.daysInMonth();
  const labels = useMemo(() => Array.from({ length: nDays }, (_, i) => String(i + 1)), [nDays]);

  const nights = useMemo<Night[]>(() => {
    const byDate = new Map(days.map((d) => [d.date, d]));
    const toClock = (ms: number) => {
      const t = tzDate(ms, tz);
      const h = t.hour() + t.minute() / 60;
      return h < PIVOT ? h + 24 : h;
    };
    const out: Night[] = [];
    for (let i = 0; i < nDays; i++) {
      const date = addDays(monthStart, i);
      const d = byDate.get(date);
      if (!d?.sleepStartTs || !d.sleepEndTs || date > todayStr()) continue;
      out.push({
        date,
        dayIndex: i,
        bed: toClock(d.sleepStartTs),
        wake: toClock(d.sleepEndTs),
        durationS: d.sleepS ?? (d.sleepEndTs - d.sleepStartTs) / 1000,
        startTs: d.sleepStartTs,
        endTs: d.sleepEndTs,
      });
    }
    return out;
  }, [days, monthStart, nDays, tz]);

  const stats = useMemo(() => {
    if (!nights.length) return null;
    const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
    const sd = (xs: number[]) => {
      const m = mean(xs);
      return Math.sqrt(mean(xs.map((x) => (x - m) ** 2)));
    };
    const beds = nights.map((n) => n.bed);
    const wakes = nights.map((n) => n.wake);
    return { bed: mean(beds), wake: mean(wakes), bedSd: sd(beds) * 60, wakeSd: sd(wakes) * 60 };
  }, [nights]);

  const fmtClock = (h: number) => {
    const total = Math.round(((h % 24) + 24) % 24 * 60);
    return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  };

  const nightTooltip = (n: Night) =>
    [
      dayjs(n.date).format('ddd, MMM D'),
      `Bed ${fmtTs(n.startTs, tz)} → Wake ${fmtTs(n.endTs, tz)}`,
      `Asleep ${hms(n.durationS)}`,
    ].join('<br/>');

  const option = useMemo<EChartsOption>(() => {
    const byIndex = new Map(nights.map((n) => [n.dayIndex, n]));
    const AXIS_MIN = Math.min(DEFAULT_MIN, ...nights.map((n) => Math.floor(n.bed)));
    const AXIS_MAX = Math.max(DEFAULT_MAX, ...nights.map((n) => Math.ceil(n.wake)));
    const clockAxis = (extra: Record<string, unknown> = {}) =>
      valueAxis({
        min: AXIS_MIN,
        max: AXIS_MAX,
        interval: 2,
        scale: false,
        axisLabel: { formatter: clockLabel },
        ...extra,
      });
    const xAxis = categoryAxis(labels, { axisLabel: { color: C.inkDim, fontSize: 10, interval: 1 } });

    if (view === 'bars') {
      return base({
        grid: { left: 48, right: 12, top: 16, bottom: 26 },
        xAxis,
        yAxis: clockAxis(),
        tooltip: {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: (params: unknown) => {
            const idx = (params as { dataIndex: number }[])[0]?.dataIndex;
            const n = byIndex.get(idx);
            return n ? nightTooltip(n) : `Day ${idx + 1}<br/>No sleep recorded`;
          },
        },
        series: [
          {
            type: 'bar',
            stack: 'window',
            silent: true,
            data: labels.map((_, i) => byIndex.get(i)?.bed ?? null),
            itemStyle: { color: 'transparent' },
            barMaxWidth: 14,
          },
          {
            type: 'bar',
            stack: 'window',
            data: labels.map((_, i) => {
              const n = byIndex.get(i);
              return n ? n.wake - n.bed : null;
            }),
            itemStyle: {
              color: (p: { dataIndex: number }) => SLEEP_HOUR_COLORS[sleepHourLevel(byIndex.get(p.dataIndex)?.durationS)],
              borderRadius: 3,
            },
            barMaxWidth: 14,
            markLine: stats
              ? {
                  silent: true,
                  symbol: 'none',
                  lineStyle: { type: 'dashed', width: 1, opacity: 0.7 },
                  label: { color: C.inkFaint, fontSize: 9, position: 'insideEndTop' },
                  data: [
                    { yAxis: stats.bed, name: `avg bed ${fmtClock(stats.bed)}`, lineStyle: { color: C.purple } },
                    { yAxis: stats.wake, name: `avg wake ${fmtClock(stats.wake)}`, lineStyle: { color: C.yellow } },
                  ],
                }
              : undefined,
          },
        ],
      });
    }

    if (view === 'heatmap') {
      const slotsPerHour = 60 / SLOT_MIN;
      const slotCount = (AXIS_MAX - AXIS_MIN) * slotsPerHour;
      const slotLabels = Array.from({ length: slotCount }, (_, s) => {
        const h = AXIS_MIN + s / slotsPerHour;
        return Number.isInteger(h) && h % 2 === 0 ? clockLabel(h) : '';
      });
      const cells: [number, number, number][] = [];
      for (const n of nights) {
        for (let s = 0; s < slotCount; s++) {
          const slotStart = AXIS_MIN + s / slotsPerHour;
          const slotEnd = slotStart + 1 / slotsPerHour;
          const overlap = Math.min(slotEnd, n.wake) - Math.max(slotStart, n.bed);
          if (overlap > 0) cells.push([n.dayIndex, s, Math.min(1, overlap * slotsPerHour)]);
        }
      }
      return base({
        grid: { left: 48, right: 12, top: 16, bottom: 26 },
        xAxis: { ...xAxis, splitArea: { show: false } },
        yAxis: categoryAxis(slotLabels, { axisLabel: { color: C.inkDim, fontSize: 10, interval: 0 } }),
        visualMap: {
          show: false,
          min: 0,
          max: 1,
          inRange: { color: ['rgba(184,119,217,0.25)', C.purple] },
        },
        tooltip: {
          trigger: 'item',
          formatter: (p: unknown) => {
            const [idx, slot] = (p as { value: [number, number, number] }).value;
            const n = byIndex.get(idx);
            const h = AXIS_MIN + slot / slotsPerHour;
            return `${n ? nightTooltip(n) : `Day ${idx + 1}`}<br/><span style="color:${C.inkFaint}">asleep at ${clockLabel(h).slice(0, 2)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}</span>`;
          },
        },
        series: [
          {
            type: 'heatmap',
            data: cells,
            itemStyle: { borderColor: C.panel, borderWidth: 1, borderRadius: 1 },
            emphasis: { itemStyle: { borderColor: C.ink } },
            progressive: 0,
          },
        ],
      });
    }

    // scatter + 7-night rolling trend
    const rolling = (key: 'bed' | 'wake') =>
      labels.map((_, i) => {
        const window = nights.filter((n) => n.dayIndex <= i && n.dayIndex > i - 7);
        if (window.length < 3) return null;
        return Math.round((window.reduce((s, n) => s + n[key], 0) / window.length) * 100) / 100;
      });
    const pts = (key: 'bed' | 'wake') => nights.map((n) => [n.dayIndex, Math.round(n[key] * 100) / 100]);
    return base({
      grid: { left: 48, right: 12, top: 22, bottom: 26 },
      legend: { data: ['Bedtime', 'Wake', 'Bed 7-night avg', 'Wake 7-night avg'], textStyle: { color: C.inkDim, fontSize: 10 }, top: 0, right: 8 },
      xAxis,
      yAxis: clockAxis(),
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const idx = (params as { dataIndex: number }[])[0]?.dataIndex;
          const n = byIndex.get(idx);
          return n ? nightTooltip(n) : `Day ${idx + 1}<br/>No sleep recorded`;
        },
      },
      series: [
        { name: 'Bed 7-night avg', type: 'line', data: rolling('bed'), connectNulls: true, showSymbol: false, smooth: 0.3, lineStyle: { color: C.purple, width: 1, type: 'dashed', opacity: 0.8 }, itemStyle: { color: C.purple } },
        { name: 'Wake 7-night avg', type: 'line', data: rolling('wake'), connectNulls: true, showSymbol: false, smooth: 0.3, lineStyle: { color: C.yellow, width: 1, type: 'dashed', opacity: 0.8 }, itemStyle: { color: C.yellow } },
        { name: 'Bedtime', type: 'scatter', data: pts('bed'), symbolSize: 8, itemStyle: { color: C.purple } },
        { name: 'Wake', type: 'scatter', data: pts('wake'), symbolSize: 8, itemStyle: { color: C.yellow } },
      ],
    });
  }, [view, nights, labels, stats, tz]); // eslint-disable-line react-hooks/exhaustive-deps

  const shift = (n: number) => setMonth(dim.add(n, 'month').format('YYYY-MM'));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1">
          <button className="btn btn-ghost px-1.5" onClick={() => shift(-1)} aria-label="Previous month">
            <ChevronLeft size={14} />
          </button>
          <span className="text-xs font-medium w-28 text-center">{dim.format('MMMM YYYY')}</span>
          <button className="btn btn-ghost px-1.5" onClick={() => shift(1)} disabled={month >= todayStr().slice(0, 7)} aria-label="Next month">
            <ChevronRight size={14} />
          </button>
        </div>
        {stats && (
          <div className="text-[11px] text-ink-dim num flex gap-4">
            <span>
              Bed <span className="font-medium" style={{ color: C.purple }}>{fmtClock(stats.bed)}</span>
              <span className="text-ink-faint"> ±{Math.round(stats.bedSd)}m</span>
            </span>
            <span>
              Wake <span className="font-medium" style={{ color: C.yellow }}>{fmtClock(stats.wake)}</span>
              <span className="text-ink-faint"> ±{Math.round(stats.wakeSd)}m</span>
            </span>
            <span>
              <span className="text-ink font-medium">{nights.length}</span> nights
            </span>
          </div>
        )}
      </div>
      <EChart
        option={option}
        height={height}
        onEvents={{
          click: (p) => {
            const { dataIndex, value } = p as { dataIndex: number; value: unknown };
            const idx = Array.isArray(value) ? Number(value[0]) : dataIndex;
            const date = addDays(monthStart, idx);
            if (nights.some((n) => n.date === date)) setActiveDate(date);
          },
        }}
      />
    </div>
  );
}
