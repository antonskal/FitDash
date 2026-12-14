import { dayjs } from '@/lib/format';

/**
 * Dashboard time ranges are stored as a description ("last month", "since 2026-01-01")
 * and resolved to concrete dates on demand, so they stay correct as days pass and
 * every kind of range can be persisted.
 */

export type PresetId =
  | 'today'
  | '7d'
  | '30d'
  | '90d'
  | '365d'
  | 'thisWeek'
  | 'lastWeek'
  | 'thisMonth'
  | 'lastMonth'
  | 'ytd'
  | 'lastYear'
  | 'all';

export type RangeSpec =
  | { kind: 'preset'; id: PresetId }
  | { kind: 'since'; start: string }
  | { kind: 'custom'; start: string; end: string };

export interface DateRange {
  start: string; // YYYY-MM-DD inclusive
  end: string; // YYYY-MM-DD inclusive
}

export const PRESET_LABEL: Record<PresetId, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
  '90d': 'Last 90 days',
  '365d': 'Last 365 days',
  thisWeek: 'This week',
  lastWeek: 'Last week',
  thisMonth: 'This month',
  lastMonth: 'Last month',
  ytd: 'Year to date',
  lastYear: 'Last year',
  all: 'All time',
};

export const PRESET_GROUPS: { label: string; ids: PresetId[] }[] = [
  { label: 'Rolling', ids: ['today', '7d', '30d', '90d', '365d'] },
  { label: 'Calendar', ids: ['thisWeek', 'lastWeek', 'thisMonth', 'lastMonth', 'ytd', 'lastYear'] },
];

export const DEFAULT_SPEC: RangeSpec = { kind: 'preset', id: '7d' };

const F = 'YYYY-MM-DD';
const ROLLING_DAYS: Partial<Record<PresetId, number>> = { today: 1, '7d': 7, '30d': 30, '90d': 90, '365d': 365 };

/** Monday of the Mon–Sun week containing `d`. */
function monday(d: dayjs.Dayjs): dayjs.Dayjs {
  const dow = d.day();
  return d.subtract(dow === 0 ? 6 : dow - 1, 'day');
}

/**
 * Concrete dates for a spec. `dataStart` (first day with data) anchors "All time";
 * without it "All time" falls back to the last 365 days.
 */
export function resolveRange(spec: RangeSpec, today: string, dataStart?: string | null): DateRange {
  const t = dayjs(today);
  if (spec.kind === 'custom') return spec.start <= spec.end ? { start: spec.start, end: spec.end } : { start: spec.end, end: spec.start };
  if (spec.kind === 'since') return { start: spec.start > today ? today : spec.start, end: today };

  const rolling = ROLLING_DAYS[spec.id];
  if (rolling) return { start: t.subtract(rolling - 1, 'day').format(F), end: today };

  switch (spec.id) {
    case 'thisWeek':
      return { start: monday(t).format(F), end: today };
    case 'lastWeek': {
      const mon = monday(t).subtract(1, 'week');
      return { start: mon.format(F), end: mon.add(6, 'day').format(F) };
    }
    case 'thisMonth':
      return { start: t.startOf('month').format(F), end: today };
    case 'lastMonth': {
      const m = t.subtract(1, 'month');
      return { start: m.startOf('month').format(F), end: m.endOf('month').format(F) };
    }
    case 'ytd':
      return { start: t.startOf('year').format(F), end: today };
    case 'lastYear': {
      const y = t.subtract(1, 'year');
      return { start: y.startOf('year').format(F), end: y.endOf('year').format(F) };
    }
    case 'all':
    default:
      return { start: dataStart && dataStart <= today ? dataStart : t.subtract(364, 'day').format(F), end: today };
  }
}

export function rangeDays(r: DateRange): number {
  return dayjs(r.end).diff(dayjs(r.start), 'day') + 1;
}

/**
 * The period to compare against. Calendar presets compare with the matching
 * calendar period (last month vs the month before, YTD vs the same span last
 * year); everything else with an equal-length window just before the range.
 */
export function previousRange(spec: RangeSpec, r: DateRange): DateRange {
  const s = dayjs(r.start);
  const e = dayjs(r.end);
  if (spec.kind === 'preset') {
    switch (spec.id) {
      case 'thisMonth':
        return { start: s.subtract(1, 'month').format(F), end: e.subtract(1, 'month').format(F) };
      case 'lastMonth': {
        const m = s.subtract(1, 'month');
        return { start: m.startOf('month').format(F), end: m.endOf('month').format(F) };
      }
      case 'ytd':
      case 'lastYear':
        return { start: s.subtract(1, 'year').format(F), end: e.subtract(1, 'year').format(F) };
      default:
        break;
    }
  }
  const n = rangeDays(r);
  return { start: s.subtract(n, 'day').format(F), end: s.subtract(1, 'day').format(F) };
}

export function rangeLabel(spec: RangeSpec): string {
  if (spec.kind === 'preset') return PRESET_LABEL[spec.id];
  if (spec.kind === 'since') return `Since ${dayjs(spec.start).format('MMM D, YYYY')}`;
  return 'Custom';
}

/** Short "Dec 1 → Dec 14, 2026" text for a concrete range. */
export function fmtRange(r: DateRange): string {
  const s = dayjs(r.start);
  const e = dayjs(r.end);
  if (r.start === r.end) return e.format('MMM D, YYYY');
  const sFmt = s.year() === e.year() ? 'MMM D' : 'MMM D, YYYY';
  return `${s.format(sFmt)} → ${e.format('MMM D, YYYY')}`;
}

/** Map the old persisted preset strings ('24h', '1y', …) onto the new spec. */
export function migrateLegacyPreset(p: unknown): RangeSpec | null {
  const map: Record<string, PresetId> = { '24h': 'today', '7d': '7d', '30d': '30d', '90d': '90d', '1y': '365d' };
  return typeof p === 'string' && map[p] ? { kind: 'preset', id: map[p] } : null;
}

export function isValidSpec(s: unknown): s is RangeSpec {
  if (!s || typeof s !== 'object') return false;
  const v = s as Record<string, unknown>;
  const isDate = (x: unknown) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  if (v.kind === 'preset') return typeof v.id === 'string' && v.id in PRESET_LABEL;
  if (v.kind === 'since') return isDate(v.start);
  if (v.kind === 'custom') return isDate(v.start) && isDate(v.end);
  return false;
}
