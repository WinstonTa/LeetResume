import type { Parsed } from './graphql';
import type { AttemptTracker } from './attempts';
import type { HintBoard } from './hints';
import { pollSubmission } from './poll';
import type { CapturedSolve, QuestionInfo, SubmissionDetails } from './types';
import { STATUS_ACCEPTED, STATUS_LABELS } from './verdict';

export interface CaptureDeps {
  fetchDetails(submissionId: string): Promise<Parsed<SubmissionDetails>>;
  fetchQuestion(slug: string): Promise<Parsed<QuestionInfo>>;
  sleep(ms: number): Promise<void>;
  /** Milliseconds. */
  now(): number;
  hints: HintBoard;
  attempts: AttemptTracker;
  /** How long to wait for the page's own verdict before polling ourselves. Default 10 s. */
  hintWaitMs?: number;
}

export type CaptureOutcome =
  | { status: 'accepted'; solve: CapturedSolve }
  | { status: 'not-accepted'; statusCode: number; label: string }
  | { status: 'timeout' }
  | { status: 'failed'; message: string };

/**
 * Turns one submission id into a captured solve (or a recorded failed attempt).
 *
 * Trust model: messages from the page are hints. Everything stored (code, language,
 * timestamp, verdict) comes from LeetCode's own submissionDetails, fetched with the
 * user's session, and the verdict that decides "accepted" is its statusCode. A page
 * script that spoofs a hint can therefore delay or trigger a lookup of a real
 * submission id, but cannot make us record a solve that did not happen.
 */
export async function captureSubmission(
  deps: CaptureDeps,
  input: { slug: string; submissionId: string },
): Promise<CaptureOutcome> {
  const hint = await deps.hints.wait(input.submissionId, deps.hintWaitMs ?? 10_000);

  const polled = await pollSubmission(input.submissionId, deps);
  if (polled.status === 'timeout') return { status: 'timeout' };
  if (polled.status === 'failed') return { status: 'failed', message: polled.message };
  const details = polled.details;

  if (details.statusCode !== STATUS_ACCEPTED) {
    const label = hint?.statusMsg ?? STATUS_LABELS[details.statusCode] ?? `Status ${details.statusCode}`;
    deps.attempts.recordFailure(input.slug, label);
    return { status: 'not-accepted', statusCode: details.statusCode, label };
  }

  const slug = details.titleSlug ?? input.slug;
  const question = await deps.fetchQuestion(slug);
  if (!question.ok) return { status: 'failed', message: `question lookup failed: ${question.reason}: ${question.message}` };

  const session = deps.attempts.complete(input.slug);
  const hasPercentile = hint?.runtimePercentile !== undefined || hint?.memoryPercentile !== undefined;

  const solve: CapturedSolve = {
    submissionId: input.submissionId,
    slug,
    questionId: question.value.questionId,
    frontendId: question.value.frontendId,
    title: question.value.title,
    difficulty: question.value.difficulty,
    tags: question.value.tags,
    isPaidOnly: question.value.isPaidOnly,
    lang: details.lang,
    code: details.code,
    submittedAt: details.timestamp,
    runtime: details.runtimeDisplay,
    memory: details.memoryDisplay,
    ...(hint?.runtimePercentile !== undefined ? { runtimePercentile: hint.runtimePercentile } : {}),
    ...(hint?.memoryPercentile !== undefined ? { memoryPercentile: hint.memoryPercentile } : {}),
    // Percentiles are only ever reported with the time they were measured.
    ...(hasPercentile ? { percentilesAt: hint?.judgedAtSec ?? Math.floor(deps.now() / 1000) } : {}),
    attempts: session.attempts,
    failedStatuses: session.failedStatuses,
    ...(session.elapsedSec !== undefined ? { elapsedSec: session.elapsedSec } : {}),
  };
  return { status: 'accepted', solve };
}
