import type { LeetcodeIndex, Notes } from '../contract/types';
import { validateIndex } from '../contract/validate';
import type { CapturedSolve } from '../leetcode/types';
import { GitHubError, type GitHubClient, type TreeEntry } from './github';
import type { NoteEdit } from '../note-edits';
import { applyNoteEdits, applySolves, emptyIndex } from './index-update';
import { problemDir } from '../contract/paths';
import { numberedAttempts, renderAttemptLog } from './attempt-log';
import { mergeReadme, README_END, README_START, renderReadmeBlock } from './readme';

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
export function commitMessage(solves: CapturedSolve[], index?: LeetcodeIndex): string {
  const numberOf = (s: CapturedSolve) =>
    index ? (numberedAttempts(index, s.slug).find((a) => a.submissionId === s.submissionId)?.number ?? 1) : 1;
  const line = (s: CapturedSolve) => {
    const n = numberOf(s);
    if (s.failed) return `attempt #${n}: ${s.frontendId}. ${s.title} (${s.failed.status}, ${s.lang})`;
    return n > 1 ? `${describe(s)}, attempt #${n}` : describe(s);
  };
  if (solves.length === 1) return solves[0]!.failed ? line(solves[0]!) : `solve: ${line(solves[0]!)}`;

  const solved = solves.filter((s) => !s.failed);
  const prefix = solved.length ? 'solve' : 'attempt';
  const titles = [...new Set((solved.length ? solved : solves).map((s) => s.title))];
  let subject = `${prefix}: ${titles.join(', ')}`;
  if (subject.length > SUBJECT_MAX && titles.length > 2) {
    subject = `${prefix}: ${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
  }
  return `${subject}\n\n${solves.map((s) => `- ${line(s)}`).join('\n')}`;
}

export async function readIndex(client: GitHubClient, head: string, config: SyncConfig, now: number): Promise<LeetcodeIndex> {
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
 * Lands `solves` in the repository as ONE commit: solution and attempt files, the index and the README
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
    // Every attempt also keeps its own copy, which no later solve replaces.
    const attemptPaths = new Map(
      [...applied.index.activity, ...(applied.index.failedAttempts ?? [])].map((a) => [a.submissionId, a.path]),
    );
    for (const s of applied.recorded) files.set(attemptPaths.get(s.submissionId)!, withNewline(s.code));
    files.set(INDEX_PATH, `${JSON.stringify(applied.index, null, 2)}\n`);
    if (readme.ok) files.set(README_PATH, readme.text);
    // A problem with saved misses keeps a numbered history in its folder.
    const missed = new Set((applied.index.failedAttempts ?? []).map((a) => a.slug));
    for (const s of new Map(applied.recorded.filter((r) => missed.has(r.slug)).map((r) => [r.slug, r])).values()) {
      const path = `${problemDir(s.frontendId, s.slug)}/README.md`;
      const block = [README_START, renderAttemptLog(applied.index, s.slug, s.frontendId), README_END].join('\n');
      const existing = await client.getFileText(path, head);
      const merged =
        existing === null ? { ok: true as const, text: `# ${s.frontendId}. ${s.title}\n\n${block}\n` } : mergeReadme(existing, block);
      if (merged.ok) files.set(path, merged.text);
      else warnings.push(`${path}: ${merged.reason}`);
    }

    const entries: TreeEntry[] = [];
    const blobs = new Map<string, string>(); // the latest solution and its attempt copy share one
    for (const [path, content] of files) {
      const sha = blobs.get(content) ?? (await client.createBlob(content));
      blobs.set(content, sha);
      entries.push({ path, sha });
    }

    const tree = await client.createTree(await client.getCommitTree(head), entries);
    const commit = await client.createCommit(commitMessage(applied.recorded.length ? applied.recorded : solves, applied.index), tree, head);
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

export type NoteSyncResult =
  | { status: 'committed'; commit: string; applied: NoteEdit[]; missing: string[] }
  | { status: 'noop'; applied: NoteEdit[]; missing: string[] };

/** Subject line for a notes-only commit, naming the problems whose write-ups changed. */
export function notesCommitMessage(titles: string[]): string {
  let subject = `notes: ${titles.join(', ')}`;
  if (subject.length > SUBJECT_MAX) subject = `notes: ${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`;
  return subject;
}

/**
 * Lands note edits in the repository as one commit that touches only the index. Edits for
 * problems the repository does not have are reported in `missing`, never silently dropped.
 */
export async function syncNoteEdits(
  client: GitHubClient,
  config: SyncConfig,
  edits: NoteEdit[],
  now: () => number = Date.now,
  maxAttempts = 3,
): Promise<NoteSyncResult> {
  if (edits.length === 0) return { status: 'noop', applied: [], missing: [] };

  const repo = await client.getRepo();
  if (!repo.canPush) throw new GitHubError('forbidden', 403, 'the token cannot push to this repository');
  const branch = config.branch?.trim() || repo.defaultBranch;

  let lastConflict: GitHubError | undefined;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const head = await resolveHead(client, branch);
    const index = await readIndex(client, head, config, now());
    const result = applyNoteEdits(index, edits, now());
    if (result.changed.length === 0) return { status: 'noop', applied: result.applied, missing: result.missing };

    const blob = await client.createBlob(`${JSON.stringify(result.index, null, 2)}\n`);
    const tree = await client.createTree(await client.getCommitTree(head), [{ path: INDEX_PATH, sha: blob }]);
    const titles = result.changed.map((slug) => result.index.problems[slug]!.title);
    const commit = await client.createCommit(notesCommitMessage(titles), tree, head);
    try {
      await client.fastForward(branch, commit);
    } catch (error) {
      if (error instanceof GitHubError && error.kind === 'conflict') {
        lastConflict = error;
        continue;
      }
      throw error;
    }
    return { status: 'committed', commit, applied: result.applied, missing: result.missing };
  }
  throw lastConflict ?? new GitHubError('conflict', 422, 'the branch kept moving; try again');
}

/** What the popup needs to list and edit synced problems. */
export interface ProblemSummary {
  slug: string;
  frontendId: string;
  title: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  notes?: Notes;
  /** Unix seconds of the latest activity on this problem; used to sort. */
  lastAt: number;
}

/** Reads the repository's current index and summarizes its problems, most recently solved first. */
export async function listProblems(client: GitHubClient, config: SyncConfig, now: () => number = Date.now): Promise<ProblemSummary[]> {
  const repo = await client.getRepo();
  const branch = config.branch?.trim() || repo.defaultBranch;
  let head: string | null;
  try {
    head = await client.getBranchHead(branch);
  } catch (error) {
    if (error instanceof GitHubError && error.kind === 'empty-repo') return [];
    throw error;
  }
  if (head === null) return [];
  const index = await readIndex(client, head, config, now());
  const lastAt = new Map<string, number>();
  for (const a of index.activity) lastAt.set(a.slug, Math.max(lastAt.get(a.slug) ?? 0, a.at));
  return Object.entries(index.problems)
    .map(([slug, p]) => ({
      slug,
      frontendId: p.frontendId,
      title: p.title,
      difficulty: p.difficulty,
      ...(p.notes ? { notes: p.notes } : {}),
      lastAt: lastAt.get(slug) ?? 0,
    }))
    .sort((a, b) => b.lastAt - a.lastAt);
}
