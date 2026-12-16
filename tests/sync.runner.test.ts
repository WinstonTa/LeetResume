import { SignInRequiredError } from '../core/auth/session';
import { beforeEach, describe, expect, it } from 'vitest';
import { NoteEditStore } from '../core/note-edits';
import { PendingStore, type KeyValueStorage } from '../core/pending';
import { INDEX_PATH } from '../core/sync/engine';
import { SyncRunner, backoffSec, initialStatus, type SyncStatus } from '../core/sync/runner';
import { SettingsStore, parseRepoInput, parseSettings, redact, testConnection, type Settings } from '../core/sync/settings';
import { FakeGitHub, jsonResponse, rateLimited, serverError } from './fake-github';
import { makeSolve } from './helpers';

class MemoryStorage implements KeyValueStorage {
  data = new Map<string, unknown>();
  async get(key: string) {
    return structuredClone(this.data.get(key));
  }
  async set(key: string, value: unknown) {
    this.data.set(key, structuredClone(value));
  }
}

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
let fake: FakeGitHub;
let storage: MemoryStorage;
let queue: PendingStore;
let edits: NoteEditStore;
let saved: SyncStatus[];
let settings: Settings | null;
let status: SyncStatus;
let runner: SyncRunner;

const SETTINGS = (): Settings => ({ token: fake.token, owner: 'me', repo: 'leetcode', branch: '', timezone: 'America/Los_Angeles' });

beforeEach(() => {
  fake = new FakeGitHub();
  fake.seed({ 'README.md': '# x\n' });
  storage = new MemoryStorage();
  queue = new PendingStore(storage);
  edits = new NoteEditStore(storage);
  saved = [];
  status = initialStatus();
  settings = SETTINGS();
  runner = new SyncRunner({
    queue,
    edits,
    loadSettings: async () => settings,
    loadStatus: async () => status,
    saveStatus: async (s) => {
      status = s;
      saved.push(s);
    },
    now: () => NOW,
    fetch: fake.fetch,
  });
});

