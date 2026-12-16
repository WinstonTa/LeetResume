import type { CapturedSolve } from './leetcode/types';

/** The slice of chrome.storage.local the queue needs; faked in tests. */
export interface KeyValueStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

const KEY = 'pendingSolves';

/**
 * Durable queue of captured solves waiting to be synced to GitHub. Captured
 * solves are written here first, so closing the tab or losing the service
 * worker never loses one. Operations are serialized: two solves arriving in the
 * same instant must not read the same snapshot and overwrite each other.
 */
export class PendingStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  /** Resolves true if added, false if this submission was already queued. */
  add(solve: CapturedSolve): Promise<boolean> {
    return this.serialize(async () => {
      const all = await this.read();
      if (all[solve.submissionId]) return false;
      all[solve.submissionId] = solve;
      await this.storage.set(KEY, all);
      return true;
    });
  }

  /** Queued solves, oldest submission first. */
  list(): Promise<CapturedSolve[]> {
    return this.serialize(async () => Object.values(await this.read()).sort((a, b) => a.submittedAt - b.submittedAt));
  }

  remove(submissionId: string): Promise<void> {
    return this.serialize(async () => {
      const all = await this.read();
      if (!(submissionId in all)) return;
      delete all[submissionId];
      await this.storage.set(KEY, all);
    });
  }

  /** Removes several solves in one write, so a crash cannot leave half of a synced batch queued. */
  removeMany(submissionIds: string[]): Promise<void> {
    return this.serialize(async () => {
      const all = await this.read();
      let changed = false;
      for (const id of submissionIds) {
        if (!(id in all)) continue;
        delete all[id];
        changed = true;
      }
      if (changed) await this.storage.set(KEY, all);
    });
  }

  private async read(): Promise<Record<string, CapturedSolve>> {
    const raw = await this.storage.get(KEY);
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...(raw as Record<string, CapturedSolve>) } : {};
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
