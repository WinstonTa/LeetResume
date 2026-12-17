import { toPercentile, toTestCounts, type FinalVerdict } from './leetcode/verdict';
import type { CapturedSolve } from './leetcode/types';
import { sanitizeNotes } from './notes';
import type { Notes } from './contract/types';
import type { ProblemSummary } from './sync/engine';
import type { ConnectionResult } from './sync/settings';

/** window.postMessage channel between the MAIN-world sniffer and the isolated bridge. */
export const PAGE_CHANNEL = 'leetresume/page';

export type PageMessage =
  | { channel: typeof PAGE_CHANNEL; type: 'submitted'; slug: string; submissionId: string }
  | { channel: typeof PAGE_CHANNEL; type: 'verdict'; verdict: FinalVerdict };

/** Sent from the bridge to the background service worker. */
export type RuntimeMessage =
  | { type: 'solve-captured'; solve: CapturedSolve }
  /** The notes panel finished: `notes` absent means the author skipped or dismissed it. */
  | { type: 'notes-submit'; submissionId: string; notes?: Notes }
  /** The author is still writing: push the sync back (bounded by the store). */
  | { type: 'notes-hold'; submissionId: string }
  /** Edit the notes of a problem already in the repository; absent notes clear them. */
  | { type: 'note-edit'; slug: string; notes?: Notes }
  /** Ask the worker for the repository's problems, for the popup's notes editor. */
  | { type: 'list-problems' }
  | { type: 'sync-now' }
  /** The popup's sign-in controls. Only extension pages may send these. */
  | { type: 'sign-in' }
  | { type: 'sign-out' }
  | { type: 'list-repos' }
  | { type: 'test-connection'; repo: string; branch: string; timezone: string };

/** The background worker's answer to a runtime message. `added` is set for solve-captured. */
export type BackgroundReply =
  /** `releaseAt` (ms) is when a captured solve stops waiting for notes; `found` is false if a submit came too late. */
  | { ok: true; added?: boolean; releaseAt?: number; found?: boolean; problems?: ProblemSummary[]; repos?: string[]; connection?: ConnectionResult }
  | { ok: false; error: string };

