import { useState } from 'react';
import Panel from '@/components/layout/Panel';
import { useCalendar } from '@/hooks/queries';
import { useDashboard } from '@/store/dashboard';
import SleepMatrix from './SleepMatrix';
import SleepScheduleChart, { SCHEDULE_VIEWS, type ScheduleView } from './SleepScheduleChart';
import SleepTrendChart from './SleepTrendChart';

/** Sleep block under the activity matrix: 52-week grid, monthly hours line, and bed/wake schedule. */
export default function SleepMatrixPanel() {
  const { data, isLoading } = useCalendar();
  const activeDate = useDashboard((s) => s.activeDate);
  const [scheduleView, setScheduleView] = useState<ScheduleView>('bars');
  const days = data?.days ?? [];
  const end = data?.end ?? activeDate;
  const noSleep = !isLoading && !days.some((d) => d.sleepS);
  const noSchedule = !isLoading && !days.some((d) => d.sleepStartTs && d.sleepEndTs);

  return (
    <div className="grid grid-cols-1 gap-3">
      <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3">
        <Panel title="Sleep Matrix" subtitle="Hours slept per night · last 52 weeks" loading={isLoading} empty={noSleep}>
          <SleepMatrix days={days} end={end} loading={isLoading} />
        </Panel>
        <Panel title="Hours Slept" subtitle="Day by day · dashed line is the previous month" loading={isLoading} empty={noSleep}>
          <SleepTrendChart days={days} />
        </Panel>
      </div>
      <Panel
        title="Sleep Schedule"
        subtitle="Bedtime & wake-up on an evening → next-day clock · month view"
        loading={isLoading}
        empty={noSchedule}
        actions={
          <div className="flex gap-0.5 border border-edge-strong rounded-sm p-0.5">
            {SCHEDULE_VIEWS.map((v) => (
              <button
                key={v.id}
                className={`h-6 px-2 text-[11px] rounded-[2px] ${scheduleView === v.id ? 'bg-blue/20 text-blue' : 'text-ink-dim'}`}
                onClick={() => setScheduleView(v.id)}
              >
                {v.label}
              </button>
            ))}
          </div>
        }
      >
        <SleepScheduleChart days={days} view={scheduleView} />
      </Panel>
    </div>
  );
}