describe('SyncRunner', () => {
  it('drains the queue into one commit and empties it', async () => {
    await queue.add(makeSolve());
    await queue.add(makeSolve({ submissionId: '2', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium', submittedAt: 1797343340, percentilesAt: 1797343343 }));
    const before = fake.commitCount();
    const result = await runner.run();
    expect(result).toMatchObject({ state: 'ok', pending: 0, failures: 0, lastCommit: fake.head() });
    expect(fake.commitCount()).toBe(before + 1);
    expect(await queue.list()).toEqual([]);
  });

  it('does not sync a solve that is held for notes, then commits it with the notes once released', async () => {
    await queue.add(makeSolve(), NOW + 60_000);
    const before = fake.commitCount();
    await runner.run();
    expect(fake.commitCount()).toBe(before);
    expect(await queue.list()).toHaveLength(1);

    await queue.release('1000', { pattern: 'Hash map', thoughtProcess: 'Complement lookup.' }, NOW);
    await runner.run();
    expect(fake.commitCount()).toBe(before + 1);
    const index = JSON.parse(fake.file('leetcode-index.json')!);
    expect(index.problems['two-sum'].notes).toMatchObject({ pattern: 'Hash map', thoughtProcess: 'Complement lookup.' });
  });

  it('syncs a held solve on its own once the hold has run out', async () => {
    await queue.add(makeSolve(), NOW - 1);
    await runner.run();
    expect(await queue.list()).toEqual([]);
  });

  it('commits a queued note edit for a problem already in the repository', async () => {
    await queue.add(makeSolve());
    await runner.run();
    const before = fake.commitCount();
    await edits.put('two-sum', { pattern: 'Hash map', takeaway: 'Store complements.' });
    const result = await runner.run();
    expect(result).toMatchObject({ state: 'ok', pending: 0, lastCommit: fake.head() });
    expect(fake.commitCount()).toBe(before + 1);
    expect(fake.message(fake.head()!)).toBe('notes: Two Sum');
    expect(await edits.list()).toEqual([]);
  });

  it('applies a note edit in the same run as the solve it belongs to', async () => {
    await queue.add(makeSolve());
    await edits.put('two-sum', { pattern: 'Hash map' });
    await runner.run();
    const index = JSON.parse(fake.file('leetcode-index.json')!);
    expect(index.problems['two-sum'].notes.pattern).toBe('Hash map');
    expect(await edits.list()).toEqual([]);
  });

  it('drops an edit for an unknown problem and warns instead of retrying forever', async () => {
    await queue.add(makeSolve());
    await runner.run();
    await edits.put('ghost', { pattern: 'x' });
    const result = await runner.run();
    expect(result.warnings.join(' ')).toContain('ghost');
    expect(await edits.list()).toEqual([]);
  });

  it('keeps edits queued when GitHub is not configured', async () => {
    settings = null;
    await edits.put('two-sum', { pattern: 'x' });
    const result = await runner.run();
    expect(result).toMatchObject({ state: 'not-configured', pending: 1 });
    expect(await edits.list()).toHaveLength(1);
  });

  it('reports a syncing state while it works', async () => {
    await queue.add(makeSolve());
    await runner.run();
    expect(saved.map((s) => s.state)).toEqual(['syncing', 'ok']);
  });

  it('stays quiet when the queue is empty', async () => {
    const before = fake.requests.length;
    expect((await runner.run()).state).toBe('idle');
    expect(fake.requests.length).toBe(before);
  });

  it('keeps solves queued and says so when GitHub is not configured', async () => {
    settings = null;
    await queue.add(makeSolve());
    const result = await runner.run();
    expect(result).toMatchObject({ state: 'not-configured', pending: 1 });
    expect(await queue.list()).toHaveLength(1);
    expect(fake.requests).toHaveLength(0);
  });

  it('syncs the backlog once settings appear', async () => {
    settings = null;
    await queue.add(makeSolve());
    await runner.run();
    settings = SETTINGS();
    expect((await runner.run()).state).toBe('ok');
    expect(fake.file(INDEX_PATH)).toBeDefined();
  });

  it('keeps solves on a transient failure, schedules a retry, and recovers', async () => {
    await queue.add(makeSolve());
    fake.failNext((r) => r.path === '/git/trees', serverError);
    const failed = await runner.run();
    expect(failed).toMatchObject({ state: 'error', pending: 1, failures: 1, error: { transient: true } });
    expect(failed.error!.retryAt).toBe(NOW + 30_000);
    expect(await queue.list()).toHaveLength(1);

    const ok = await runner.run();
    expect(ok).toMatchObject({ state: 'ok', pending: 0, failures: 0 });
    expect(ok.error).toBeUndefined();
  });

  it('honours the wait GitHub asks for on a rate limit', async () => {
    await queue.add(makeSolve());
    fake.failNext((r) => r.path === '/git/blobs', rateLimited);
    const result = await runner.run();
    expect(result.error!.retryAt).toBe(NOW + 30_000);
  });

  it('does not schedule a retry for a bad token, and keeps the queue', async () => {
    await queue.add(makeSolve());
    settings = { ...SETTINGS(), token: 'wrong' };
    const result = await runner.run();
    expect(result.state).toBe('error');
    expect(result.error).toMatchObject({ transient: false });
    expect(result.error!.retryAt).toBeUndefined();
    expect(result.error!.message).toContain('token');
    expect(await queue.list()).toHaveLength(1);
  });

  it('never puts the token in the saved status', async () => {
    await queue.add(makeSolve());
    settings = { ...SETTINGS(), token: 'wrong-secret-token' };
    await runner.run();
    expect(JSON.stringify(saved)).not.toContain('wrong-secret-token');
  });

  it('backs off exponentially with consecutive failures', () => {
    expect([1, 2, 3, 4, 20].map(backoffSec)).toEqual([30, 60, 120, 240, 3600]);
  });

  it('shares one run between concurrent callers', async () => {
    await queue.add(makeSolve());
    const [a, b] = await Promise.all([runner.run(), runner.run()]);
    expect(a.state).toBe('ok');
    expect(b.state).toBe('ok');
    expect(fake.commitCount()).toBe(2); // seed + exactly one sync commit
  });

  it('picks up a solve queued while a sync is in progress', async () => {
    await queue.add(makeSolve());
    let injected = false;
    fake.beforeRefUpdate = () => {
      if (injected) return;
      injected = true;
      void queue.add(makeSolve({ submissionId: '2', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', submittedAt: 1797343340, percentilesAt: 1797343343 }));
      void runner.run(); // the background hears about it mid-sync
    };
    await runner.run();
    expect(await queue.list()).toEqual([]);
    expect(Object.keys(JSON.parse(fake.file(INDEX_PATH)!).problems).sort()).toEqual(['add-two-numbers', 'two-sum']);
  });

  it('a retry after a crash between commit and dequeue does not duplicate', async () => {
    await queue.add(makeSolve());
    await runner.run();
    await queue.add(makeSolve()); // same submission re-queued, as if the dequeue never happened
    const again = await runner.run();
    expect(again.state).toBe('ok');
    expect(JSON.parse(fake.file(INDEX_PATH)!).activity).toHaveLength(1);
    expect(await queue.list()).toEqual([]);
  });

  it('one bad solve does not block the rest, and is reported rather than dropped', async () => {
    await queue.add(makeSolve({ runtimePercentile: 500 })); // would break the contract
    await queue.add(makeSolve({ submissionId: '2', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', submittedAt: 1797343340, percentilesAt: 1797343343 }));
    const result = await runner.run();
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]).toMatchObject({ submissionId: '1000', slug: 'two-sum' });
    expect(result.pending).toBe(1);
    expect(result.state).toBe('error');
    expect(JSON.parse(fake.file(INDEX_PATH)!).problems['add-two-numbers']).toBeDefined();
    expect((await queue.list()).map((s) => s.submissionId)).toEqual(['1000']);
  });

  it('surfaces a corrupt remote index and leaves it alone', async () => {
    fake.seed({ [INDEX_PATH]: '{ nope' });
    await queue.add(makeSolve());
    const result = await runner.run();
    expect(result.state).toBe('error');
    expect(result.error!.message).toContain('not valid');
    expect(fake.file(INDEX_PATH)).toBe('{ nope');
  });
});

describe('settings', () => {
  it.each([
    ['jane/leetcode', { owner: 'jane', repo: 'leetcode' }],
    ['  jane/leetcode  ', { owner: 'jane', repo: 'leetcode' }],
    ['https://github.com/jane/leetcode', { owner: 'jane', repo: 'leetcode' }],
    ['https://github.com/jane/leetcode.git', { owner: 'jane', repo: 'leetcode' }],
    ['https://github.com/jane/my.repo/', { owner: 'jane', repo: 'my.repo' }],
  ])('parses repository input %j', (input, expected) => {
    expect(parseRepoInput(input)).toEqual(expected);
  });

  it.each(['', 'jane', 'jane/', '/leetcode', 'a/b/c', 'jane/..', '-bad/repo', 'jane/has space', 'https://evil.example/jane/leetcode'])(
    'rejects repository input %j',
    (input) => {
      expect(parseRepoInput(input)).toBeNull();
    },
  );

  it('validates the whole form', () => {
    const ok = parseSettings({ token: ' ghp_x ', repo: 'jane/leetcode', branch: '', timezone: '' }, 'UTC');
    expect(ok).toEqual({ ok: true, settings: { token: 'ghp_x', owner: 'jane', repo: 'leetcode', branch: '', timezone: 'UTC' } });
    expect(parseSettings({ token: '', repo: 'jane/leetcode' }, 'UTC').ok).toBe(false);
    expect(parseSettings({ token: 'a b', repo: 'jane/leetcode' }, 'UTC').ok).toBe(false);
    expect(parseSettings({ token: 'x', repo: 'nope' }, 'UTC').ok).toBe(false);
    expect(parseSettings({ token: 'x', repo: 'jane/leetcode', branch: '../x' }, 'UTC').ok).toBe(false);
    expect(parseSettings({ token: 'x', repo: 'jane/leetcode', timezone: 'Mars/Base' }, 'UTC').ok).toBe(false);
  });

  it('stores and reloads settings, and tolerates junk in storage', async () => {
    const store = new SettingsStore(storage);
    expect(await store.load()).toBeNull();
    await store.save(SETTINGS());
    expect(await store.load()).toEqual(SETTINGS());
    await storage.set('settings', { token: 5 });
    expect(await store.load()).toBeNull();
    await store.save(SETTINGS());
    await store.clear();
    expect(await store.load()).toBeNull();
  });

  it('masks the token for display', () => {
    expect(redact({ ...SETTINGS(), token: 'github_pat_1234567890abcdef' }).token).toBe('gith…ef');
    expect(JSON.stringify(redact(SETTINGS()))).not.toContain(fake.token);
  });
});

describe('testConnection', () => {
  it('succeeds without changing any files or history', async () => {
    const before = fake.commitCount();
    const r = await testConnection(SETTINGS(), fake.fetch);
    expect(r).toEqual({ ok: true, message: 'Connected to me/leetcode on main.' });
    // The only write is an unreferenced blob, which proves the token may write.
    expect(fake.writes().map((w) => w.path)).toEqual(['/git/blobs']);
    expect(fake.commitCount()).toBe(before);
  });

  it('catches a token that can read but not write, even when the account can push', async () => {
    fake.failNext(
      (r) => r.path === '/git/blobs',
      () => jsonResponse(403, { message: 'Resource not accessible by personal access token' }),
    );
    const r = await testConnection(SETTINGS(), fake.fetch);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Contents: Read and write');
  });

  it('explains a read-only token', async () => {
    fake.canPush = false;
    const r = await testConnection(SETTINGS(), fake.fetch);
    expect(r.ok).toBe(false);
    expect(r.message).toContain('Read and write');
  });

  it('explains a bad token', async () => {
    const r = await testConnection({ ...SETTINGS(), token: 'bad' }, fake.fetch);
    expect(r).toEqual({ ok: false, message: 'GitHub rejected the token. It may be wrong or expired.' });
  });

  it('explains a missing branch', async () => {
    const r = await testConnection({ ...SETTINGS(), branch: 'nope' }, fake.fetch);
    expect(r).toEqual({ ok: false, message: 'The branch "nope" does not exist.' });
  });

  it('accepts an empty repository', async () => {
    const empty = new FakeGitHub();
    const r = await testConnection({ ...SETTINGS(), token: empty.token }, empty.fetch);
    expect(r.ok).toBe(true);
    expect(r.message).toContain('empty');
  });
});

describe('signing in with GitHub', () => {
  const input = { token: 'ignored', repo: 'me/leetcode', auth: 'app' as const };

  it('saves settings without a token and loads them back', async () => {
    const parsed = parseSettings(input, 'UTC');
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.settings.token).toBe('');
    const store = new SettingsStore(new MemoryStorage());
    await store.save(parsed.settings);
    expect(await store.load()).toEqual(parsed.settings);
  });

  async function runWith(authorize: (s: Settings) => Promise<Settings>) {
    let status = initialStatus();
    const solve = makeSolve();
    const removed: string[] = [];
    const runner = new SyncRunner({
      queue: {
        list: async () => [solve],
        listReady: async () => [solve],
        removeMany: async (ids) => void removed.push(...ids),
      },
      loadSettings: async () => ({ ...SETTINGS(), token: '', auth: 'app' }),
      authorize,
      loadStatus: async () => status,
      saveStatus: async (next) => void (status = next),
      now: () => Date.UTC(2026, 11, 16),
      fetch: fake.fetch,
    });
    return { status: await runner.run(), removed };
  }

  it('syncs with the token fetched just before use', async () => {
    fake.seed({ 'README.md': '# x\n' });
    const { status, removed } = await runWith(async (s) => ({ ...s, token: fake.token }));
    expect(status.state).toBe('ok');
    expect(removed).toEqual([makeSolve().submissionId]);
  });

  it('keeps the solve and says why when the sign-in has lapsed', async () => {
    const { status, removed } = await runWith(async () => {
      throw new SignInRequiredError();
    });
    expect(status).toMatchObject({ state: 'error', pending: 1, error: { transient: false } });
    expect(status.error!.message).toContain('Sign in to GitHub again');
    expect(removed).toEqual([]);
  });
});
