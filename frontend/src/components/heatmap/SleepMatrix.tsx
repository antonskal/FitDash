import { useMemo, useState } from 'react';
import type { CalendarDay } from '@/api/types';
import { SLEEP_HOUR_COLORS, SLEEP_HOUR_LEGEND } from '@/lib/colors';
import { dayjs, durationShort, hms, pct } from '@/lib/format';
import { buildWeeks, sleepHourLevel, sleepStats } from '@/lib/heatmap';
import { useDashboard } from '@/store/dashboard';

interface Props {
  days: CalendarDay[];
  end: string;
  loading?: boolean;
}

const DOW = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

const pct100 = (v: number | null) => pct(v == null ? null : v * 100);

/** 52-week grid of nights, one dot per night, colored by hours slept. */
export default function SleepMatrix({ days, end, loading }: Props) {
  const setActiveDate = useDashboard((s) => s.setActiveDate);
  const activeDate = useDashboard((s) => s.activeDate);
  const [tip, setTip] = useState<{ x: number; y: number; date: string } | null>(null);

  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const weeks = useMemo(() => buildWeeks(end, 52), [end]);
  const stats = useMemo(() => sleepStats(days, end), [days, end]);

  return (
    <div>
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 mb-2 text-[11px] text-ink-dim num">
        <span>
          <span className="text-ink font-medium">{stats.nights}</span> nights
        </span>
        <span>
          Avg <span className="text-ink font-medium">{durationShort(stats.avgS)}</span>
        </span>
        <span>
          ≥ 8h <span className="font-medium" style={{ color: SLEEP_HOUR_COLORS[4] }}>{pct100(stats.pct8h)}</span>
        </span>
        <span>
          &lt; 7h <span className="font-medium" style={{ color: SLEEP_HOUR_COLORS[1] }}>{pct100(stats.pctUnder7h)}</span>
        </span>
      </div>

      <div className="overflow-x-auto pb-1" onMouseLeave={() => setTip(null)}>
        <div className="inline-flex gap-2 min-w-max">
          <div className="flex flex-col justify-between text-[9px] text-ink-faint pt-3 h-[calc(7*11px+6*3px+12px)] w-6">
            {DOW.map((d, i) => (
              <span key={i} className="h-[11px] leading-[11px]">
                {d}
              </span>
            ))}
          </div>
          <div>
            <div className="flex gap-[3px] mb-0.5 h-3">
              {weeks.map((week, i) => {
                const first = week.find((d) => d.endsWith('-01'));
                return (
                  <div key={i} className="w-[11px] min-w-[11px] shrink-0 text-[9px] text-ink-faint leading-3 overflow-visible">
                    {first ? dayjs(first).format('MMM') : ''}
                  </div>
                );
              })}
            </div>
            <div className="flex gap-[3px]">
              {weeks.map((week, wi) => (
                <div key={wi} className="flex flex-col gap-[3px] w-[11px] min-w-[11px] shrink-0">
                  {week.map((date) => {
                    const day = byDate.get(date);
                    const future = date > end;
                    const level = future || !day ? 0 : sleepHourLevel(day.sleepS);
                    const selected = date === activeDate;
                    return (
                      <button
                        key={date}
                        type="button"
                        disabled={future || !day}
                        className={`cell cell-dot w-[11px] h-[11px] ${selected ? 'ring-1 ring-white/80' : ''}`}
                        style={{ background: future ? 'transparent' : SLEEP_HOUR_COLORS[level], opacity: day ? 1 : 0.35 }}
                        onClick={() => day && setActiveDate(date)}
                        onMouseEnter={(e) => day && setTip({ x: e.clientX, y: e.clientY, date })}
                        onMouseMove={(e) => day && setTip({ x: e.clientX, y: e.clientY, date })}
                        aria-label={`${date}: ${durationShort(day?.sleepS)}`}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-end gap-3 text-[10px] text-ink-faint">
        <span>Hours slept</span>
        {SLEEP_HOUR_LEGEND.map((l) => (
          <span key={l.label} className="inline-flex items-center gap-1">
            <span className="w-[9px] h-[9px] rounded-full" style={{ background: l.color }} />
            {l.label}
          </span>
        ))}
      </div>

      {tip && byDate.get(tip.date) && (
        <div
          className="pointer-events-none fixed z-40 panel px-2.5 py-1.5 text-[11px] max-w-xs"
          style={{ left: tip.x + 12, top: tip.y + 12 }}
        >
          {(() => {
            const d = byDate.get(tip.date)!;
            return (
              <>
                <div className="font-medium text-ink mb-0.5">{dayjs(d.date).format('ddd, MMM D YYYY')}</div>
                <div className="text-ink-dim num">{d.sleepS ? `Slept ${hms(d.sleepS)}` : 'No sleep recorded'}</div>
                {d.sleepScore != null && <div className="text-ink-dim num">Sleep score {d.sleepScore}</div>}
              </>
            );
          })()}
        </div>
      )}
      {!days.length && !loading && <p className="text-xs text-ink-faint mt-2">No sleep data yet — run a sync.</p>}
    </div>
  );
}
