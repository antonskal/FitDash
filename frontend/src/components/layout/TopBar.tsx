import { Activity, Globe, LogOut, RefreshCw, Settings2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api/client';
import { useAuthStatus, useSyncStatus } from '@/hooks/queries';
import { useDashboard } from '@/store/dashboard';
import { useSyncStream } from '@/store/sync';
import { relative } from '@/lib/format';
import SyncStatusBadge from '@/components/sync/SyncStatusBadge';
import RangePicker from './RangePicker';

const TIMEZONES = [
  'local',
  'UTC',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Berlin',
  'Europe/Helsinki',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Australia/Sydney',
];

interface TopBarProps {
  onOpenSync: () => void;
}

export default function TopBar({ onOpenSync }: TopBarProps) {
  const timezone = useDashboard((s) => s.timezone);
  const setTimezone = useDashboard((s) => s.setTimezone);
  const { data: auth } = useAuthStatus();
  const { data: sync } = useSyncStatus();
  const live = useSyncStream((s) => s.live);
  const qc = useQueryClient();

  const running = live?.status === 'running' || sync?.isRunning;
  const authed = auth?.state === 'authenticated';

  const syncNow = async () => {
    if (!authed) return onOpenSync();
    if (sync?.isFirstSync) return onOpenSync();
    try {
      await api.startSync({});
    } catch (e) {
      console.warn(e);
    } finally {
      qc.invalidateQueries({ queryKey: ['sync'] });
    }
  };

  const logout = async () => {
    await api.logout();
    qc.invalidateQueries();
  };

  return (
    <header className="sticky top-0 z-30 h-11 border-b border-edge bg-carbon/95 backdrop-blur flex items-center gap-3 px-3">
      <div className="flex items-center gap-2 mr-2">
        <Activity size={16} className="text-emerald" />
        <span className="font-semibold text-sm tracking-tight">FitDash</span>
        <span className="hidden sm:inline text-[10px] text-ink-faint uppercase tracking-wider">Garmin telemetry</span>
      </div>

      <RangePicker />

      <div className="flex-1" />

      {/* Timezone */}
      <label className="flex items-center gap-1 text-ink-dim">
        <Globe size={12} />
        <select className="select" value={timezone} onChange={(e) => setTimezone(e.target.value)} title="Timezone for intraday charts">
          {TIMEZONES.map((tz) => (
            <option key={tz} value={tz}>
              {tz === 'local' ? `Browser (${Intl.DateTimeFormat().resolvedOptions().timeZone})` : tz}
            </option>
          ))}
        </select>
      </label>

      {/* Sync status + button */}
      <SyncStatusBadge live={live} lastSyncedAt={sync?.lastSyncedAt ?? null} onClick={onOpenSync} />
      <button className="btn btn-primary" onClick={syncNow} disabled={!!running} title={authed ? `Last synced ${relative(sync?.lastSyncedAt)}` : 'Sign in to Garmin'}>
        <RefreshCw size={12} className={running ? 'animate-spin' : ''} />
        {running ? 'Syncing…' : sync?.isFirstSync ? 'Initial Sync' : 'Sync Now'}
      </button>
      <button className="btn btn-ghost px-1.5" onClick={onOpenSync} title="Sync settings">
        <Settings2 size={13} />
      </button>
      {authed && (
        <button className="btn btn-ghost px-1.5" onClick={logout} title={`Sign out ${auth?.displayName ?? ''}`}>
          <LogOut size={13} />
        </button>
      )}
    </header>
  );
}
