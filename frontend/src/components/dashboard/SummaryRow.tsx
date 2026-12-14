import { createContext, useContext } from 'react';
import StatCard from '@/components/charts/StatCard';
import Panel from '@/components/layout/Panel';
import Row from '@/components/layout/Row';
import { useSummary } from '@/hooks/queries';
import { C, SPORT_COLOR, SPORT_LABEL } from '@/lib/colors';
import { durationShort, num, signed } from '@/lib/format';
import { fmtRange } from '@/lib/range';
import type { SummaryTrendPoint } from '@/api/types';

type Good = 'up' | 'down' | 'none';

const pad = (n: number) => String(n).padStart(2, '0');

/** Evening-anchored minutes (≥ 1440 = after midnight) → "HH:MM". */
function clock(min: number | null | undefined): string {
  if (min == null) return '—';
  const m = Math.round(min);
  return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
}

const pct100 = (v: number | null | undefined, digits = 0) => (v == null ? '—' : `${(v * 100).toFixed(digits)}%`);

interface DeltaProps {
  cur: number | null | undefined;
  prev: number | null | undefined;
  /** 'pct' = relative change; otherwise absolute, formatted by `fmt`. */
  mode?: 'pct' | 'abs';
  good?: Good;
  fmt?: (v: number) => string;
  prevLabel: string;
}

/** ▲/▼ change versus the comparison period, green when it moves the good way. */
/** False when the comparison period has too little data for a change to mean anything. */
const Comparable = createContext(true);

function Delta({ cur, prev, mode = 'pct', good = 'up', fmt = (v) => signed(v, 1), prevLabel }: DeltaProps) {
  const comparable = useContext(Comparable);
  if (!comparable || cur == null || prev == null) return null;
  if (mode === 'pct' && prev === 0) {
    return cur > 0 ? (
      <span className="text-[10px] font-medium" style={{ color: C.inkFaint }} title={prevLabel}>
        new
      </span>
    ) : null;
  }
  const diff = cur - prev;
  const usePct = mode === 'pct';
  const text = usePct ? `${Math.abs(Math.round((diff / Math.abs(prev)) * 100))}%` : fmt(Math.abs(diff)).replace(/^\+/, '');
  const flat = usePct ? Math.round((diff / Math.abs(prev)) * 100) === 0 : Math.abs(diff) < 1e-9;
  const better = good === 'none' || flat ? null : (diff > 0) === (good === 'up');
  const color = better == null ? C.inkFaint : better ? C.green : C.red;
  return (
    <span className="text-[10px] num font-medium whitespace-nowrap" style={{ color }} title={prevLabel}>
      {flat ? '±0' : `${diff > 0 ? '▲' : '▼'} ${text}`}
    </span>
  );
}

/** Average workout time on days with at least one workout; null when there were none. */
const perTrainingDay = (t: { durationS: number; activeDays: number } | undefined) =>
  t && t.activeDays > 0 ? t.durationS / t.activeDays : null;

const spark = (pts: SummaryTrendPoint[], f: (p: SummaryTrendPoint) => number | null) =>
  pts.map(f).filter((v): v is number => v != null);

