import { beforeEach, describe, expect, it } from 'vitest';
import { NoteEditStore } from '../core/note-edits';
import type { KeyValueStorage } from '../core/pending';
import { INDEX_PATH, listProblems, notesCommitMessage, syncNoteEdits } from '../core/sync/engine';
import { GitHubClient } from '../core/sync/github';
import { applyNoteEdits, applySolves, emptyIndex } from '../core/sync/index-update';
import { FakeGitHub } from './fake-github';
import { makeSolve } from './helpers';

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
const edit = (slug: string, notes: Record<string, unknown> | null, queuedAt = 1) => ({ slug, notes: notes as never, queuedAt });
const baseIndex = () => applySolves(emptyIndex('America/Los_Angeles', NOW), [makeSolve()], NOW).index;

function memory(): KeyValueStorage {
  const data: Record<string, unknown> = {};
  return { get: async (k) => data[k], set: async (k, v) => void (data[k] = v) };
}

describe('NoteEditStore', () => {
  it('keeps only the latest edit per problem, sanitized', async () => {
    const store = new NoteEditStore(memory(), () => 100);
    await store.put('two-sum', { pattern: 'old' });
    await store.put('two-sum', { pattern: ' new ', junk: 1 });
    const edits = await store.list();
    expect(edits).toHaveLength(1);
    expect(edits[0]!.notes).toEqual({ pattern: 'new' });
  });

  it('stores an empty form as a clear (null)', async () => {
    const store = new NoteEditStore(memory());
    await store.put('two-sum', { pattern: '   ' });
    expect((await store.list())[0]!.notes).toBeNull();
  });

  it('gives each edit a distinct stamp even within the same millisecond', async () => {
    const store = new NoteEditStore(memory(), () => 5);
    const a = await store.put('two-sum', { pattern: 'a' });
    const b = await store.put('two-sum', { pattern: 'b' });
    expect(b.queuedAt).toBeGreaterThan(a.queuedAt);
  });

  it('removeApplied leaves an edit that was replaced while the sync ran', async () => {
    const store = new NoteEditStore(memory());
    const first = await store.put('two-sum', { pattern: 'a' });
    await store.put('two-sum', { pattern: 'b' });
    await store.removeApplied([first]);
    expect((await store.list())[0]!.notes).toEqual({ pattern: 'b' });
    await store.removeApplied(await store.list());
    expect(await store.list()).toEqual([]);
  });
});

describe('applyNoteEdits', () => {
  it('writes notes onto an existing problem and stamps them', () => {
    const r = applyNoteEdits(baseIndex(), [edit('two-sum', { pattern: 'Hash map' })], NOW);
    expect(r.index.problems['two-sum']!.notes).toEqual({ pattern: 'Hash map', updatedAt: new Date(NOW).toISOString() });
    expect(r.changed).toEqual(['two-sum']);
  });

  it('a blank field removes it (replace, not merge)', () => {
    const base = baseIndex();
    base.problems['two-sum']!.notes = { pattern: 'Hash map', takeaway: 'Old.' };
    const r = applyNoteEdits(base, [edit('two-sum', { pattern: 'Hash map' })], NOW);
    expect(r.index.problems['two-sum']!.notes).not.toHaveProperty('takeaway');
  });

  it('keeps hand-written approaches the form cannot edit', () => {
    const base = baseIndex();
    base.problems['two-sum']!.notes = { pattern: 'x', approaches: [{ name: 'Brute force' }] };
    const r = applyNoteEdits(base, [edit('two-sum', { pattern: 'y' })], NOW);
    expect(r.index.problems['two-sum']!.notes?.approaches).toEqual([{ name: 'Brute force' }]);
  });

  it('clearing removes notes entirely when there are no approaches', () => {
    const base = baseIndex();
    base.problems['two-sum']!.notes = { pattern: 'x' };
    const r = applyNoteEdits(base, [edit('two-sum', null)], NOW);
    expect(r.index.problems['two-sum']).not.toHaveProperty('notes');
  });

  it('an identical edit is consumed but changes nothing', () => {
    const base = baseIndex();
    base.problems['two-sum']!.notes = { pattern: 'x', updatedAt: '2020-01-01T00:00:00.000Z' };
    const r = applyNoteEdits(base, [edit('two-sum', { pattern: 'x' })], NOW);
    expect(r.changed).toEqual([]);
    expect(r.applied).toHaveLength(1);
    expect(r.index.problems['two-sum']!.notes?.updatedAt).toBe('2020-01-01T00:00:00.000Z');
  });

  it('reports edits for unknown problems without applying them', () => {
    const r = applyNoteEdits(baseIndex(), [edit('nope', { pattern: 'x' })], NOW);
    expect(r.missing).toEqual(['nope']);
    expect(r.applied).toEqual([]);
  });

  it('does not mutate its input', () => {
    const base = baseIndex();
    const snapshot = JSON.stringify(base);
    applyNoteEdits(base, [edit('two-sum', { pattern: 'x' })], NOW);
    expect(JSON.stringify(base)).toBe(snapshot);
  });
});

