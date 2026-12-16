import type { LeetcodeIndex } from '../contract/types';
import { validateIndex } from '../contract/validate';
import type { CapturedSolve } from '../leetcode/types';
import { GitHubError, type GitHubClient, type TreeEntry } from './github';
import { applySolves, emptyIndex } from './index-update';
import { mergeReadme, renderReadmeBlock } from './readme';

export const INDEX_PATH = 'leetcode-index.json';
export const README_PATH = 'README.md';

export interface SyncConfig {
  /** Branch to commit to; the repository's default branch when empty. */
  branch?: string;
  /** IANA zone used when the repository has no index yet. */
  timezone: string;
}

export type SyncResult =
  | { status: 'committed'; commit: string; synced: string[]; warnings: string[] }
  | { status: 'noop'; synced: string[]; warnings: string[] };

/** The repository's leetcode-index.json exists but cannot be trusted; never overwritten. */
export class RemoteIndexError extends Error {
  constructor(detail: string) {
    super(`${INDEX_PATH} in the repository is not valid (${detail}); it was left untouched. Fix or delete it, then sync again.`);
    this.name = 'RemoteIndexError';
  }
}

const withNewline = (text: string) => (text.endsWith('\n') ? text : `${text}\n`);

const describe = (s: CapturedSolve) => `${s.frontendId}. ${s.title} (${s.difficulty}, ${s.lang})`;
const SUBJECT_MAX = 72;

/** Names the actual problems solved, so the git log reads as a record of the work. */
export function commitMessage(solves: CapturedSolve[]): string {
  if (solves.length === 1) return `solve: ${describe(solves[0]!)}`;
  const titles = solves.map((s) => s.title);
  let subject = `solve: ${titles.join(', ')}`;
  if (subject.length > SUBJECT_MAX) {
    const shown = titles.slice(0, 2).join(', ');
    subject = `solve: ${shown} and ${titles.length - 2} more`;
  }
  return `${subject}\n\n${solves.map((s) => `- ${describe(s)}`).join('\n')}`;
}

async function readIndex(client: GitHubClient, head: string, config: SyncConfig, now: number): Promise<LeetcodeIndex> {
  const text = await client.getFileText(INDEX_PATH, head);
  if (text === null) return emptyIndex(config.timezone, now);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new RemoteIndexError('not JSON');
  }
  const result = validateIndex(data);
  if (!result.ok) throw new RemoteIndexError(result.errors.slice(0, 3).join('; '));
  return result.index;
}

/**
 * Lands `solves` in the repository as ONE commit: solution files, the index and the README
 * together or not at all. Safe to call again with the same solves (idempotent by submission id),
 * and safe against concurrent pushes (re-reads and retries when the branch moved).
 */
export async function syncSolves(
  client: GitHubClient,
  config: SyncConfig,
  solves: CapturedSolve[],
  now: () => number = Date.now,
  maxAttempts = 3,
): Promise<SyncResult> {
  if (solves.length === 0) return { status: 'noop', synced: [], warnings: [] };

  const repo = await client.getRepo();
  if (!repo.canPush) throw new GitHubError('forbidden', 403, 'the token cannot push to this repository');
  const branch = config.branch?.trim() || repo.defaultBranch;

  let lastConflict: GitHubError | undefined;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const head = await resolveHead(client, branch);
    const warnings: string[] = [];
    const index = await readIndex(client, head, config, now());
    const applied = applySolves(index, solves, now());
    const synced = solves.map((s) => s.submissionId);

    if (applied.written.length === 0 && applied.duplicates.length === solves.length) {
      return { status: 'noop', synced, warnings };
    }

    const readme = mergeReadme(await client.getFileText(README_PATH, head), renderReadmeBlock(applied.index));
    if (!readme.ok) warnings.push(readme.reason);

    // One entry per path; if a language was solved twice in a batch the later code wins.
    const files = new Map<string, string>();
    for (const s of applied.written) files.set(applied.index.problems[s.slug]!.solutions[s.lang]!.path, withNewline(s.code));
    files.set(INDEX_PATH, `${JSON.stringify(applied.index, null, 2)}\n`);
    if (readme.ok) files.set(README_PATH, readme.text);

    const entries: TreeEntry[] = [];
    for (const [path, content] of files) entries.push({ path, sha: await client.createBlob(content) });

    const tree = await client.createTree(await client.getCommitTree(head), entries);
    const commit = await client.createCommit(commitMessage(solves), tree, head);
    try {
      await client.fastForward(branch, commit);
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'conflict') {
        lastConflict = error; // someone pushed meanwhile: rebuild on top of the new head
        continue;
      }
      throw error;
    }
    return { status: 'committed', commit, synced, warnings };
  }
  throw lastConflict ?? new GitHubError('conflict', 422, 'the branch kept moving; try again');
}

/** Head of `branch`, creating the repository's first commit when it is empty. */
async function resolveHead(client: GitHubClient, branch: string): Promise<string> {
  let head: string | null;
  try {
    head = await client.getBranchHead(branch);
  } catch (error) {
    if (!(error instanceof GitHubError) || error.kind !== 'empty-repo') throw error;
    await client.bootstrapEmptyRepo(branch, README_PATH, '# LeetCode Solutions\n', 'chore: initialize repository');
    head = await client.getBranchHead(branch);
  }
  if (head === null) throw new GitHubError('not-found', 404, `branch "${branch}" does not exist in the repository`);
  return head;
}
