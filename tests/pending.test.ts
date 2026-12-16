import { describe, expect, it } from 'vitest';
import type { CapturedSolve } from '../core/leetcode/types';
import { NOTES_GRACE_MS, NOTES_MAX_HOLD_MS, PendingStore, type KeyValueStorage } from '../core/pending';

const make = (submissionId: string, submittedAt: number): CapturedSolve => ({
  submissionId,
  slug: 'two-sum',
  questionId: '1',
  frontendId: '1',
  title: 'Two Sum',
  difficulty: 'Easy',
  tags: [],
  isPaidOnly: false,
  lang: 'python3',
  code: 'x',
  submittedAt,
  attempts: 1,
  failedStatuses: [],
});

/** In-memory storage with a delay on reads, so unserialized read-modify-write would lose data. */
function slowStorage(initial: Record<string, unknown> = {}) {
  const data = { ...initial };
  const storage: KeyValueStorage = {
    get: async (key) => {
      const snapshot = data[key];
      await new Promise((r) => setTimeout(r, 5));
      return snapshot;
    },
    set: async (key, value) => {
      data[key] = value;
    },
  };
  return { storage, data };
}

describe('PendingStore', () => {
  it('adds a solve and lists it', async () => {
    const { storage } = slowStorage();
    const store = new PendingStore(storage);
    expect(await store.add(make('1', 10))).toBe(true);
    expect(await store.list()).toEqual([make('1', 10)]);
  });

  it('ignores a duplicate submission id', async () => {
    const { storage } = slowStorage();
    const store = new PendingStore(storage);
    await store.add(make('1', 10));
    expect(await store.add(make('1', 10))).toBe(false);
    expect(await store.list()).toHaveLength(1);
  });

  it('keeps both solves when two arrive at the same instant', async () => {
    const { storage } = slowStorage();
    const store = new PendingStore(storage);
    await Promise.all([store.add(make('1', 10)), store.add(make('2', 20)), store.add(make('3', 30))]);
    expect((await store.list()).map((s) => s.submissionId)).toEqual(['1', '2', '3']);
  });

  it('lists oldest submission first', async () => {
    const { storage } = slowStorage();
    const store = new PendingStore(storage);
    await store.add(make('b', 200));
    await store.add(make('a', 100));
    expect((await store.list()).map((s) => s.submissionId)).toEqual(['a', 'b']);
  });

  it('removes a synced solve and tolerates removing a missing one', async () => {
    const { storage } = slowStorage();
    const store = new PendingStore(storage);
    await store.add(make('1', 10));
    await store.remove('1');
    await store.remove('does-not-exist');
    expect(await store.list()).toEqual([]);
  });

  it('survives corrupt stored data by starting clean', async () => {
    for (const corrupt of ['nonsense', null, 42, [1, 2]]) {
      const { storage } = slowStorage({ pendingSolves: corrupt });
      const store = new PendingStore(storage);
      expect(await store.add(make('1', 10))).toBe(true);
    }
  });

  it('keeps working after a storage failure on one operation', async () => {
    let fail = true;
    const { storage } = slowStorage();
    const flaky: KeyValueStorage = {
      get: storage.get,
      set: async (k, v) => {
        if (fail) {
          fail = false;
          throw new Error('quota');
        }
        return storage.set(k, v);
      },
    };
    const store = new PendingStore(flaky);
    await expect(store.add(make('1', 10))).rejects.toThrow('quota');
    expect(await store.add(make('2', 20))).toBe(true);
    expect((await store.list()).map((s) => s.submissionId)).toEqual(['2']);
  });

  describe('notes hold', () => {
    it('keeps a held solve out of listReady until its time, but still lists it', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', 10), 5_000);
      expect(await store.listReady(4_999)).toEqual([]);
      expect(await store.list()).toEqual([make('1', 10)]);
      expect(await store.listReady(5_000)).toEqual([make('1', 10)]);
    });

    it('treats a solve added without a hold as ready, as stored data from older versions is', async () => {
      const store = new PendingStore(slowStorage({ pendingSolves: { '1': make('1', 10) } }).storage);
      expect(await store.listReady(0)).toEqual([make('1', 10)]);
    });

    it('reports the soonest unexpired release', async () => {
      const store = new PendingStore(slowStorage().storage);
      expect(await store.nextRelease(0)).toBeNull();
      await store.add(make('1', 10), 9_000);
      await store.add(make('2', 11), 3_000);
      expect(await store.nextRelease(0)).toBe(3_000);
      expect(await store.nextRelease(3_000)).toBe(9_000);
      expect(await store.nextRelease(9_000)).toBeNull();
    });

    it('release() ends the hold and attaches sanitized notes', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', 10), 99_000);
      expect(await store.release('1', { pattern: ' Hash map ', junk: 1 }, 1_000)).toBe(true);
      const [ready] = await store.listReady(0);
      expect(ready?.notes).toEqual({ pattern: 'Hash map', updatedAt: new Date(1_000).toISOString() });
    });

    it('release() without notes just ends the hold', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', 10), 99_000);
      await store.release('1');
      expect(await store.listReady(0)).toEqual([make('1', 10)]);
    });

    it('release() on an unknown submission reports false and changes nothing', async () => {
      const store = new PendingStore(slowStorage().storage);
      expect(await store.release('404', { pattern: 'x' })).toBe(false);
      expect(await store.list()).toEqual([]);
    });
  });

  describe('extending a hold', () => {
    const SUBMITTED = 1_000; // seconds

    it('pushes the release to a full grace window from now', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', SUBMITTED), SUBMITTED * 1000 + NOTES_GRACE_MS);
      const now = SUBMITTED * 1000 + 60_000;
      expect(await store.extend('1', now)).toBe(now + NOTES_GRACE_MS);
      expect(await store.listReady(now + NOTES_GRACE_MS - 1)).toEqual([]);
    });

    it('never moves a release earlier', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', SUBMITTED), SUBMITTED * 1000 + NOTES_GRACE_MS);
      const now = SUBMITTED * 1000 + 10;
      await store.extend('1', now);
      expect(await store.extend('1', now - 5)).toBe(now + NOTES_GRACE_MS);
    });

    it('stops extending at the maximum hold after submission', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', SUBMITTED), SUBMITTED * 1000 + NOTES_GRACE_MS);
      const late = SUBMITTED * 1000 + NOTES_MAX_HOLD_MS - 1_000;
      await store.add(make('2', SUBMITTED), late + 500);
      expect(await store.extend('2', late)).toBe(SUBMITTED * 1000 + NOTES_MAX_HOLD_MS);
    });

    it('returns null for a solve that is not held, expired, or unknown', async () => {
      const store = new PendingStore(slowStorage().storage);
      await store.add(make('1', SUBMITTED));
      await store.add(make('2', SUBMITTED), 5_000);
      expect(await store.extend('1', 10)).toBeNull();
      expect(await store.extend('2', 5_000)).toBeNull();
      expect(await store.extend('404', 10)).toBeNull();
    });
  });
});
