import { beforeEach, describe, expect, it } from 'vitest';
import { validateIndex } from '../core/contract/validate';
import { INDEX_PATH, README_PATH, RemoteIndexError, commitMessage, syncSolves } from '../core/sync/engine';
import { GitHubClient, GitHubError } from '../core/sync/github';
import { applySolves, emptyIndex } from '../core/sync/index-update';
import { README_END, README_START } from '../core/sync/readme';
import { FakeGitHub, jsonResponse, rateLimited, serverError } from './fake-github';
import { makeSolve } from './helpers';

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
const CONFIG = { timezone: 'America/Los_Angeles' };

let fake: FakeGitHub;
let client: GitHubClient;
const run = (solves = [makeSolve()], config: { branch?: string; timezone: string } = CONFIG) => syncSolves(client, config, solves, () => NOW);
const indexOf = (f = fake) => JSON.parse(f.file(INDEX_PATH)!);

beforeEach(() => {
  fake = new FakeGitHub();
  client = new GitHubClient(fake.token, 'me', 'leetcode', fake.fetch);
});

describe('syncSolves: the happy path', () => {
  beforeEach(() => fake.seed({ 'README.md': '# My LeetCode\n' }));

  it('lands the solution, index and README in exactly one commit', async () => {
    const before = fake.commitCount();
    const result = await run();
    expect(result.status).toBe('committed');
    expect(fake.commitCount()).toBe(before + 1);
    expect(fake.paths()).toEqual(['README.md', 'leetcode-index.json', 'problems/0001-two-sum/attempts/1000.py', 'problems/0001-two-sum/solution.py']);
    expect(fake.file('problems/0001-two-sum/solution.py')).toBe('class Solution:\n    pass\n');
    expect(validateIndex(indexOf()).ok).toBe(true);
    expect(fake.message(fake.head()!)).toBe('solve: 1. Two Sum (Easy, python3)');
  });

  it('merges into the README without removing what the author wrote', async () => {
    await run();
    const readme = fake.file(README_PATH)!;
    expect(readme.startsWith('# My LeetCode')).toBe(true);
    expect(readme).toContain(README_START);
    expect(readme).toContain('[Two Sum](https://leetcode.com/problems/two-sum/)');
  });

  it('uses the configured timezone for a new index', async () => {
    await run();
    expect(indexOf().timezone).toBe('America/Los_Angeles');
  });

  it('keeps an existing index timezone rather than the configured one', async () => {
    fake.seed({ [INDEX_PATH]: JSON.stringify(emptyIndex('Europe/Paris', NOW)) });
    await run();
    expect(indexOf().timezone).toBe('Europe/Paris');
  });

  it('keeps the code of every attempt when a problem is solved again', async () => {
    await run([makeSolve({ code: 'first' })]);
    await run([makeSolve({ submissionId: '2', code: 'second', submittedAt: 1797343340, percentilesAt: 1797343343 })]);
    expect(fake.file('problems/0001-two-sum/solution.py')).toBe('second\n');
    expect(fake.file('problems/0001-two-sum/attempts/1000.py')).toBe('first\n');
    expect(fake.file('problems/0001-two-sum/attempts/2.py')).toBe('second\n');
  });

  it('keeps the code of an older attempt that syncs late without replacing the newer solution', async () => {
    await run([makeSolve({ submissionId: '2', code: 'newer', submittedAt: 1797343340, percentilesAt: 1797343343 })]);
    await run([makeSolve({ code: 'older' })]);
    expect(fake.file('problems/0001-two-sum/solution.py')).toBe('newer\n');
    expect(fake.file('problems/0001-two-sum/attempts/1000.py')).toBe('older\n');
  });

  it('batches several solves into one commit', async () => {
    const solves = [makeSolve(), makeSolve({ submissionId: '2', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium', submittedAt: 1797343340, percentilesAt: 1797343343 })];
    const before = fake.commitCount();
    await run(solves);
    expect(fake.commitCount()).toBe(before + 1);
    expect(fake.paths()).toContain('problems/0002-add-two-numbers/solution.py');
    expect(fake.message(fake.head()!)).toContain('solve: Two Sum, Add Two Numbers');
  });

  it('commits to the configured branch when given', async () => {
    fake.seed({ 'README.md': '# dev\n' }, 'leetcode');
    await run([makeSolve()], { ...CONFIG, branch: 'leetcode' });
    expect(fake.file(INDEX_PATH, 'leetcode')).toBeDefined();
    expect(fake.file(INDEX_PATH, 'main')).toBeUndefined();
  });

  it('does nothing for an empty batch', async () => {
    const before = fake.requests.length;
    expect(await run([])).toEqual({ status: 'noop', synced: [], warnings: [] });
    expect(fake.requests.length).toBe(before);
  });

  it('only ever sends the token in the Authorization header, never in a URL or body', async () => {
    await run();
    for (const r of fake.requests) expect(JSON.stringify(r)).not.toContain(fake.token);
  });
});

describe('syncSolves: idempotency', () => {
  beforeEach(() => fake.seed({ 'README.md': '# x\n' }));

  it('syncing the same solve twice makes one commit and then a noop', async () => {
    await run();
    const count = fake.commitCount();
    const again = await run();
    expect(again.status).toBe('noop');
    expect(again.synced).toEqual(['1000']);
    expect(fake.commitCount()).toBe(count);
  });

  it('a retry after a lost response (commit landed, reply did not) does not duplicate', async () => {
    await run();
    // The extension thinks it failed and retries the same queue entry.
    const retry = await run();
    expect(retry.status).toBe('noop');
    expect(indexOf().activity).toHaveLength(1);
  });

  it('writes nothing to the repository during a noop beyond reads', async () => {
    await run();
    const writesBefore = fake.writes().length;
    await run();
    expect(fake.writes().length).toBe(writesBefore);
  });
});

describe('syncSolves: concurrent pushes', () => {
  it('rebuilds on top of a commit pushed in the meantime and loses nothing', async () => {
    fake.seed({ 'README.md': '# x\n' });
    let pushed = false;
    fake.beforeRefUpdate = (f) => {
      if (pushed) return;
      pushed = true;
      f.seed({ 'notes.md': 'pushed by the user from another machine' }); // moves main
    };
    const result = await run();
    expect(result.status).toBe('committed');
    expect(fake.file('notes.md')).toBe('pushed by the user from another machine');
    expect(fake.file(INDEX_PATH)).toBeDefined();
    expect(fake.commitCount()).toBe(3); // seed, the other push, ours
  });

  it('gives up with a transient conflict if the branch never settles', async () => {
    fake.seed({ 'README.md': '# x\n' });
    fake.beforeRefUpdate = (f) => void f.seed({ [`f${f.requests.length}.md`]: 'x' });
    const error = await run().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GitHubError);
    expect((error as GitHubError).kind).toBe('conflict');
    expect((error as GitHubError).transient).toBe(true);
  });
});

describe('syncSolves: repository states', () => {
  it('initialises an empty repository and then syncs into it', async () => {
    const result = await run();
    expect(result.status).toBe('committed');
    expect(fake.paths()).toContain(INDEX_PATH);
    expect(fake.paths()).toContain('problems/0001-two-sum/solution.py');
    expect(fake.commitCount()).toBe(2); // bootstrap + the solve
  });

  it('works when the default branch is not main', async () => {
    fake.defaultBranch = 'trunk';
    fake.seed({ 'README.md': '# x\n' }, 'trunk');
    await run();
    expect(fake.file(INDEX_PATH, 'trunk')).toBeDefined();
  });

  it('fails clearly when the configured branch does not exist, without creating it', async () => {
    fake.seed({ 'README.md': '# x\n' });
    const error = await run([makeSolve()], { ...CONFIG, branch: 'nope' }).catch((e: unknown) => e);
    expect((error as GitHubError).kind).toBe('not-found');
    expect(fake.writes()).toEqual([]);
  });

  it('refuses a token that cannot push, before writing anything', async () => {
    fake.seed({ 'README.md': '# x\n' });
    fake.canPush = false;
    const error = await run().catch((e: unknown) => e);
    expect((error as GitHubError).kind).toBe('forbidden');
    expect(fake.writes()).toEqual([]);
  });

  it('refuses to overwrite a corrupt remote index', async () => {
    fake.seed({ [INDEX_PATH]: '{ not json' });
    const before = fake.head();
    await expect(run()).rejects.toBeInstanceOf(RemoteIndexError);
    expect(fake.head()).toBe(before);
    expect(fake.file(INDEX_PATH)).toBe('{ not json');
  });

  it('refuses to overwrite a remote index that breaks the contract', async () => {
    fake.seed({ [INDEX_PATH]: JSON.stringify({ version: 1, problems: 'wrong' }) });
    await expect(run()).rejects.toBeInstanceOf(RemoteIndexError);
  });

  it('still commits the solve when the README has broken markers, and reports why', async () => {
    fake.seed({ [README_PATH]: `${README_START}\nno end marker\n` });
    const result = await run();
    expect(result.status).toBe('committed');
    expect(result.warnings.join(' ')).toContain('markers');
    expect(fake.file(README_PATH)).toBe(`${README_START}\nno end marker\n`);
    expect(fake.file(INDEX_PATH)).toBeDefined();
  });

  it('preserves an existing README block position and surrounding text', async () => {
    fake.seed({ [README_PATH]: `# Mine\n\n${README_START}\nOLD\n${README_END}\n\nbye\n` });
    await run();
    const readme = fake.file(README_PATH)!;
    expect(readme.startsWith('# Mine\n\n')).toBe(true);
    expect(readme.endsWith('\n\nbye\n')).toBe(true);
    expect(readme).not.toContain('OLD');
  });

  it('keeps notes the user added to the index on the repository', async () => {
    const seeded = applySolves(emptyIndex('UTC', NOW), [makeSolve({ submissionId: '9', submittedAt: 1797343000, percentilesAt: 1797343003 })], NOW).index;
    seeded.problems['two-sum']!.notes = { pattern: 'Hash map', thoughtProcess: 'Complement lookup.' };
    fake.seed({ [INDEX_PATH]: JSON.stringify(seeded), 'README.md': '# x\n' });
    await run([makeSolve({ lang: 'cpp' })]);
    expect(indexOf().problems['two-sum'].notes.pattern).toBe('Hash map');
  });
});

describe('syncSolves: failures leave the repository untouched', () => {
  beforeEach(() => fake.seed({ 'README.md': '# x\n' }));

  it('rejects a bad token as an auth error', async () => {
    const bad = new GitHubClient('nope', 'me', 'leetcode', fake.fetch);
    const error = await syncSolves(bad, CONFIG, [makeSolve()], () => NOW).catch((e: unknown) => e);
    expect((error as GitHubError).kind).toBe('auth');
    expect((error as GitHubError).transient).toBe(false);
    expect((error as GitHubError).message).not.toContain('nope');
  });

  it('reports a rate limit as transient with a wait time', async () => {
    fake.failNext((r) => r.method === 'POST' && r.path === '/git/blobs', rateLimited);
    const error = (await run().catch((e: unknown) => e)) as GitHubError;
    expect(error.kind).toBe('rate-limit');
    expect(error.transient).toBe(true);
    expect(error.retryAfterSec).toBe(30);
  });

  it('reports a server error as transient and does not move the branch', async () => {
    const before = fake.head();
    fake.failNext((r) => r.path === '/git/commits' && r.method === 'POST', serverError);
    const error = (await run().catch((e: unknown) => e)) as GitHubError;
    expect(error.kind).toBe('server');
    expect(error.transient).toBe(true);
    expect(fake.head()).toBe(before);
  });

  it('turns a dropped connection into a transient network error', async () => {
    const offline = new GitHubClient(fake.token, 'me', 'leetcode', async () => {
      throw new TypeError('Failed to fetch');
    });
    const error = (await syncSolves(offline, CONFIG, [makeSolve()], () => NOW).catch((e: unknown) => e)) as GitHubError;
    expect(error.kind).toBe('network');
    expect(error.transient).toBe(true);
  });

  it('succeeds on the next try after a transient failure, with no duplicate', async () => {
    fake.failNext((r) => r.path === '/git/trees', serverError);
    await expect(run()).rejects.toBeInstanceOf(GitHubError);
    expect((await run()).status).toBe('committed');
    expect(indexOf().activity).toHaveLength(1);
  });

  it('treats 404 on the repository as not-found', async () => {
    fake.failNext((r) => r.path === '', () => jsonResponse(404, { message: 'Not Found' }));
    expect(((await run().catch((e: unknown) => e)) as GitHubError).kind).toBe('not-found');
  });
});

describe('client details', () => {
  it('reads files with the raw media type', async () => {
    fake.seed({ 'a.txt': 'hello' });
    expect(await client.getFileText('a.txt', 'main')).toBe('hello');
    expect(fake.requests.at(-1)!.accept).toContain('raw');
  });

  it('returns null for a missing file', async () => {
    fake.seed({ 'a.txt': 'hello' });
    expect(await client.getFileText('missing.txt', 'main')).toBeNull();
  });

  it('round-trips non-ASCII file content', async () => {
    fake.seed({ 'x.md': 'x' });
    const blob = await client.createBlob('héllo — 日本語\n');
    const tree = await client.createTree(await client.getCommitTree(fake.head()!), [{ path: 'u.txt', sha: blob }]);
    const commit = await client.createCommit('m', tree, fake.head()!);
    await client.fastForward('main', commit);
    expect(fake.file('u.txt')).toBe('héllo — 日本語\n');
  });
});

describe('commitMessage', () => {
  it('names a single solve', () => {
    expect(commitMessage([makeSolve()])).toBe('solve: 1. Two Sum (Easy, python3)');
  });
  it('lists the problem titles in the subject', () => {
    const msg = commitMessage([makeSolve(), makeSolve({ frontendId: '2', title: 'Add Two Numbers', lang: 'cpp' })]);
    expect(msg.split('\n')[0]).toBe('solve: Two Sum, Add Two Numbers');
    expect(msg).toContain('- 2. Add Two Numbers (Easy, cpp)');
  });
  it('shortens a long subject but keeps every problem in the body', () => {
    const many = ['Longest Substring Without Repeating Characters', 'Median of Two Sorted Arrays', 'Container With Most Water']
      .map((title, i) => makeSolve({ frontendId: String(i + 3), title }));
    const msg = commitMessage(many);
    expect(msg.split('\n')[0]).toBe('solve: Longest Substring Without Repeating Characters, Median of Two Sorted Arrays and 1 more');
    expect(msg).toContain('- 5. Container With Most Water');
  });
});

describe('syncSolves: missed attempts', () => {
  beforeEach(() => fake.seed({ 'README.md': '# My LeetCode\n' }));
  const miss = () => makeSolve({ submissionId: '900', submittedAt: 1797343100, code: 'wrong', failed: { status: 'Wrong Answer' } });

  it('commits a miss with its code and a numbered log, and no solution file', async () => {
    await run([miss()]);
    expect(fake.paths()).toEqual([
      'README.md',
      'leetcode-index.json',
      'problems/0001-two-sum/README.md',
      'problems/0001-two-sum/attempts/900.py',
    ]);
    expect(fake.message(fake.head()!)).toBe('attempt #1: 1. Two Sum (Wrong Answer, python3)');
    expect(validateIndex(indexOf()).ok).toBe(true);
  });

  it('adds the accept to the same log and leaves the author’s text there alone', async () => {
    await run([miss()]);
    const path = 'problems/0001-two-sum/README.md';
    fake.seed({ [path]: `${fake.file(path)}\nMy own remark.\n` });
    await run();
    expect(fake.message(fake.head()!)).toBe('solve: 1. Two Sum (Easy, python3), attempt #2');
    expect(fake.file(path)).toContain('| #2 |');
    expect(fake.file(path)).toContain('My own remark.');
    expect(fake.file('problems/0001-two-sum/attempts/900.py')).toBe('wrong\n');
  });
});
