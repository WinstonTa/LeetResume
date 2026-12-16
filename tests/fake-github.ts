// In-memory stand-in for the slice of the GitHub REST API the extension uses.
// It models the behaviours that bite in real life: empty repositories, fast-forward-only
// ref updates, token checks, rate limits and server errors.
import type { FetchLike } from '../core/sync/github';

interface Commit {
  tree: string;
  parents: string[];
  message: string;
}

export interface FakeRequest {
  method: string;
  path: string;
  body?: unknown;
  accept: string;
}

export class FakeGitHub {
  readonly token = 'ghp_test_token';
  defaultBranch = 'main';
  canPush = true;
  readonly requests: FakeRequest[] = [];

  private seq = 0;
  private blobs = new Map<string, string>();
  private trees = new Map<string, Map<string, string>>(); // tree sha -> path -> blob sha
  private commits = new Map<string, Commit>();
  private branches = new Map<string, string>();

  /** Responses to inject, consumed in order, for the next matching requests. */
  private failures: Array<{ match: (r: FakeRequest) => boolean; respond: () => Response }> = [];
  /** Runs just before a ref update is evaluated; use it to simulate a concurrent push. */
  beforeRefUpdate?: (fake: FakeGitHub) => void;

  constructor(private readonly owner = 'me', private readonly repo = 'leetcode') {}

  private id(prefix: string): string {
    return `${prefix}${(++this.seq).toString(16).padStart(8, '0')}`;
  }

  // ---- test helpers -----------------------------------------------------

  /** Seeds a commit on `branch` with the given files. */
  seed(files: Record<string, string>, branch = this.defaultBranch, message = 'seed'): string {
    const parent = this.branches.get(branch);
    const base = parent ? new Map(this.trees.get(this.commits.get(parent)!.tree)!) : new Map<string, string>();
    for (const [path, content] of Object.entries(files)) {
      const blob = this.id('b');
      this.blobs.set(blob, content);
      base.set(path, blob);
    }
    const tree = this.id('t');
    this.trees.set(tree, base);
    const sha = this.id('c');
    this.commits.set(sha, { tree, parents: parent ? [parent] : [], message });
    this.branches.set(branch, sha);
    return sha;
  }

  /** File content at a branch name or a commit sha, like the real `?ref=` parameter. */
  file(path: string, ref = this.defaultBranch): string | undefined {
    const head = this.branches.get(ref) ?? (this.commits.has(ref) ? ref : undefined);
    if (!head) return undefined;
    const blob = this.trees.get(this.commits.get(head)!.tree)!.get(path);
    return blob ? this.blobs.get(blob) : undefined;
  }

  paths(branch = this.defaultBranch): string[] {
    const head = this.branches.get(branch);
    return head ? [...this.trees.get(this.commits.get(head)!.tree)!.keys()].sort() : [];
  }

  head(branch = this.defaultBranch): string | undefined {
    return this.branches.get(branch);
  }

  commitCount(branch = this.defaultBranch): number {
    let n = 0;
    for (let c = this.branches.get(branch); c; c = this.commits.get(c)!.parents[0]) n++;
    return n;
  }

  message(sha: string): string | undefined {
    return this.commits.get(sha)?.message;
  }

  /** Make the next request(s) matching `match` fail with `respond()`. */
  failNext(match: (r: FakeRequest) => boolean, respond: () => Response, times = 1): void {
    for (let i = 0; i < times; i++) this.failures.push({ match, respond });
  }

  writes(): FakeRequest[] {
    return this.requests.filter((r) => r.method !== 'GET');
  }

  // ---- the fetch implementation ----------------------------------------

