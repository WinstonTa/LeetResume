import { beforeEach, describe, expect, it } from 'vitest';
import { listRepositories } from '../core/auth/repos';
import { AuthSession, SignInRequiredError } from '../core/auth/session';
import type { KeyValueStorage } from '../core/pending';
import { GitHubError, type FetchLike } from '../core/sync/github';

const NOW = 1_800_000_000_000;

function memory(): KeyValueStorage {
  const data = new Map<string, unknown>();
  return { get: async (k) => structuredClone(data.get(k)), set: async (k, v) => void data.set(k, structuredClone(v)) };
}

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const CODE = { device_code: 'dev-1', user_code: 'ABCD-1234', expires_in: 900, interval: 5 };
const GRANT = { access_token: 'fake-access-1', expires_in: 28800, refresh_token: 'fake-refresh-1' };

let now: number;
let storage: KeyValueStorage;
let calls: URLSearchParams[];
let queue: Array<() => Response>;
let session: AuthSession;
const slept: number[] = [];

const fakeFetch: FetchLike = async (_url, init) => {
  calls.push(new URLSearchParams(String(init?.body)));
  const next = queue.shift();
  if (!next) throw new TypeError('offline');
  return next();
};
const sleep = async (ms: number) => {
  slept.push(ms);
  now += ms;
};

beforeEach(() => {
  now = NOW;
  storage = memory();
  calls = [];
  queue = [];
  slept.length = 0;
  session = new AuthSession(storage, 'client-1', fakeFetch, () => now);
});

async function signIn(grant: Record<string, unknown> = GRANT) {
  queue.push(() => reply(CODE), () => reply(grant));
  await session.start();
  await session.waitForApproval(sleep);
}

describe('device flow sign-in', () => {
  it('shows a code, waits for approval and stores the tokens', async () => {
    queue.push(
      () => reply(CODE),
      () => reply({ error: 'authorization_pending' }),
      () => reply(GRANT),
    );
    expect((await session.start()).userCode).toBe('ABCD-1234');
    await session.waitForApproval(sleep);
    expect(slept).toEqual([5000, 5000]);
    expect(await session.state()).toEqual({
      tokens: { accessToken: 'fake-access-1', expiresAt: NOW + 10_000 + 28_800_000, refreshToken: 'fake-refresh-1' },
    });
  });

  it('never sends a client secret', async () => {
    await signIn();
    for (const call of calls) expect(call.has('client_secret')).toBe(false);
  });

  it('slows down when GitHub asks', async () => {
    queue.push(() => reply(CODE), () => reply({ error: 'slow_down', interval: 10 }), () => reply(GRANT));
    await session.start();
    await session.waitForApproval(sleep);
    expect(slept).toEqual([5000, 10000]);
  });

  it('keeps waiting through a network failure', async () => {
    queue.push(
      () => reply(CODE),
      () => {
        throw new TypeError('offline');
      },
      () => reply(GRANT),
    );
    await session.start();
    await session.waitForApproval(sleep);
    expect((await session.state()).tokens?.accessToken).toBe('fake-access-1');
  });

  it.each([
    ['access_denied', 'cancelled'],
    ['expired_token', 'expired'],
  ])('stops on %s', async (error, text) => {
    queue.push(() => reply(CODE), () => reply({ error }));
    await session.start();
    await session.waitForApproval(sleep);
    const state = await session.state();
    expect(state.pending).toBeUndefined();
    expect(state.error).toContain(text);
  });

  it('gives up when the code runs out of time', async () => {
    queue.push(() => reply({ ...CODE, expires_in: 4 }));
    await session.start();
    await session.waitForApproval(sleep);
    expect((await session.state()).error).toContain('expired');
    expect(calls).toHaveLength(1);
  });

  it('does not sign in after the user cancelled', async () => {
    queue.push(() => reply(CODE), () => reply(GRANT));
    await session.start();
    await session.waitForApproval(async () => session.signOut());
    expect(await session.state()).toEqual({});
  });

  it('reports a refused client id', async () => {
    queue.push(() => reply({ error: 'device_flow_disabled' }, 400));
    await expect(session.start()).rejects.toThrow('device_flow_disabled');
  });
});

describe('token renewal', () => {
  it('uses the current token while it is fresh', async () => {
    await signIn();
    expect(await session.accessToken()).toBe('fake-access-1');
    expect(calls).toHaveLength(2);
  });

  it('renews once, even when asked twice, and keeps the new refresh token', async () => {
    await signIn();
    now += 28_800_000;
    queue.push(() => reply({ ...GRANT, access_token: 'fake-access-2', refresh_token: 'fake-refresh-2' }));
    expect(await Promise.all([session.accessToken(), session.accessToken()])).toEqual(['fake-access-2', 'fake-access-2']);
    expect(calls).toHaveLength(3);
    expect(calls[2]!.get('refresh_token')).toBe('fake-refresh-1');
    expect((await session.state()).tokens?.refreshToken).toBe('fake-refresh-2');
  });

  it('signs out when the refresh token is no longer accepted', async () => {
    await signIn();
    now += 28_800_000;
    queue.push(() => reply({ error: 'bad_refresh_token' }));
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignInRequiredError);
    expect((await session.state()).tokens).toBeUndefined();
  });

  it('stays signed in when renewal fails for a passing reason', async () => {
    await signIn();
    now += 28_800_000;
    await expect(session.accessToken()).rejects.toMatchObject({ kind: 'network' } as Partial<GitHubError>);
    expect((await session.state()).tokens?.refreshToken).toBe('fake-refresh-1');
  });

  it('accepts a token that never expires', async () => {
    await signIn({ access_token: 'fake-forever' });
    now += 10 ** 10;
    expect(await session.accessToken()).toBe('fake-forever');
  });

  it('asks for sign-in when there is none', async () => {
    await expect(session.accessToken()).rejects.toBeInstanceOf(SignInRequiredError);
  });
});

describe('listRepositories', () => {
  it('collects the repositories of every installation', async () => {
    const api: FetchLike = async (url) =>
      url.includes('/repositories')
        ? reply({ repositories: [{ full_name: url.includes('/7/') ? 'me/b' : 'org/a' }] })
        : reply({ installations: [{ id: 7 }, { id: 8 }] });
    expect(await listRepositories('t', api)).toEqual(['me/b', 'org/a']);
  });

  it('is empty when the app is not installed', async () => {
    expect(await listRepositories('t', async () => reply({ installations: [] }))).toEqual([]);
  });

  it('reports a rejected token', async () => {
    await expect(listRepositories('t', async () => reply({}, 401))).rejects.toMatchObject({ kind: 'auth' });
  });
});
