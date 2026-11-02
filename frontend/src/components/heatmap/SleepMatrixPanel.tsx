import Panel from '@/components/layout/Panel';
import { useCalendar } from '@/hooks/queries';
import { useDashboard } from '@/store/dashboard';
import SleepMatrix from './SleepMatrix';

/** Two stacked 52-week sleep grids: hours slept, then Garmin sleep score. */
export default function SleepMatrixPanel() {
  const { data, isLoading } = useCalendar();
  const activeDate = useDashboard((s) => s.activeDate);
  const days = data?.days ?? [];
  const end = data?.end ?? activeDate;

  return (
    <div className="grid grid-cols-1 gap-3">
      <Panel
        title="Sleep Matrix"
        subtitle="Hours slept per night · last 52 weeks"
        loading={isLoading}
        empty={!isLoading && !days.some((d) => d.sleepS)}
      >
        <SleepMatrix days={days} end={end} metric="hours" loading={isLoading} />
      </Panel>
      <Panel
        title="Sleep Score Matrix"
        subtitle="Garmin sleep score per night · last 52 weeks"
        loading={isLoading}
        empty={!isLoading && !days.some((d) => d.sleepScore != null)}
      >
        <SleepMatrix days={days} end={end} metric="score" loading={isLoading} />
      </Panel>
    </div>
  );
}
