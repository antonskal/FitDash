import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { EChartsOption } from 'echarts';
import type { CalendarDay } from '@/api/types';
import EChart from '@/components/charts/EChart';
import { base, categoryAxis, valueAxis } from '@/components/charts/theme';
import { C, SLEEP_HOUR_COLORS } from '@/lib/colors';
import { addDays, dayjs, durationShort, hms, todayStr } from '@/lib/format';
import { sleepHourLevel } from '@/lib/heatmap';
import { useDashboard } from '@/store/dashboard';

interface Props {
  days: CalendarDay[];
  height?: number;
}

/** Day-by-day hours slept for one month, with the previous month ghosted for comparison. */
export default function SleepTrendChart({ days, height = 200 }: Props) {
  const activeDate = useDashboard((s) => s.activeDate);
  const setActiveDate = useDashboard((s) => s.setActiveDate);
  const [month, setMonth] = useState(activeDate.slice(0, 7));

  useEffect(() => {
    setMonth(activeDate.slice(0, 7));
  }, [activeDate]);

  const monthStart = `${month}-01`;
  const dim = dayjs(monthStart);
  const prev = dim.subtract(1, 'month');
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);

  const hoursFor = (start: string, n: number) =>
    Array.from({ length: n }, (_, i) => {
      const date = addDays(start, i);
      const s = date > todayStr() ? null : byDate.get(date)?.sleepS ?? null;
      return s ? Math.round((s / 3600) * 100) / 100 : null;
    });

  const nDays = dim.daysInMonth();
  const current = useMemo(() => hoursFor(monthStart, nDays), [byDate, monthStart, nDays]); // eslint-disable-line react-hooks/exhaustive-deps
  const previous = useMemo(
    () => hoursFor(prev.format('YYYY-MM-01'), prev.daysInMonth()),
    [byDate, month], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const recorded = current.filter((v): v is number => v != null);
  const avg = recorded.length ? recorded.reduce((a, b) => a + b, 0) / recorded.length : null;
  const over8 = recorded.filter((v) => v >= 8).length;

  const option = useMemo<EChartsOption>(() => {
    const labels = Array.from({ length: Math.max(nDays, previous.length) }, (_, i) => String(i + 1));
    return base({
      grid: { left: 40, right: 12, top: 20, bottom: 26 },
      legend: { data: [dim.format('MMM YYYY'), prev.format('MMM YYYY')], textStyle: { color: C.inkDim, fontSize: 10 }, top: 0, right: 8 },
      xAxis: categoryAxis(labels, { boundaryGap: false, axisLabel: { color: C.inkDim, fontSize: 10, interval: 1 } }),
      yAxis: valueAxis({
        name: 'hours',
        min: 0,
        max: (v: { max: number }) => Math.max(10, Math.ceil(v.max + 0.5)),
        scale: false,
        interval: 2,
        axisLabel: { formatter: (v: number) => `${v}h` },
      }),
      tooltip: {
        trigger: 'axis',
        formatter: (params: unknown) => {
          const items = params as { seriesName: string; value: number | null; dataIndex: number; marker: string }[];
          const idx = items[0]?.dataIndex ?? 0;
          const lines = items
            .filter((it) => it.value != null)
            .map((it) => `${it.marker} ${it.seriesName}: ${hms((it.value as number) * 3600)}`);
          const date = addDays(monthStart, idx);
          const score = byDate.get(date)?.sleepScore;
          return [`Day ${idx + 1}${score != null ? ` · score ${score}` : ''}`, ...(lines.length ? lines : ['No sleep recorded'])].join('<br/>');
        },
      },
      series: [
        {
          name: prev.format('MMM YYYY'),
          type: 'line',
          data: previous,
          connectNulls: true,
          showSymbol: false,
          lineStyle: { color: C.inkFaint, width: 1, type: 'dashed', opacity: 0.6 },
          itemStyle: { color: C.inkFaint },
          z: 1,
        },
        {
          name: dim.format('MMM YYYY'),
          type: 'line',
          data: current,
          connectNulls: true,
          smooth: 0.2,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { color: C.cyan, width: 1.6 },
          itemStyle: {
            color: (p: { value?: unknown }) => SLEEP_HOUR_COLORS[sleepHourLevel(typeof p.value === 'number' ? p.value * 3600 : 0)],
            borderColor: C.panel,
            borderWidth: 1,
          },
          areaStyle: { color: 'rgba(94,242,255,0.06)' },
          markLine: {
            silent: true,
            symbol: 'none',
            label: { show: true, position: 'insideEndTop', color: C.inkFaint, fontSize: 9, formatter: '{b}' },
            lineStyle: { type: 'dashed', width: 1 },
            data: [
              { yAxis: 8, name: '8h', lineStyle: { color: SLEEP_HOUR_COLORS[4], opacity: 0.6 } },
              { yAxis: 7, name: '7h', lineStyle: { color: SLEEP_HOUR_COLORS[3], opacity: 0.5 } },
            ],
          },
          z: 3,
        },
      ],
    });
  }, [current, previous, nDays, month]); // eslint-disable-line react-hooks/exhaustive-deps

  const shift = (n: number) => setMonth(dim.add(n, 'month').format('YYYY-MM'));

  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-1">
          <button className="btn btn-ghost px-1.5" onClick={() => shift(-1)} aria-label="Previous month">
            <ChevronLeft size={14} />
          </button>
          <span className="text-xs font-medium w-28 text-center">{dim.format('MMMM YYYY')}</span>
          <button className="btn btn-ghost px-1.5" onClick={() => shift(1)} disabled={month >= todayStr().slice(0, 7)} aria-label="Next month">
            <ChevronRight size={14} />
          </button>
        </div>
        <div className="text-[11px] text-ink-dim num flex gap-4">
          <span>
            Avg <span className="text-ink font-medium">{avg == null ? '—' : durationShort(avg * 3600)}</span>
          </span>
          <span>
            ≥ 8h <span className="font-medium" style={{ color: SLEEP_HOUR_COLORS[4] }}>{over8}</span>
            <span className="text-ink-faint"> / {recorded.length}</span>
          </span>
        </div>
      </div>
      <EChart
        option={option}
        height={height}
        onEvents={{
          click: (p) => {
            const { dataIndex, seriesName } = p as { dataIndex: number; seriesName: string };
            if (seriesName !== dim.format('MMM YYYY')) return;
            const date = addDays(monthStart, dataIndex);
            if (date <= todayStr() && byDate.has(date)) setActiveDate(date);
          },
        }}
      />
    </div>
  );
}
