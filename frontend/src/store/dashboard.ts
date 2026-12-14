import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { addDays, todayStr } from '@/lib/format';
import {
  DEFAULT_SPEC,
  isValidSpec,
  migrateLegacyPreset,
  rangeDays,
  resolveRange,
  type DateRange,
  type RangeSpec,
} from '@/lib/range';

export type { DateRange, RangeSpec } from '@/lib/range';

interface DashboardState {
  spec: RangeSpec;
  range: DateRange; // `spec` resolved against today + dataStart
  dataStart: string | null; // first day with data; anchors "All time"
  activeDate: string; // inspection date (clicking heatmap cell etc.)
  timezone: string; // IANA zone or 'local'
  selectedActivityId: number | null;
  collapsedRows: Record<string, boolean>;

  setSpec: (spec: RangeSpec) => void;
  setDataStart: (d: string | null) => void;
  setActiveDate: (d: string) => void;
  setTimezone: (tz: string) => void;
  selectActivity: (id: number | null) => void;
  toggleRow: (id: string) => void;
}

export const useDashboard = create<DashboardState>()(
  persist(
    (set) => ({
      spec: DEFAULT_SPEC,
      range: resolveRange(DEFAULT_SPEC, todayStr()),
      dataStart: null,
      activeDate: todayStr(),
      timezone: 'local',
      selectedActivityId: null,
      collapsedRows: {},

      setSpec: (spec) =>
        set((s) => {
          const range = resolveRange(spec, todayStr(), s.dataStart);
          return { spec, range, activeDate: range.end };
        }),
      setDataStart: (dataStart) =>
        set((s) => {
          if (dataStart === s.dataStart) return {};
          const range = resolveRange(s.spec, todayStr(), dataStart);
          const activeDate = s.activeDate < range.start || s.activeDate > range.end ? range.end : s.activeDate;
          return { dataStart, range, activeDate };
        }),
      setActiveDate: (activeDate) =>
        set((s) => {
          // Keep the inspection date inside the visible window.
          if (activeDate < s.range.start || activeDate > s.range.end) {
            const days = rangeDays(s.range);
            const range = { start: addDays(activeDate, -(days - 1)), end: activeDate };
            return { activeDate, spec: { kind: 'custom', ...range }, range };
          }
          return { activeDate };
        }),
      setTimezone: (timezone) => set({ timezone }),
      selectActivity: (selectedActivityId) => set({ selectedActivityId }),
      toggleRow: (id) => set((s) => ({ collapsedRows: { ...s.collapsedRows, [id]: !s.collapsedRows[id] } })),
    }),
    {
      name: 'fitdash-dashboard',
      partialize: (s) => ({ timezone: s.timezone, collapsedRows: s.collapsedRows, spec: s.spec }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<DashboardState> & { preset?: unknown };
        const spec = isValidSpec(p.spec) ? p.spec : (migrateLegacyPreset(p.preset) ?? DEFAULT_SPEC);
        const range = resolveRange(spec, todayStr());
        return {
          ...current,
          timezone: p.timezone ?? current.timezone,
          collapsedRows: p.collapsedRows ?? current.collapsedRows,
          spec,
          range,
          activeDate: range.end,
        };
      },
    },
  ),
);