describe('syncNoteEdits', () => {
  let fake: FakeGitHub;
  let client: GitHubClient;
  const run = (edits = [edit('two-sum', { pattern: 'Hash map', thoughtProcess: 'Complement.' })]) =>
    syncNoteEdits(client, { timezone: 'UTC' }, edits, () => NOW);
  const indexOf = () => JSON.parse(fake.file(INDEX_PATH)!);

  beforeEach(() => {
    fake = new FakeGitHub();
    fake.seed({ [INDEX_PATH]: JSON.stringify(baseIndex()), 'README.md': '# x\n', 'problems/0001-two-sum/solution.py': 'code\n' });
    client = new GitHubClient(fake.token, 'me', 'leetcode', fake.fetch);
  });

  it('commits only the index, with a message naming the problem', async () => {
    const before = fake.commitCount();
    const r = await run();
    expect(r.status).toBe('committed');
    expect(fake.commitCount()).toBe(before + 1);
    expect(fake.message(fake.head()!)).toBe('notes: Two Sum');
    expect(indexOf().problems['two-sum'].notes.pattern).toBe('Hash map');
    expect(fake.file('problems/0001-two-sum/solution.py')).toBe('code\n');
    expect(fake.file('README.md')).toBe('# x\n');
  });

  it('makes no commit when nothing changes', async () => {
    await run();
    const before = fake.commitCount();
    const r = await run();
    expect(r.status).toBe('noop');
    expect(fake.commitCount()).toBe(before);
  });

  it('reports missing problems and does not commit for them', async () => {
    const before = fake.commitCount();
    const r = await run([edit('ghost', { pattern: 'x' })]);
    expect(r).toMatchObject({ status: 'noop', missing: ['ghost'] });
    expect(fake.commitCount()).toBe(before);
  });

  it('retries when the branch moves underneath it', async () => {
    let pushed = false;
    fake.beforeRefUpdate = (f) => {
      if (pushed) return;
      pushed = true;
      f.seed({ 'other.txt': 'pushed meanwhile' });
    };
    const r = await run();
    expect(r.status).toBe('committed');
    expect(fake.file('other.txt')).toBe('pushed meanwhile');
    expect(indexOf().problems['two-sum'].notes.pattern).toBe('Hash map');
  });
});

describe('notesCommitMessage', () => {
  it('lists titles and shortens when long', () => {
    expect(notesCommitMessage(['Two Sum', 'Add Two Numbers'])).toBe('notes: Two Sum, Add Two Numbers');
    expect(notesCommitMessage(['Longest Substring Without Repeating Characters', 'Median of Two Sorted Arrays', 'Container With Most Water'])).toBe(
      'notes: Longest Substring Without Repeating Characters, Median of Two Sorted Arrays and 1 more',
    );
  });
});

describe('listProblems', () => {
  it('summarizes the repository index, newest first, with notes', async () => {
    const fake = new FakeGitHub();
    const idx = applySolves(
      emptyIndex('UTC', NOW),
      [makeSolve(), makeSolve({ submissionId: '2', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium', submittedAt: 1797343240 + 500, percentilesAt: 1797343240 + 503 })],
      NOW,
    ).index;
    idx.problems['two-sum']!.notes = { pattern: 'Hash map' };
    fake.seed({ [INDEX_PATH]: JSON.stringify(idx), 'README.md': '# x\n' });
    const list = await listProblems(new GitHubClient(fake.token, 'me', 'leetcode', fake.fetch), { timezone: 'UTC' }, () => NOW);
    expect(list.map((p) => p.slug)).toEqual(['add-two-numbers', 'two-sum']);
    expect(list[1]!.notes).toEqual({ pattern: 'Hash map' });
    expect(list[0]).toMatchObject({ frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium' });
  });

  it('returns an empty list for a repository with no commits yet', async () => {
    const fake = new FakeGitHub();
    expect(await listProblems(new GitHubClient(fake.token, 'me', 'leetcode', fake.fetch), { timezone: 'UTC' })).toEqual([]);
  });

  it('returns an empty list when the repository has no index', async () => {
    const fake = new FakeGitHub();
    fake.seed({ 'README.md': '# x\n' });
    expect(await listProblems(new GitHubClient(fake.token, 'me', 'leetcode', fake.fetch), { timezone: 'UTC' })).toEqual([]);
  });
});