const MAX_CODE_LENGTH = 1_000_000;
const LANG_RE = /^[a-z0-9_+#]{1,50}$/;
const optionalString = (v: unknown, max: number): string | undefined =>
  typeof v === 'string' && v.length <= max ? v : undefined;
const optionalPercentile = (v: unknown): number | undefined => toPercentile(v);

/**
 * Validates and rebuilds a captured solve received by the background worker.
 * The sender is already known to be this extension, but the content came from
 * web responses, so shape and size are checked before anything is stored.
 */
export function parseCapturedSolve(data: unknown): CapturedSolve | null {
  if (!isRecord(data)) return null;
  const d = data;
  if (typeof d.submissionId !== 'string' || !ID_RE.test(d.submissionId)) return null;
  if (typeof d.slug !== 'string' || !SLUG_RE.test(d.slug) || d.slug.length > 200) return null;
  if (typeof d.questionId !== 'string' || d.questionId.length === 0 || d.questionId.length > 20) return null;
  if (typeof d.frontendId !== 'string' || d.frontendId.length === 0 || d.frontendId.length > 40) return null;
  if (typeof d.title !== 'string' || d.title.length === 0 || d.title.length > 200) return null;
  if (d.difficulty !== 'Easy' && d.difficulty !== 'Medium' && d.difficulty !== 'Hard') return null;
  if (!Array.isArray(d.tags) || d.tags.length > 30 || !d.tags.every((t) => typeof t === 'string' && t.length > 0 && t.length <= 80)) {
    return null;
  }
  if (typeof d.isPaidOnly !== 'boolean') return null;
  if (typeof d.lang !== 'string' || !LANG_RE.test(d.lang)) return null;
  if (typeof d.code !== 'string' || d.code.length > MAX_CODE_LENGTH) return null;
  if (typeof d.submittedAt !== 'number' || !Number.isInteger(d.submittedAt) || d.submittedAt <= 0) return null;
  if (typeof d.attempts !== 'number' || !Number.isInteger(d.attempts) || d.attempts < 1) return null;
  if (
    !Array.isArray(d.failedStatuses) ||
    d.failedStatuses.length > 20 ||
    !d.failedStatuses.every((s) => typeof s === 'string' && s.length <= 100)
  ) {
    return null;
  }

  const runtimePercentile = optionalPercentile(d.runtimePercentile);
  const memoryPercentile = optionalPercentile(d.memoryPercentile);
  const hasPercentile = runtimePercentile !== undefined || memoryPercentile !== undefined;
  const percentilesAt =
    typeof d.percentilesAt === 'number' && Number.isInteger(d.percentilesAt) && d.percentilesAt > 0 ? d.percentilesAt : undefined;
  // The contract requires a measured-at time with any percentile; a solve without one cannot be stored.
  if (hasPercentile && percentilesAt === undefined) return null;
  const elapsedSec =
    typeof d.elapsedSec === 'number' && Number.isInteger(d.elapsedSec) && d.elapsedSec >= 0 ? d.elapsedSec : undefined;

  let failed: CapturedSolve['failed'];
  if (d.failed !== undefined) {
    if (!isRecord(d.failed)) return null;
    const { status, testsPassed, testsTotal } = d.failed;
    if (typeof status !== 'string' || status.length === 0 || status.length > 100) return null;
    failed = { status, ...toTestCounts(testsPassed, testsTotal) };
  }

  const notes = sanitizeNotes(d.notes);
  const runtime = optionalString(d.runtime, 40);
  const memory = optionalString(d.memory, 40);
  return {
    submissionId: d.submissionId,
    slug: d.slug,
    questionId: d.questionId,
    frontendId: d.frontendId,
    title: d.title,
    difficulty: d.difficulty,
    tags: d.tags as string[],
    isPaidOnly: d.isPaidOnly,
    lang: d.lang,
    code: d.code,
    submittedAt: d.submittedAt,
    ...(runtime !== undefined ? { runtime } : {}),
    ...(memory !== undefined ? { memory } : {}),
    ...(runtimePercentile !== undefined ? { runtimePercentile } : {}),
    ...(memoryPercentile !== undefined ? { memoryPercentile } : {}),
    ...(hasPercentile ? { percentilesAt } : {}),
    attempts: d.attempts,
    failedStatuses: d.failedStatuses as string[],
    ...(elapsedSec !== undefined ? { elapsedSec } : {}),
    ...(notes ? { notes } : {}),
    ...(failed ? { failed } : {}),
  };
}

/** Validates a message arriving at the background worker. */
export function parseRuntimeMessage(data: unknown): RuntimeMessage | null {
  if (!isRecord(data)) return null;
  if (data.type === 'sync-now') return { type: 'sync-now' };
  if (data.type === 'list-problems') return { type: 'list-problems' };
  if (data.type === 'sign-in' || data.type === 'sign-out' || data.type === 'list-repos') return { type: data.type };
  if (data.type === 'test-connection') {
    const repo = optionalString(data.repo, 200);
    const branch = optionalString(data.branch, 200);
    const timezone = optionalString(data.timezone, 100);
    return repo !== undefined && branch !== undefined && timezone !== undefined ? { type: 'test-connection', repo, branch, timezone } : null;
  }
  if (data.type === 'note-edit') {
    if (typeof data.slug !== 'string' || !SLUG_RE.test(data.slug) || data.slug.length > 200) return null;
    const notes = sanitizeNotes(data.notes);
    return { type: 'note-edit', slug: data.slug, ...(notes ? { notes } : {}) };
  }
  if (data.type === 'notes-hold') {
    return typeof data.submissionId === 'string' && ID_RE.test(data.submissionId)
      ? { type: 'notes-hold', submissionId: data.submissionId }
      : null;
  }
  if (data.type === 'notes-submit') {
    if (typeof data.submissionId !== 'string' || !ID_RE.test(data.submissionId)) return null;
    const notes = sanitizeNotes(data.notes);
    return { type: 'notes-submit', submissionId: data.submissionId, ...(notes ? { notes } : {}) };
  }
  if (data.type !== 'solve-captured') return null;
  const solve = parseCapturedSolve(data.solve);
  return solve ? { type: 'solve-captured', solve } : null;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const ID_RE = /^\d{1,15}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Validates and rebuilds a message from the page. Any script on leetcode.com can
 * post to window, so nothing here is trusted: unknown shapes return null and only
 * known, bounded fields are copied. The result is a hint, never stored data.
 */
export function parsePageMessage(data: unknown): PageMessage | null {
  if (!isRecord(data) || data.channel !== PAGE_CHANNEL) return null;

  if (data.type === 'submitted') {
    const { slug, submissionId } = data;
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 200) return null;
    if (typeof submissionId !== 'string' || !ID_RE.test(submissionId)) return null;
    return { channel: PAGE_CHANNEL, type: 'submitted', slug, submissionId };
  }

  if (data.type === 'verdict' && isRecord(data.verdict)) {
    const v = data.verdict;
    if (typeof v.submissionId !== 'string' || !ID_RE.test(v.submissionId)) return null;
    if (typeof v.statusCode !== 'number' || !Number.isInteger(v.statusCode)) return null;
    if (typeof v.statusMsg !== 'string' || v.statusMsg.length === 0 || v.statusMsg.length > 100) return null;
    if (typeof v.accepted !== 'boolean') return null;
    const judged = v.judgedAtSec;
    return {
      channel: PAGE_CHANNEL,
      type: 'verdict',
      verdict: {
        submissionId: v.submissionId,
        statusCode: v.statusCode,
        statusMsg: v.statusMsg,
        accepted: v.accepted,
        lang: typeof v.lang === 'string' && v.lang.length <= 50 ? v.lang : undefined,
        runtimePercentile: toPercentile(v.runtimePercentile),
        memoryPercentile: toPercentile(v.memoryPercentile),
        judgedAtSec: typeof judged === 'number' && Number.isFinite(judged) && judged > 0 ? Math.floor(judged) : undefined,
        ...toTestCounts(v.testsPassed, v.testsTotal),
      },
    };
  }

  return null;
}
