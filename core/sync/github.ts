// Minimal GitHub REST client: just the calls needed to land one atomic commit.
// `fetch` is injected so tests can run against an in-memory fake of the API.

export type GitHubErrorKind =
  | 'auth' // 401: bad or expired token
  | 'forbidden' // 403 without a rate limit: token lacks access
  | 'rate-limit' // 403/429 with a rate limit
  | 'not-found' // 404: repo or branch missing (or token cannot see it)
  | 'empty-repo' // 409: the repository has no commits
  | 'conflict' // 422: ref update was not a fast-forward
  | 'validation' // other 422
  | 'server' // 5xx
  | 'network' // fetch itself failed
  | 'unexpected';

export class GitHubError extends Error {
  constructor(
    readonly kind: GitHubErrorKind,
    readonly status: number,
    message: string,
    /** Seconds to wait before retrying, when GitHub said so. */
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'GitHubError';
  }

  /** Worth trying again later without the user doing anything. */
  get transient(): boolean {
    return this.kind === 'rate-limit' || this.kind === 'server' || this.kind === 'network' || this.kind === 'conflict';
  }
}

export interface RepoInfo {
  defaultBranch: string;
  canPush: boolean;
}

export interface TreeEntry {
  path: string;
  /** Blob sha. */
  sha: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const API = 'https://api.github.com';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.length > 0 ? v : undefined);

export class GitHubClient {
  private readonly base: string;

  constructor(
    private readonly token: string,
    owner: string,
    repo: string,
    private readonly doFetch: FetchLike = (input, init) => fetch(input, init),
  ) {
    this.base = `${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
  }

  private async request(method: string, path: string, body?: unknown, accept = 'application/vnd.github+json'): Promise<Response> {
    let res: Response;
    try {
      res = await this.doFetch(`${this.base}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: accept,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (error) {
      throw new GitHubError('network', 0, `network error: ${error instanceof Error ? error.message : String(error)}`);
    }
    return res;
  }

  /** Turns a non-2xx response into a GitHubError. Never includes the token or request body. */
  private async fail(res: Response, what: string): Promise<never> {
    let detail = '';
    try {
      const data: unknown = await res.json();
      if (isRecord(data)) detail = str(data.message) ?? '';
    } catch {
      /* body was not JSON */
    }
    const message = `${what}: ${res.status}${detail ? ` ${detail}` : ''}`;
    const remaining = res.headers.get('x-ratelimit-remaining');
    const retryAfter = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    const waitFor = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : Number.isFinite(reset) && reset > 0 ? Math.max(0, reset - Math.floor(Date.now() / 1000)) : undefined;

    if (res.status === 401) throw new GitHubError('auth', 401, message);
    if (res.status === 429 || (res.status === 403 && (remaining === '0' || /rate limit/i.test(detail)))) throw new GitHubError('rate-limit', res.status, message, waitFor);
    if (res.status === 403) throw new GitHubError('forbidden', 403, message);
    if (res.status === 404) throw new GitHubError('not-found', 404, message);
    if (res.status === 409 && /empty/i.test(detail)) throw new GitHubError('empty-repo', 409, message);
    if (res.status === 422) {
      throw new GitHubError(/fast.?forward|not a fast/i.test(detail) ? 'conflict' : 'validation', 422, message);
    }
    if (res.status >= 500) throw new GitHubError('server', res.status, message);
    throw new GitHubError('unexpected', res.status, message);
  }

  private async json(res: Response, what: string): Promise<Record<string, unknown>> {
    if (!res.ok) return this.fail(res, what);
    let data: unknown;
    try {
      data = await res.json();
    } catch {
      throw new GitHubError('unexpected', res.status, `${what}: response was not JSON`);
    }
    if (!isRecord(data)) throw new GitHubError('unexpected', res.status, `${what}: unexpected response shape`);
    return data;
  }

  async getRepo(): Promise<RepoInfo> {
    const data = await this.json(await this.request('GET', ''), 'read repository');
    const branch = str(data.default_branch);
    if (!branch) throw new GitHubError('unexpected', 200, 'read repository: no default branch');
    const perms = isRecord(data.permissions) ? data.permissions : {};
    return { defaultBranch: branch, canPush: perms.push === true };
  }

  /** Head commit sha of `branch`, or null when the branch does not exist yet. */
  async getBranchHead(branch: string): Promise<string | null> {
    const res = await this.request('GET', `/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`);
    if (res.status === 404) return null;
    const data = await this.json(res, 'read branch');
    const sha = isRecord(data.object) ? str(data.object.sha) : undefined;
    if (!sha) throw new GitHubError('unexpected', 200, 'read branch: no sha');
    return sha;
  }

  async getCommitTree(commitSha: string): Promise<string> {
    const data = await this.json(await this.request('GET', `/git/commits/${commitSha}`), 'read commit');
    const tree = isRecord(data.tree) ? str(data.tree.sha) : undefined;
    if (!tree) throw new GitHubError('unexpected', 200, 'read commit: no tree');
    return tree;
  }

  /**
   * File text at `ref`, or null if absent. Uses the raw media type so large files are
   * returned as-is (no Base64, no 1 MB limit).
   */
  async getFileText(path: string, ref: string): Promise<string | null> {
    const res = await this.request('GET', `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`, undefined, 'application/vnd.github.raw+json');
    if (res.status === 404) return null;
    if (!res.ok) return this.fail(res, `read ${path}`);
    return res.text();
  }

  async createBlob(content: string): Promise<string> {
    const data = await this.json(await this.request('POST', '/git/blobs', { content, encoding: 'utf-8' }), 'create blob');
    const sha = str(data.sha);
    if (!sha) throw new GitHubError('unexpected', 201, 'create blob: no sha');
    return sha;
  }

  async createTree(baseTree: string, entries: TreeEntry[]): Promise<string> {
    const tree = entries.map((e) => ({ path: e.path, mode: '100644', type: 'blob', sha: e.sha }));
    const data = await this.json(await this.request('POST', '/git/trees', { base_tree: baseTree, tree }), 'create tree');
    const sha = str(data.sha);
    if (!sha) throw new GitHubError('unexpected', 201, 'create tree: no sha');
    return sha;
  }

  async createCommit(message: string, tree: string, parent: string): Promise<string> {
    const data = await this.json(await this.request('POST', '/git/commits', { message, tree, parents: [parent] }), 'create commit');
    const sha = str(data.sha);
    if (!sha) throw new GitHubError('unexpected', 201, 'create commit: no sha');
    return sha;
  }

  /** Moves the branch forward. Not forced: a concurrent push makes this a `conflict` error. */
  async fastForward(branch: string, sha: string): Promise<void> {
    const res = await this.request('PATCH', `/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, { sha, force: false });
    await this.json(res, 'update branch');
  }

  /** Creates the very first commit of an empty repository (Git Data calls cannot). */
  async bootstrapEmptyRepo(branch: string, path: string, content: string, message: string): Promise<void> {
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(content)));
    const res = await this.request('PUT', `/contents/${path.split('/').map(encodeURIComponent).join('/')}`, { message, content: encoded, branch });
    await this.json(res, 'create first commit');
  }
}
