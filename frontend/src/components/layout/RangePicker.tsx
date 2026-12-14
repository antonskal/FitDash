import { useEffect, useRef, useState } from 'react';
import { Calendar, ChevronDown } from 'lucide-react';
import { useDashboard } from '@/store/dashboard';
import { todayStr } from '@/lib/format';
import { PRESET_GROUPS, PRESET_LABEL, fmtRange, rangeLabel, type RangeSpec } from '@/lib/range';

const sameSpec = (a: RangeSpec, b: RangeSpec) => JSON.stringify(a) === JSON.stringify(b);

/** Global time-range picker: rolling windows, calendar periods, "since", all time and custom. */
export default function RangePicker() {
  const spec = useDashboard((s) => s.spec);
  const range = useDashboard((s) => s.range);
  const dataStart = useDashboard((s) => s.dataStart);
  const setSpec = useDashboard((s) => s.setSpec);
  const [open, setOpen] = useState(false);
  const [since, setSince] = useState(spec.kind === 'since' ? spec.start : range.start);
  const [draft, setDraft] = useState(range);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setDraft(range);
    setSince(spec.kind === 'since' ? spec.start : range.start);
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const today = todayStr();
  const thisYear = Number(today.slice(0, 4));
  const firstYear = Math.min(thisYear, Number((dataStart ?? today).slice(0, 4)));
  const years = Array.from({ length: thisYear - firstYear + 1 }, (_, i) => firstYear + i).slice(-4);

  const pick = (s: RangeSpec) => {
    setSpec(s);
    setOpen(false);
  };
  const item = (s: RangeSpec, label: string) => (
    <button
      key={label}
      onClick={() => pick(s)}
      className={`block w-full text-left h-6 px-2 text-[11px] rounded-[2px] whitespace-nowrap ${
        sameSpec(spec, s) ? 'bg-blue/20 text-blue' : 'text-ink-dim hover:text-ink hover:bg-panel-hover'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="relative" ref={root}>
      <button
        className={`btn h-7 whitespace-nowrap ${open ? 'border-ink-faint' : ''}`}
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Time range for the whole dashboard"
      >
        <Calendar size={12} className="text-blue" />
        <span className="font-medium">{rangeLabel(spec)}</span>
        <span className="hidden lg:inline text-[11px] text-ink-faint num">{fmtRange(range)}</span>
        <ChevronDown size={12} className="text-ink-faint" />
      </button>

      {open && (
        <div role="dialog" className="absolute left-0 top-8 z-40 panel p-2 flex gap-3 text-xs shadow-xl">
          {PRESET_GROUPS.map((g) => (
            <div key={g.label} className="w-32">
              <div className="panel-title px-2 mb-1">{g.label}</div>
              {g.ids.map((id) => item({ kind: 'preset', id }, PRESET_LABEL[id]))}
            </div>
          ))}

          <div className="w-52 border-l border-edge pl-3">
            <div className="panel-title px-2 mb-1">Since</div>
            {item({ kind: 'preset', id: 'all' }, PRESET_LABEL.all)}
            {years.map((y) => item({ kind: 'since', start: `${y}-01-01` }, `Since Jan 1, ${y}`))}
            <div className="flex items-center gap-1 px-2 mt-1">
              <input
                type="date"
                className="input h-7 text-xs flex-1"
                value={since}
                max={today}
                onChange={(e) => setSince(e.target.value)}
                aria-label="Since date"
              />
              <button className="btn h-7 px-2" disabled={!since} onClick={() => since && pick({ kind: 'since', start: since })}>
                Go
              </button>
            </div>

            <div className="panel-title px-2 mt-3 mb-1">Custom</div>
            <div className="flex flex-col gap-1 px-2">
              <input
                type="date"
                className="input h-7 text-xs"
                value={draft.start}
                max={draft.end}
                onChange={(e) => setDraft({ ...draft, start: e.target.value })}
                aria-label="Custom start"
              />
              <input
                type="date"
                className="input h-7 text-xs"
                value={draft.end}
                min={draft.start}
                max={today}
                onChange={(e) => setDraft({ ...draft, end: e.target.value })}
                aria-label="Custom end"
              />
              <button
                className="btn btn-primary h-7 justify-center"
                disabled={!draft.start || !draft.end || draft.start > draft.end}
                onClick={() => pick({ kind: 'custom', start: draft.start, end: draft.end })}
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
