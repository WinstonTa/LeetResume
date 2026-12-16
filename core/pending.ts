import type { CapturedSolve } from './leetcode/types';
import { mergeNotes, sanitizeNotes } from './notes';
import type { Notes } from './contract/types';

/** The slice of chrome.storage.local the queue needs; faked in tests. */
export interface KeyValueStorage {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
}

const KEY = 'pendingSolves';

/** How long a fresh solve waits for the author's notes before it is synced without them. */
export const NOTES_GRACE_MS = 90_000;

/** However long the author keeps typing, a solve is never held longer than this after it was submitted. */
export const NOTES_MAX_HOLD_MS = 15 * 60_000;

/** A queued solve; `releaseAt` (ms) is set while it is held for the notes panel, absent once ready. */
type Stored = CapturedSolve & { releaseAt?: number };

const strip = ({ releaseAt: _releaseAt, ...solve }: Stored): CapturedSolve => solve;

/**
 * Durable queue of captured solves waiting to be synced to GitHub. Captured
 * solves are written here first, so closing the tab or losing the service
 * worker never loses one. Operations are serialized: two solves arriving in the
 * same instant must not read the same snapshot and overwrite each other.
 */
export class PendingStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: KeyValueStorage) {}

  /**
   * Resolves true if added, false if this submission was already queued. With `releaseAt`
   * the solve is held back from syncing until then, or until release() is called.
   */
  add(solve: CapturedSolve, releaseAt?: number): Promise<boolean> {
    return this.serialize(async () => {
      const all = await this.read();
      if (all[solve.submissionId]) return false;
      all[solve.submissionId] = releaseAt === undefined ? solve : { ...solve, releaseAt };
      await this.storage.set(KEY, all);
      return true;
    });
  }

  /** Every queued solve, held or not, oldest submission first. */
  list(): Promise<CapturedSolve[]> {
    return this.serialize(async () => this.sorted(await this.read()).map(strip));
  }

  /** Solves that may be synced now: not held, or whose hold has run out. */
  listReady(nowMs: number): Promise<CapturedSolve[]> {
    return this.serialize(async () =>
      this.sorted(await this.read())
        .filter((s) => s.releaseAt === undefined || s.releaseAt <= nowMs)
        .map(strip),
    );
  }

  /** The soonest hold that has not expired yet, so the caller can schedule a wake-up. */
  nextRelease(nowMs: number): Promise<number | null> {
    return this.serialize(async () => {
      const times = Object.values(await this.read())
        .map((s) => s.releaseAt)
        .filter((t): t is number => t !== undefined && t > nowMs);
      return times.length ? Math.min(...times) : null;
    });
  }

  /**
   * Ends a solve's hold, optionally attaching the author's notes (sanitized, merged over
   * any already attached). Resolves false if the solve is not queued, e.g. already synced.
   */
  release(submissionId: string, notes?: unknown, nowMs: number = Date.now()): Promise<boolean> {
    return this.serialize(async () => {
      const all = await this.read();
      const entry = all[submissionId];
      if (!entry) return false;
      const clean = sanitizeNotes(notes);
      const { releaseAt: _releaseAt, ...rest } = entry;
      const next: Notes | undefined = clean ? mergeNotes(rest.notes, clean, nowMs) : rest.notes;
      all[submissionId] = { ...rest, ...(next ? { notes: next } : {}) };
      await this.storage.set(KEY, all);
      return true;
    });
  }

  /**
   * Pushes a held solve's release back to `nowMs + NOTES_GRACE_MS` while the author types,
   * capped at NOTES_MAX_HOLD_MS after submission. Resolves the new release time, or null
   * if the solve is not held (already released or synced).
   */
  extend(submissionId: string, nowMs: number): Promise<number | null> {
    return this.serialize(async () => {
      const all = await this.read();
      const entry = all[submissionId];
      if (!entry || entry.releaseAt === undefined || entry.releaseAt <= nowMs) return null;
      const releaseAt = Math.min(nowMs + NOTES_GRACE_MS, entry.submittedAt * 1000 + NOTES_MAX_HOLD_MS);
      if (releaseAt > entry.releaseAt) {
        all[submissionId] = { ...entry, releaseAt };
        await this.storage.set(KEY, all);
        return releaseAt;
      }
      return entry.releaseAt;
    });
  }

  private sorted(all: Record<string, Stored>): Stored[] {
    return Object.values(all).sort((a, b) => a.submittedAt - b.submittedAt);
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

  private async read(): Promise<Record<string, Stored>> {
    const raw = await this.storage.get(KEY);
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...(raw as Record<string, Stored>) } : {};
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
