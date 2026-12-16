// The repositories the signed-in user has allowed the GitHub App to use.
import { GitHubError, type FetchLike } from '../sync/github';

const MAX_PAGES = 5;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

async function pages(token: string, path: string, key: string, doFetch: FetchLike): Promise<Record<string, unknown>[]> {
  const out: Record<string, unknown>[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    let res: Response;
    try {
      res = await doFetch(`https://api.github.com${path}?per_page=100&page=${page}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
      });
    } catch (error) {
      throw new GitHubError('network', 0, `network error: ${error instanceof Error ? error.message : String(error)}`);
    }
    if (!res.ok) {
      const kind = res.status === 401 ? 'auth' : res.status === 403 ? 'forbidden' : res.status >= 500 ? 'server' : 'unexpected';
      throw new GitHubError(kind, res.status, `list repositories: ${res.status}`);
    }
    const data: unknown = await res.json();
    const items = isRecord(data) && Array.isArray(data[key]) ? (data[key] as unknown[]).filter(isRecord) : [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

/** `owner/name` of every repository available, sorted. Empty means the app is not installed. */
export async function listRepositories(token: string, doFetch: FetchLike = (input, init) => fetch(input, init)): Promise<string[]> {
  const names = new Set<string>();
  for (const installation of await pages(token, '/user/installations', 'installations', doFetch)) {
    if (typeof installation.id !== 'number') continue;
    for (const repo of await pages(token, `/user/installations/${installation.id}/repositories`, 'repositories', doFetch)) {
      if (typeof repo.full_name === 'string') names.add(repo.full_name);
    }
  }
  return [...names].sort((a, b) => a.localeCompare(b));
}