export default function SummaryRow() {
  const { data, isLoading, isFetching } = useSummary();
  const c = data?.current;
  const p = data?.previous;
  const pts = data?.trend.points ?? [];
  const vs = p ? `vs ${fmtRange(p)}` : '';
  const prevLabel = (v: string) => `${vs}: ${v}`;

  const coverage = c ? c.coverage.worn / c.days : null;
  const prevCoverage = p ? p.coverage.worn / p.days : null;
  // Compare only when the previous period is at least half as well covered as this one.
  const comparable = coverage != null && prevCoverage != null && coverage > 0 && prevCoverage >= coverage * 0.5;
  const hint = c ? `${fmtRange(c)} · ${vs} · ${data?.trend.bucket === 'day' ? 'daily' : data?.trend.bucket + 'ly'} sparklines` : undefined;

  const t = c?.training;
  const s = c?.steps;
  const i = c?.intensity;
  const sl = c?.sleep;
  const r = c?.recovery;
  const b = c?.body;
  const maxSport = Math.max(1, ...(t?.bySport ?? []).map((x) => x.durationS));

  return (
    <Row
      id="summary"
      title="Period Summary"
      hint={hint}
      actions={
        c && (
          <span
            className="text-[10px] num"
            style={{ color: coverage != null && coverage < 0.7 ? C.orange : C.inkFaint }}
            title="Days the watch was worn (steps or a resting HR recorded). Averages and per-week figures leave out the other days."
          >
            {isFetching && !isLoading ? 'updating… · ' : ''}watch worn {c.coverage.worn}/{c.days} days
            {p && !comparable && (
              <span style={{ color: C.inkFaint }} title="The comparison period has too little data, so changes are hidden.">
                {' '}· no comparison (watch worn {p.coverage.worn}/{p.days} days in the previous period)
              </span>
            )}
          </span>
        )
      }
    >
      <Comparable.Provider value={comparable}>
        <div className={`grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2 transition-opacity ${isFetching ? 'opacity-70' : ''}`}>
          <StatCard
            label="Workouts"
            value={num(t?.workouts)}
            color={C.orange}
            badge={<Delta cur={t?.workouts} prev={p?.training.workouts} prevLabel={prevLabel(num(p?.training.workouts))} />}
            spark={spark(pts, (x) => x.workouts)}
            sub={`${num(t?.activeDays)} active days · ${pct100(t?.activeDaysPct)} of worn days`}
          />
          <StatCard
            label="Time per Training Day"
            value={durationShort(perTrainingDay(c?.training))}
            color={C.orange}
            badge={
              <Delta
                cur={perTrainingDay(c?.training)}
                prev={perTrainingDay(p?.training)}
                prevLabel={prevLabel(`${durationShort(perTrainingDay(p?.training))} per training day`)}
              />
            }
            spark={spark(pts, (x) => (x.activeDays ? x.trainingS / x.activeDays : null))}
            sub={`total ${durationShort(t?.durationS)} · ${num((t?.distanceM ?? 0) / 1000, 1)} km · ${num(t?.calories)} kcal`}
          />
          <StatCard
            label="Training Load"
            value={num(t?.load)}
            badge={<Delta cur={t?.load} prev={p?.training.load} good="none" prevLabel={prevLabel(num(p?.training.load))} />}
            sub={t?.loadPerWeek != null ? `${num(t.loadPerWeek)} per week` : 'no load data'}
          />
          <StatCard
            label="Steps / Day"
            value={num(s?.avg)}
            color={C.green}
            badge={<Delta cur={s?.avg} prev={p?.steps.avg} prevLabel={prevLabel(num(p?.steps.avg))} />}
            spark={spark(pts, (x) => x.steps)}
            sub={`median ${num(s?.median)} · total ${num(s?.total)}`}
          />
          <StatCard
            label="Step Goal Hit"
            value={pct100(s?.goalPct)}
            color={C.green}
            progress={s?.goalPct}
            badge={
              <Delta
                cur={s?.goalPct != null ? s.goalPct * 100 : null}
                prev={p?.steps.goalPct != null ? p.steps.goalPct * 100 : null}
                mode="abs"
                fmt={(v) => `${v.toFixed(0)} pts`}
                prevLabel={prevLabel(pct100(p?.steps.goalPct))}
              />
            }
            sub={`${num(s?.goalDays)} of ${num(s?.days)} days${s?.best ? ` · best ${num(s.best.steps)}` : ''}`}
          />
          <StatCard
            label="Intensity / Week"
            value={num(i?.perWeek)}
            unit="min"
            color={C.yellow}
            progress={i?.targetPct}
            progressColor={(i?.targetPct ?? 0) >= 1 ? C.green : C.yellow}
            badge={<Delta cur={i?.perWeek} prev={p?.intensity.perWeek} prevLabel={prevLabel(`${num(p?.intensity.perWeek)} min`)} />}
            sub={`target ${num(i?.weeklyTarget)} · vigorous counts ×2`}
          />

          <StatCard
            label="Avg Sleep"
            value={durationShort(sl?.avgS)}
            color={C.purple}
            badge={
              <Delta
                cur={sl?.avgS}
                prev={p?.sleep.avgS}
                mode="abs"
                fmt={(v) => durationShort(v)}
                prevLabel={prevLabel(durationShort(p?.sleep.avgS))}
              />
            }
            spark={spark(pts, (x) => x.sleepS)}
            sub={`score ${num(sl?.avgScore)} · ${num(sl?.nights)} nights`}
          />
          <StatCard
            label="Nights ≥ 8h"
            value={pct100(sl?.pct8h)}
            color={C.purple}
            badge={
              <Delta
                cur={sl?.pct8h != null ? sl.pct8h * 100 : null}
                prev={p?.sleep.pct8h != null ? p.sleep.pct8h * 100 : null}
                mode="abs"
                fmt={(v) => `${v.toFixed(0)} pts`}
                prevLabel={prevLabel(pct100(p?.sleep.pct8h))}
              />
            }
            sub={`< 7h on ${pct100(sl?.pctUnder7h)} of nights`}
          />
          <StatCard
            label="Avg Bedtime"
            value={clock(sl?.bedtimeMin)}
            color={C.purple}
            badge={
              <Delta
                cur={sl?.bedtimeMin}
                prev={p?.sleep.bedtimeMin}
                mode="abs"
                good="none"
                fmt={(v) => durationShort(v * 60)}
                prevLabel={prevLabel(`bed ${clock(p?.sleep.bedtimeMin)} · wake ${clock(p?.sleep.wakeMin)}`)}
              />
            }
            sub={`wake ${clock(sl?.wakeMin)} · spread ±${num(sl?.bedtimeSdMin)}m${
              p?.sleep.bedtimeSdMin != null ? ` (was ±${num(p.sleep.bedtimeSdMin)}m)` : ''
            }`}
          />
          <StatCard
            label="Resting HR"
            value={num(r?.restingHr, 1)}
            unit="bpm"
            color={C.red}
            badge={<Delta cur={r?.restingHr} prev={p?.recovery.restingHr} mode="abs" good="down" prevLabel={prevLabel(`${num(p?.recovery.restingHr, 1)} bpm`)} />}
            spark={spark(pts, (x) => x.rhr)}
            sub={`stress ${num(r?.stress)} · body battery +${num(r?.bbCharged)} / −${num(r?.bbDrained)}`}
          />
          <StatCard
            label="Overnight HRV"
            value={num(r?.hrv, 0)}
            unit="ms"
            color={C.cyan}
            badge={<Delta cur={r?.hrv} prev={p?.recovery.hrv} mode="abs" prevLabel={prevLabel(`${num(p?.recovery.hrv, 0)} ms`)} />}
            spark={spark(pts, (x) => x.hrv)}
            sub="average of nightly readings"
          />
          <StatCard
            label="Weight"
            value={b?.weightEnd != null ? num(b.weightEnd, 1) : '—'}
            unit={b?.weightEnd != null ? 'kg' : undefined}
            badge={
              <Delta
                cur={b?.weightEnd}
                prev={p?.body.weightEnd}
                mode="abs"
                good="none"
                fmt={(v) => `${v.toFixed(1)} kg`}
                prevLabel={prevLabel(p?.body.weightEnd != null ? `${num(p.body.weightEnd, 1)} kg` : '—')}
              />
            }
            sub={
              b?.weightEnd == null && b?.vo2maxEnd == null
                ? 'no readings in range'
                : `${b?.weightDelta != null ? `${signed(b.weightDelta, 1)} kg in range · ` : ''}VO2 max ${num(b?.vo2maxEnd, 1)}`
            }
          />
        </div>

        <Panel
          className="mt-2"
          title="By Sport"
          subtitle="Time, sessions and distance in the selected range"
          loading={isLoading}
          empty={!t?.bySport.length}
          emptyText="No workouts in this range"
        >
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-x-6 gap-y-1.5">
            {t?.bySport.map((x) => {
              const prev = p?.training.bySport.find((y) => y.category === x.category);
              return (
                <div key={x.category} className="flex items-center gap-2 text-[11px] num min-w-0">
                  <span className="w-24 truncate text-ink-dim">{SPORT_LABEL[x.category] ?? x.category}</span>
                  <div className="flex-1 h-2 rounded-sm bg-edge overflow-hidden">
                    <div className="h-full rounded-sm" style={{ width: `${(x.durationS / maxSport) * 100}%`, background: SPORT_COLOR[x.category] ?? C.inkDim }} />
                  </div>
                  <span className="w-16 text-right text-ink">{durationShort(x.durationS)}</span>
                  <span className="w-10 text-right text-ink-dim">{x.count}×</span>
                  <span className="w-16 text-right text-ink-faint">{x.distanceM > 0 ? `${num(x.distanceM / 1000, 1)} km` : ''}</span>
                  <span className="w-10 text-right">
                    <Delta cur={x.durationS} prev={prev?.durationS ?? 0} prevLabel={prevLabel(durationShort(prev?.durationS ?? 0))} />
                  </span>
                </div>
              );
            })}
          </div>
        </Panel>
      </Comparable.Provider>
    </Row>
  );
}
