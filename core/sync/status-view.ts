import type { SyncStatus } from './runner';

export interface StatusView {
  tone: 'ok' | 'info' | 'warn' | 'error';
  headline: string;
  detail?: string;
}

export function timeAgo(thenMs: number, nowMs: number): string {
  const sec = Math.max(0, Math.round((nowMs - thenMs) / 1000));
  if (sec < 45) return 'just now';
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min ago`;
  const hours = Math.round(min / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

const RELOAD = 'Reload any LeetCode tab that was open before you installed or updated LeetResume.';

/** What the popup says about the sync, in words a person can act on. */
export function describeStatus(status: SyncStatus, nowMs: number): StatusView {
  const waiting = status.pending > 0 ? `${plural(status.pending, 'solve')} waiting` : undefined;
  const last = status.lastSyncAt ? `Last synced ${timeAgo(status.lastSyncAt, nowMs)}.` : undefined;

  switch (status.state) {
    case 'not-configured':
      return {
        tone: 'warn',
        headline: 'Connect GitHub to start syncing',
        detail: status.pending > 0 ? `${plural(status.pending, 'solve')} saved on this device and will sync once connected.` : `Solves are saved on this device until then. ${RELOAD}`,
      };
    case 'syncing':
      return { tone: 'info', headline: 'Syncing…', detail: waiting };
    case 'error': {
      const e = status.error;
      const retry = e?.transient && e.retryAt ? (e.retryAt > nowMs ? `Retrying in ${Math.max(1, Math.round((e.retryAt - nowMs) / 1000))} s.` : 'Retrying shortly.') : e?.transient ? 'Retrying automatically.' : 'Fix the problem, then press Sync now.';
      const rejected = status.rejected.slice(0, 3).map((r) => `${r.slug}: ${r.reason}.`);
      return {
        tone: e?.transient ? 'warn' : 'error',
        headline: e?.transient ? 'Sync paused' : 'Sync needs attention',
        detail: [e?.message, ...rejected, waiting && `${waiting[0]!.toUpperCase()}${waiting.slice(1)}; none are lost.`, retry].filter(Boolean).join(' '),
      };
    }
    case 'ok':
      return { tone: 'ok', headline: 'Up to date', detail: [last, ...status.warnings].filter(Boolean).join(' ') || undefined };
    default:
      return { tone: 'info', headline: 'Ready', detail: `Solve a LeetCode problem and it will appear here. ${RELOAD}` };
  }
}

export function commitUrl(owner: string, repo: string, sha: string): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commit/${encodeURIComponent(sha)}`;
}
