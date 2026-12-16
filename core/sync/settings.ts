import { isValidTimeZone } from '../contract/dates';
import type { KeyValueStorage } from '../pending';
import { GitHubClient, GitHubError, type FetchLike } from './github';

export interface Settings {
  /** GitHub fine-grained personal access token with Contents: read and write on one repo. */
  token: string;
  owner: string;
  repo: string;
  /** Empty means the repository's default branch. */
  branch: string;
  /** IANA zone for dates in a brand-new index. */
  timezone: string;
  /** Set when the user signed in with GitHub: `token` is then filled in just before each use. */
  auth?: 'app';
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9._\/-]{1,200}$/;

/** Accepts `owner/repo` or a github.com URL (with or without .git). */
export function parseRepoInput(input: string): { owner: string; repo: string } | null {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/(?:www\.)?github\.com\//i, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '');
  const parts = cleaned.split('/');
  if (parts.length !== 2) return null;
  const [owner, repo] = parts as [string, string];
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..') return null;
  return { owner, repo };
}

export type SettingsInput = { token: string; repo: string; branch?: string; timezone?: string; auth?: 'app' };
export type ParsedSettings = { ok: true; settings: Settings } | { ok: false; error: string };

export function parseSettings(input: SettingsInput, fallbackTimezone: string): ParsedSettings {
  const signedIn = input.auth === 'app';
  const token = signedIn ? '' : input.token.trim();
  if (!signedIn && !token) return { ok: false, error: 'Paste a GitHub token.' };
  if (/\s/.test(token)) return { ok: false, error: 'The token must not contain spaces or line breaks.' };
  const repo = parseRepoInput(input.repo);
  if (!repo) return { ok: false, error: 'Enter the repository as owner/name, for example jane/leetcode.' };
  const branch = (input.branch ?? '').trim();
  if (branch && (!BRANCH_RE.test(branch) || branch.includes('..') || branch.startsWith('/') || branch.endsWith('/'))) {
    return { ok: false, error: 'That branch name is not valid.' };
  }
  const timezone = (input.timezone ?? '').trim() || fallbackTimezone;
  if (!isValidTimeZone(timezone)) return { ok: false, error: `Unknown timezone "${timezone}". Use a name like America/Los_Angeles.` };
  return { ok: true, settings: { token, ...repo, branch, timezone, ...(signedIn ? { auth: 'app' as const } : {}) } };
}

const KEY = 'settings';

/** Settings live in chrome.storage.local, which never leaves this device (unlike storage.sync). */
export class SettingsStore {
  constructor(private readonly storage: KeyValueStorage) {}

  async load(): Promise<Settings | null> {
    const raw = await this.storage.get(KEY);
    if (typeof raw !== 'object' || raw === null) return null;
    const r = raw as Record<string, unknown>;
    const ok = (k: string) => typeof r[k] === 'string';
    const signedIn = r.auth === 'app';
    if (!ok('owner') || !ok('repo') || !r.owner || !r.repo) return null;
    if (!signedIn && (!ok('token') || !r.token)) return null;
    return {
      token: signedIn ? '' : (r.token as string),
      ...(signedIn ? { auth: 'app' as const } : {}),
      owner: r.owner as string,
      repo: r.repo as string,
      branch: ok('branch') ? (r.branch as string) : '',
      timezone: ok('timezone') && isValidTimeZone(r.timezone as string) ? (r.timezone as string) : 'UTC',
    };
  }

  save(settings: Settings): Promise<void> {
    return this.storage.set(KEY, settings);
  }

  clear(): Promise<void> {
    return this.storage.set(KEY, null);
  }
}

/** A copy that is safe to show in the UI or put in a log: the token is masked. */
export function redact(settings: Settings): Omit<Settings, 'token'> & { token: string } {
  const t = settings.token;
  return { ...settings, token: t.length > 8 ? `${t.slice(0, 4)}…${t.slice(-2)}` : '…' };
}

export type ConnectionResult = { ok: true; message: string } | { ok: false; message: string };

/**
 * Verifies a token and repository without touching any file or branch. GitHub reports the
 * account's permissions, not the token's, so write access is proven by creating a blob that
 * nothing references.
 */
export async function testConnection(settings: Settings, doFetch?: FetchLike): Promise<ConnectionResult> {
  const client = new GitHubClient(settings.token, settings.owner, settings.repo, doFetch);
  try {
    const repo = await client.getRepo();
    if (!repo.canPush) return { ok: false, message: 'The token can read this repository but cannot write to it. Grant "Contents: Read and write".' };
    const branch = settings.branch || repo.defaultBranch;
    try {
      const head = await client.getBranchHead(branch);
      if (head === null) return { ok: false, message: `The branch "${branch}" does not exist.` };
      await client.createBlob('');
    } catch (error) {
      // An empty repository has no branches yet; the first sync creates the first commit.
      if (!(error instanceof GitHubError && error.kind === 'empty-repo')) throw error;
      return { ok: true, message: `Connected to ${settings.owner}/${settings.repo} (empty; the first sync will initialize it).` };
    }
    return { ok: true, message: `Connected to ${settings.owner}/${settings.repo} on ${branch}.` };
  } catch (error) {
    return { ok: false, message: describeError(error) };
  }
}

/** Plain-language message for a failed GitHub call. */
export function describeError(error: unknown): string {
  if (error instanceof GitHubError) {
    switch (error.kind) {
      case 'auth':
        return 'GitHub rejected the token. It may be wrong or expired.';
      case 'forbidden':
        return 'The token does not have permission for this repository. Give it "Contents: Read and write" on it.';
      case 'not-found':
        return 'Repository or branch not found. Check the name, and that the token has access to it.';
      case 'rate-limit':
        return 'GitHub rate limit reached; will retry automatically.';
      case 'network':
        return 'Could not reach GitHub; will retry automatically.';
      case 'server':
        return 'GitHub had a problem; will retry automatically.';
      case 'conflict':
        return 'The branch was changing too quickly; will retry automatically.';
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}
