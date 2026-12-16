// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '../core/auth/session';
import type { BackgroundReply, RuntimeMessage } from '../core/messages';
import { initSignIn, type SignInDeps } from '../entrypoints/popup/sign-in';

const html = readFileSync(path.join(__dirname, '../entrypoints/popup/index.html'), 'utf8');
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

let state: AuthState;
let repos: string[];
let sent: string[];
let granted: boolean;
let deps: SignInDeps;
const PENDING = { deviceCode: 'd', userCode: 'ABCD-1234', expiresAt: 0, intervalSec: 5 };

beforeEach(() => {
  document.body.innerHTML = /<body>([\s\S]*)<\/body>/.exec(html)![1]!.replace(/<script[\s\S]*?<\/script>/g, '');
  [state, repos, sent, granted] = [{}, [], [], true];
  deps = {
    available: true,
    installUrl: 'https://github.com/apps/x/installations/new',
    state: async () => state,
    requestPermission: async () => granted,
    send: async (message: RuntimeMessage): Promise<BackgroundReply> => {
      sent.push(message.type);
      if (message.type === 'sign-in') state = { pending: PENDING };
      if (message.type === 'sign-out') state = {};
      return { ok: true, repos };
    },
    copy: vi.fn(async () => {}),
    openVerification: vi.fn(),
  };
});

describe('sign-in controls', () => {
  it('offers only the token until an app is configured', async () => {
    await initSignIn({ ...deps, available: false }).render();
    expect(el('signin').hidden).toBe(true);
    expect(el<HTMLDetailsElement>('token-section').open).toBe(true);
  });

  it('folds the token away and shows the code after signing in', async () => {
    await initSignIn(deps).render();
    expect(el<HTMLDetailsElement>('token-section').open).toBe(false);
    el('sign-in').click();
    await flush();
    expect(el('code-view').hidden).toBe(false);
    expect(el('user-code').textContent).toBe('ABCD-1234');
    el('copy-code').click();
    expect(deps.copy).toHaveBeenCalledWith('ABCD-1234');
  });

  it('asks GitHub for nothing when the permission is refused', async () => {
    granted = false;
    await initSignIn(deps).render();
    el('sign-in').click();
    await flush();
    expect(sent).toEqual([]);
    expect(el('signin-message').textContent).toContain('permission');
  });

  it('says so when the permission prompt cannot be shown', async () => {
    deps.requestPermission = async () => {
      throw new Error('This function must be called during a user gesture');
    };
    await initSignIn(deps).render();
    el('sign-in').click();
    await flush();
    expect(el('signin-message').textContent).toContain('permission');
    expect(sent).toEqual([]);
  });

  it('fills in the only repository once signed in', async () => {
    state = { tokens: { accessToken: 'fake' } };
    repos = ['me/leetcode'];
    await initSignIn(deps).render();
    expect(el<HTMLInputElement>('repo').value).toBe('me/leetcode');
    expect(el('signed-in').hidden).toBe(false);
  });

  it('points to installation when no repository is available', async () => {
    state = { tokens: { accessToken: 'fake' } };
    await initSignIn(deps).render();
    expect(el('signin-message').textContent).toContain('choose a repository');
  });

  it('shows why a sign-in ended', async () => {
    state = { error: 'The code expired.' };
    await initSignIn(deps).render();
    expect(el('signin-message').textContent).toBe('The code expired.');
    expect(el('signed-out').hidden).toBe(false);
  });
});
