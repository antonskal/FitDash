import Panel from '@/components/layout/Panel';
import { useCalendar } from '@/hooks/queries';
import { useDashboard } from '@/store/dashboard';
import SleepMatrix from './SleepMatrix';

/** 52-week grid of nights colored by hours slept, shown under the activity matrix. */
export default function SleepMatrixPanel() {
  const { data, isLoading } = useCalendar();
  const activeDate = useDashboard((s) => s.activeDate);
  const days = data?.days ?? [];
  const end = data?.end ?? activeDate;

  return (
    <Panel
      title="Sleep Matrix"
      subtitle="Hours slept per night · last 52 weeks"
      loading={isLoading}
      empty={!isLoading && !days.some((d) => d.sleepS)}
    >
      <SleepMatrix days={days} end={end} loading={isLoading} />
    </Panel>
  );
}
