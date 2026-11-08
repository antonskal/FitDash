import Panel from '@/components/layout/Panel';
import { useCalendar } from '@/hooks/queries';
import { useDashboard } from '@/store/dashboard';
import SleepMatrix from './SleepMatrix';
import SleepTrendChart from './SleepTrendChart';

/** 52-week sleep grid plus a month-by-month line chart of hours slept, under the activity matrix. */
export default function SleepMatrixPanel() {
  const { data, isLoading } = useCalendar();
  const activeDate = useDashboard((s) => s.activeDate);
  const days = data?.days ?? [];
  const end = data?.end ?? activeDate;
  const noSleep = !isLoading && !days.some((d) => d.sleepS);

  return (
    <div className="grid grid-cols-1 2xl:grid-cols-2 gap-3">
      <Panel title="Sleep Matrix" subtitle="Hours slept per night · last 52 weeks" loading={isLoading} empty={noSleep}>
        <SleepMatrix days={days} end={end} loading={isLoading} />
      </Panel>
      <Panel title="Hours Slept" subtitle="Day by day · dashed line is the previous month" loading={isLoading} empty={noSleep}>
        <SleepTrendChart days={days} />
      </Panel>
    </div>
  );
}
