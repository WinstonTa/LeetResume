import { isValidTimeZone, localDate } from '../contract/dates';
import { attemptPath, solutionPath } from '../contract/paths';
import { mergeNotes } from '../notes';
import type { ActivityEntry, LeetcodeIndex, Notes, Problem, Solution } from '../contract/types';
import { validateIndex } from '../contract/validate';
import type { CapturedSolve } from '../leetcode/types';
import type { NoteEdit } from '../note-edits';

/** Thrown when applying solves would produce an index that breaks the contract. */
export class InvalidIndexError extends Error {
  constructor(readonly errors: string[]) {
    super(`index would be invalid: ${errors.join('; ')}`);
    this.name = 'InvalidIndexError';
  }
}

export function emptyIndex(timezone: string, nowMs: number): LeetcodeIndex {
  return {
    version: 1,
    timezone: isValidTimeZone(timezone) ? timezone : 'UTC',
    updatedAt: new Date(nowMs).toISOString(),
    problems: {},
    activity: [],
  };
}

export interface ApplyResult {
  index: LeetcodeIndex;
  /** Solves whose code file must be written (a newer solve of the same language wins, so not always all). */
  written: CapturedSolve[];
  /** Solves new to the index; each keeps its own copy of the code. */
  recorded: CapturedSolve[];
  /** Submission ids already recorded in the index; applying them again changes nothing. */
  duplicates: string[];
}

/**
 * Pure: returns a new index with `solves` applied. Idempotent by submission id, and a
 * re-solve appends to the activity log instead of rewriting history. Throws
 * InvalidIndexError rather than ever returning an index that breaks the contract.
 */
export function applySolves(base: LeetcodeIndex, solves: CapturedSolve[], nowMs: number): ApplyResult {
  const index: LeetcodeIndex = structuredClone(base);
  const known = new Set(index.activity.map((a) => a.submissionId));
  const written: CapturedSolve[] = [];
  const recorded: CapturedSolve[] = [];
  const duplicates: string[] = [];

  for (const solve of [...solves].sort((a, b) => a.submittedAt - b.submittedAt)) {
    if (known.has(solve.submissionId)) {
      duplicates.push(solve.submissionId);
      continue;
    }
    known.add(solve.submissionId);

    const existing = index.problems[solve.slug];
    const previous = existing?.solutions[solve.lang];
    const problem: Problem = existing
      ? { ...existing, frontendId: solve.frontendId, questionId: solve.questionId, title: solve.title, difficulty: solve.difficulty, tags: solve.tags }
      : {
          frontendId: solve.frontendId,
          questionId: solve.questionId,
          title: solve.title,
          difficulty: solve.difficulty,
          tags: solve.tags,
          featured: false,
          solutions: {},
        };

    // An older submission arriving late must not replace a newer solution file.
    if (!previous || solve.submittedAt >= previous.submittedAt) {
      problem.solutions[solve.lang] = toSolution(solve);
      written.push(solve);
    }
    if (solve.notes) problem.notes = mergeNotes(problem.notes, solve.notes, nowMs);
    index.problems[solve.slug] = problem;

    const entry: ActivityEntry = {
      slug: solve.slug,
      date: localDate(solve.submittedAt, index.timezone),
      at: solve.submittedAt,
      lang: solve.lang,
      submissionId: solve.submissionId,
      attempts: solve.attempts,
      ...(solve.failedStatuses.length ? { failedStatuses: solve.failedStatuses } : {}),
      ...(solve.elapsedSec !== undefined ? { elapsedSec: solve.elapsedSec } : {}),
      path: attemptPath(solve.frontendId, solve.slug, solve.lang, solve.submissionId),
      ...(solve.runtime !== undefined ? { runtime: solve.runtime } : {}),
      ...(solve.memory !== undefined ? { memory: solve.memory } : {}),
      // Only what was written this time, not what earlier attempts left on the problem.
      ...(solve.notes ? { notes: mergeNotes(undefined, solve.notes, nowMs) } : {}),
    };
    recorded.push(solve);
    index.activity.push(entry);
  }

  index.activity.sort((a, b) => a.at - b.at); // stable, so equal timestamps keep arrival order
  index.updatedAt = new Date(nowMs).toISOString();

  const check = validateIndex(index);
  if (!check.ok) throw new InvalidIndexError(check.errors);
  return { index, written, recorded, duplicates };
}

export interface NoteEditResult {
  index: LeetcodeIndex;
  /** Slugs whose notes actually changed. */
  changed: string[];
  /** Edits that were consumed: changed, or already identical. */
  applied: NoteEdit[];
  /** Slugs the index does not contain; these edits cannot be applied. */
  missing: string[];
}

const withoutStamp = (n: Notes | undefined) => JSON.stringify(n ? { ...n, updatedAt: undefined } : null);

/**
 * Pure: applies note edits to existing problems. An edit replaces the author's text fields
 * (a blank field removes it) but keeps `approaches`, which the popup form cannot edit and
 * which may have been written by hand in the repository.
 */
export function applyNoteEdits(base: LeetcodeIndex, edits: NoteEdit[], nowMs: number): NoteEditResult {
  const index: LeetcodeIndex = structuredClone(base);
  const changed: string[] = [];
  const applied: NoteEdit[] = [];
  const missing: string[] = [];

  for (const edit of edits) {
    const problem = index.problems[edit.slug];
    if (!problem) {
      missing.push(edit.slug);
      continue;
    }
    const before = problem.notes;
    const approaches = before?.approaches;
    const next: Notes | undefined =
      edit.notes || approaches ? { ...(edit.notes ?? {}), ...(approaches ? { approaches } : {}) } : undefined;

    if (withoutStamp(before) !== withoutStamp(next)) {
      if (next) problem.notes = { ...next, updatedAt: new Date(nowMs).toISOString() };
      else delete problem.notes;
      // The popup edits the write-up as it stands, which belongs to the latest attempt.
      const latest = index.activity.findLast((a) => a.slug === edit.slug);
      if (latest) {
        if (problem.notes) latest.notes = structuredClone(problem.notes);
        else delete latest.notes;
      }
      changed.push(edit.slug);
    }
    applied.push(edit);
  }

  if (changed.length) index.updatedAt = new Date(nowMs).toISOString();
  const check = validateIndex(index);
  if (!check.ok) throw new InvalidIndexError(check.errors);
  return { index, changed, applied, missing };
}

function toSolution(solve: CapturedSolve): Solution {
  return {
    path: solutionPath(solve.frontendId, solve.slug, solve.lang),
    submittedAt: solve.submittedAt,
    submissionId: solve.submissionId,
    ...(solve.runtime !== undefined ? { runtime: solve.runtime } : {}),
    ...(solve.memory !== undefined ? { memory: solve.memory } : {}),
    ...(solve.runtimePercentile !== undefined ? { runtimePercentile: solve.runtimePercentile } : {}),
    ...(solve.memoryPercentile !== undefined ? { memoryPercentile: solve.memoryPercentile } : {}),
    ...(solve.percentilesAt !== undefined ? { percentilesAt: solve.percentilesAt } : {}),
  };
}