  readonly fetch: FetchLike = async (input, init) => {
    const url = new URL(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const headers = new Headers(init?.headers);
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    const prefix = `/repos/${this.owner}/${this.repo}`;
    const req: FakeRequest = { method, path: url.pathname.slice(prefix.length) + url.search, body, accept: headers.get('accept') ?? '' };
    this.requests.push(req);

    if (!url.pathname.startsWith(prefix)) return json(404, { message: 'Not Found' });
    if (headers.get('authorization') !== `Bearer ${this.token}`) return json(401, { message: 'Bad credentials' });

    const idx = this.failures.findIndex((f) => f.match(req));
    if (idx >= 0) return this.failures.splice(idx, 1)[0]!.respond();

    return this.route(req, body);
  };

  private route(req: FakeRequest, body: unknown): Response {
    const path = req.path.split('?')[0]!;
    const b = (body ?? {}) as Record<string, unknown>;
    let m: RegExpExecArray | null;

    if (req.method === 'GET' && path === '') {
      return json(200, { default_branch: this.defaultBranch, permissions: { push: this.canPush } });
    }
    if (req.method === 'GET' && (m = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
      if (this.branches.size === 0) return json(409, { message: 'Git Repository is empty.' });
      const sha = this.branches.get(decodeURIComponent(m[1]!));
      return sha ? json(200, { ref: `refs/heads/${m[1]}`, object: { sha } }) : json(404, { message: 'Not Found' });
    }
    if (req.method === 'GET' && (m = /^\/git\/commits\/(.+)$/.exec(path))) {
      const c = this.commits.get(m[1]!);
      return c ? json(200, { sha: m[1], tree: { sha: c.tree } }) : json(404, { message: 'Not Found' });
    }
    if (req.method === 'GET' && (m = /^\/contents\/(.+)$/.exec(path))) {
      const ref = new URL(`http://x${req.path}`).searchParams.get('ref') ?? this.defaultBranch;
      const text = this.file(decodeURIComponent(m[1]!), ref);
      if (text === undefined) return json(404, { message: 'Not Found' });
      return req.accept.includes('raw') ? new Response(text, { status: 200 }) : json(200, { content: btoa(text), encoding: 'base64' });
    }
    if (req.method === 'POST' && path === '/git/blobs') {
      if (this.branches.size === 0) return json(409, { message: 'Git Repository is empty.' });
      const sha = this.id('b');
      this.blobs.set(sha, String(b.content));
      return json(201, { sha });
    }
    if (req.method === 'POST' && path === '/git/trees') {
      const base = this.trees.get(String(b.base_tree));
      if (!base) return json(422, { message: 'base tree not found' });
      const next = new Map(base);
      for (const e of b.tree as Array<{ path: string; sha: string }>) {
        if (!this.blobs.has(e.sha)) return json(422, { message: `blob ${e.sha} not found` });
        next.set(e.path, e.sha);
      }
      const sha = this.id('t');
      this.trees.set(sha, next);
      return json(201, { sha });
    }
    if (req.method === 'POST' && path === '/git/commits') {
      const parents = b.parents as string[];
      if (!this.trees.has(String(b.tree)) || parents.some((p) => !this.commits.has(p))) return json(422, { message: 'invalid commit' });
      const sha = this.id('c');
      this.commits.set(sha, { tree: String(b.tree), parents, message: String(b.message) });
      return json(201, { sha });
    }
    if (req.method === 'PATCH' && (m = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
      this.beforeRefUpdate?.(this);
      const branch = decodeURIComponent(m[1]!);
      const current = this.branches.get(branch);
      if (!current) return json(422, { message: 'Reference does not exist' });
      if (!this.isAncestor(current, String(b.sha))) return json(422, { message: 'Update is not a fast forward' });
      this.branches.set(branch, String(b.sha));
      return json(200, { object: { sha: b.sha } });
    }
    if (req.method === 'PUT' && (m = /^\/contents\/(.+)$/.exec(path))) {
      const content = new TextDecoder().decode(Uint8Array.from(atob(String(b.content)), (c) => c.charCodeAt(0)));
      this.seed({ [decodeURIComponent(m[1]!)]: content }, String(b.branch ?? this.defaultBranch), String(b.message));
      return json(201, { commit: { sha: this.head(String(b.branch ?? this.defaultBranch)) } });
    }
    return json(404, { message: `Unhandled by fake: ${req.method} ${path}` });
  }

  private isAncestor(ancestor: string, descendant: string): boolean {
    for (let c: string | undefined = descendant; c; c = this.commits.get(c)?.parents[0]) if (c === ancestor) return true;
    return false;
  }
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

export const rateLimited = () => json(403, { message: 'API rate limit exceeded' }, { 'x-ratelimit-remaining': '0', 'retry-after': '30' });
export const serverError = () => json(502, { message: 'Bad Gateway' });
export const jsonResponse = json;
