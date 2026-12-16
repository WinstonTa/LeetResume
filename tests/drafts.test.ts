import { describe, expect, it } from 'vitest';
import { DraftStore } from '../core/drafts';
import { NOTE_LIMITS } from '../core/notes';
import type { KeyValueStorage } from '../core/pending';

function memory(): { storage: KeyValueStorage; data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    storage: {
      get: async (k) => {
        const v = data[k];
        await new Promise((r) => setTimeout(r, 2));
        return v;
      },
      set: async (k, v) => {
        data[k] = v;
      },
    },
  };
}

describe('DraftStore', () => {
  it('saves and returns a draft per problem', async () => {
    const store = new DraftStore(memory().storage);
    await store.set('two-sum', 'brute force first');
    await store.set('add-two-numbers', 'carry');
    expect(await store.get('two-sum')).toBe('brute force first');
    expect(await store.get('add-two-numbers')).toBe('carry');
    expect(await store.get('unknown')).toBe('');
  });

  it('deletes a draft when it becomes blank', async () => {
    const { storage, data } = memory();
    const store = new DraftStore(storage);
    await store.set('two-sum', 'x');
    await store.set('two-sum', '   \n ');
    expect(await store.get('two-sum')).toBe('');
    expect(data['noteDrafts']).toEqual({});
  });

  it('caps a draft at the thought-process limit', async () => {
    const store = new DraftStore(memory().storage);
    await store.set('two-sum', 'a'.repeat(NOTE_LIMITS.thoughtProcess + 500));
    expect((await store.get('two-sum')).length).toBe(NOTE_LIMITS.thoughtProcess);
  });

  it('keeps only the 50 most recently edited drafts', async () => {
    let t = 0;
    const store = new DraftStore(memory().storage, () => ++t);
    for (let i = 0; i < 55; i++) await store.set(`p-${i}`, 'text');
    expect(await store.get('p-0')).toBe('');
    expect(await store.get('p-4')).toBe('');
    expect(await store.get('p-5')).toBe('text');
    expect(await store.get('p-54')).toBe('text');
  });

  it('does not lose writes made at the same moment', async () => {
    const store = new DraftStore(memory().storage);
    await Promise.all([store.set('a', '1'), store.set('b', '2'), store.set('c', '3')]);
    expect([await store.get('a'), await store.get('b'), await store.get('c')]).toEqual(['1', '2', '3']);
  });

  it('ignores corrupt stored data', async () => {
    const { storage, data } = memory();
    data['noteDrafts'] = { good: { text: 'ok', updatedAt: 1 }, bad: 5, worse: { text: 1 } };
    const store = new DraftStore(storage);
    expect(await store.get('good')).toBe('ok');
    expect(await store.get('bad')).toBe('');
  });
});
