import type { CapturedSolve } from '../leetcode/types';
import { syncSolves, RemoteIndexError, type SyncResult } from './engine';
import { GitHubClient, GitHubError, type FetchLike } from './github';
import { InvalidIndexError } from './index-update';
import { describeError, type Settings } from './settings';

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'error' | 'not-configured';
  /** Solves still waiting in the queue. */
  pending: number;
  lastSyncAt?: number;
  lastCommit?: string;
  /** Consecutive failed runs; drives the retry back-off. */
  failures: number;
  error?: { message: string; transient: boolean; retryAt?: number };
  warnings: string[];
  /** Queued solves the index rejected; they stay queued and are shown, never silently dropped. */
  rejected: Array<{ submissionId: string; slug: string; reason: string }>;
}

/** chrome.storage.local key the background worker writes the status to and the popup reads. */
export const STATUS_KEY = 'syncStatus';

export const initialStatus =(): SyncStatus => ({ state: 'idle', pending: 0, failures: 0, warnings: [], rejected: [] });

export interface RunnerDeps {
  queue: {
    list(): Promise<CapturedSolve[]>;
    /** Solves not held back for the notes panel. */
    listReady(nowMs: number): Promise<CapturedSolve[]>;
    removeMany(ids: string[]): Promise<void>;
  };
  loadSettings(): Promise<Settings | null>;
  loadStatus(): Promise<SyncStatus>;
  saveStatus(status: SyncStatus): Promise<void>;
  /** Milliseconds since the epoch. */
  now(): number;
  fetch?: FetchLike;
}

const MIN_BACKOFF_SEC = 30;
const MAX_BACKOFF_SEC = 3600;

export function backoffSec(failures: number): number {
  return Math.min(MAX_BACKOFF_SEC, MIN_BACKOFF_SEC * 2 ** Math.max(0, failures - 1));
}

/**
 * Drains the queue to GitHub. Single-flight: calling run() while a run is in progress
 * does not start a second one; it makes the current one go around again, so a solve
 * queued mid-sync is never stranded.
 */
export class SyncRunner {
  private inflight: Promise<SyncStatus> | null = null;
  private again = false;

  constructor(private readonly deps: RunnerDeps) {}

  run(): Promise<SyncStatus> {
    if (this.inflight) {
      this.again = true;
      return this.inflight;
    }
    const p = this.loop().finally(() => {
      if (this.inflight === p) this.inflight = null;
    });
    this.inflight = p;
    return p;
  }

  private async loop(): Promise<SyncStatus> {
    let status: SyncStatus;
    do {
      this.again = false;
      status = await this.once();
    } while (this.again && status.state !== 'error' && status.state !== 'not-configured');
    return status;
  }

  private async once(): Promise<SyncStatus> {
    const { deps } = this;
    const prev = await deps.loadStatus();
    const settings = await deps.loadSettings();
    const queued = await deps.queue.listReady(deps.now());

    if (!settings) return this.save({ ...prev, state: 'not-configured', pending: queued.length, error: undefined });
    if (queued.length === 0) return this.save({ ...prev, state: prev.lastSyncAt ? 'ok' : 'idle', pending: 0, error: undefined, rejected: [] });

    await this.save({ ...prev, state: 'syncing', pending: queued.length, error: undefined });
    const client = new GitHubClient(settings.token, settings.owner, settings.repo, deps.fetch);
    const config = { branch: settings.branch, timezone: settings.timezone };

    try {
      const outcome = await this.syncBatch(client, config, queued);
      await deps.queue.removeMany(outcome.synced);
      const remaining = queued.length - outcome.synced.length;
      return this.save({
        state: remaining > 0 ? 'error' : 'ok',
        pending: remaining,
        lastSyncAt: outcome.committed ? deps.now() : prev.lastSyncAt,
        lastCommit: outcome.commit ?? prev.lastCommit,
        failures: remaining > 0 ? prev.failures + 1 : 0,
        error: remaining > 0 ? { message: 'Some solves were rejected and stay queued; see below.', transient: false } : undefined,
        warnings: outcome.warnings,
        rejected: outcome.rejected,
      });
    } catch (error) {
      const failures = prev.failures + 1;
      const transient = error instanceof GitHubError && error.transient;
      const waitSec = transient ? (error.retryAfterSec ?? backoffSec(failures)) : undefined;
      return this.save({
        ...prev,
        state: 'error',
        pending: queued.length,
        failures,
        warnings: [],
        error: {
          message: error instanceof RemoteIndexError ? error.message : describeError(error),
          transient,
          ...(waitSec !== undefined ? { retryAt: deps.now() + waitSec * 1000 } : {}),
        },
      });
    }
  }

  /**
   * Syncs the whole batch in one commit. If the index rejects the batch (one bad solve),
   * falls back to one commit per solve so a single bad entry cannot block the rest.
   */
  private async syncBatch(client: GitHubClient, config: { branch: string; timezone: string }, queued: CapturedSolve[]) {
    const rejected: SyncStatus['rejected'] = [];
    const warnings: string[] = [];
    const synced: string[] = [];
    let commit: string | undefined;
    let committed = false;

    const take = (r: SyncResult) => {
      synced.push(...r.synced);
      warnings.push(...r.warnings);
      if (r.status === 'committed') {
        commit = r.commit;
        committed = true;
      }
    };

    try {
      take(await syncSolves(client, config, queued, this.deps.now));
    } catch (error) {
      if (!(error instanceof InvalidIndexError) || queued.length === 1) {
        if (error instanceof InvalidIndexError) rejected.push({ submissionId: queued[0]!.submissionId, slug: queued[0]!.slug, reason: error.message });
        else throw error;
      } else {
        for (const solve of queued) {
          try {
            take(await syncSolves(client, config, [solve], this.deps.now));
          } catch (inner) {
            if (!(inner instanceof InvalidIndexError)) throw inner;
            rejected.push({ submissionId: solve.submissionId, slug: solve.slug, reason: inner.message });
          }
        }
      }
    }
    return { synced, warnings: [...new Set(warnings)], rejected, commit, committed };
  }

  private async save(status: SyncStatus): Promise<SyncStatus> {
    await this.deps.saveStatus(status);
    return status;
  }
}
