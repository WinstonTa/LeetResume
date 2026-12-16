// GraphQL queries (verified against live LeetCode on 2026-12-15) and tolerant
// parsers for their responses.
import type { Difficulty } from '../contract/types';
import type { QuestionInfo, SubmissionDetails } from './types';

export const SUBMISSION_DETAILS_QUERY = `
query submissionDetails($submissionId: Int!) {
  submissionDetails(submissionId: $submissionId) {
    code
    timestamp
    statusCode
    runtimeDisplay
    memoryDisplay
    lang { name verboseName }
    question { questionId titleSlug }
  }
}`;

export const QUESTION_QUERY = `
query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId
    questionFrontendId
    title
    titleSlug
    difficulty
    isPaidOnly
    topicTags { name slug }
  }
}`;

/** statusCode LeetCode reports while a submission is still being judged. */
export const PENDING_STATUS_CODE = 16;

export type Parsed<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'graphql-error' | 'not-ready' | 'malformed'; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const bad = (reason: 'graphql-error' | 'not-ready' | 'malformed', message: string): Parsed<never> => ({
  ok: false,
  reason,
  message,
});

function graphqlErrors(json: Record<string, unknown>): string | null {
  const errors = json.errors;
  if (!Array.isArray(errors) || errors.length === 0) return null;
  return errors.map((e) => (isRecord(e) && typeof e.message === 'string' ? e.message : 'unknown error')).join('; ');
}

/** Unix seconds. LeetCode sends seconds today; a millisecond value is converted rather than trusted blindly. */
function toSeconds(ts: number): number {
  return ts > 1e11 ? Math.floor(ts / 1000) : Math.floor(ts);
}

export function parseSubmissionDetails(json: unknown): Parsed<SubmissionDetails> {
  if (!isRecord(json)) return bad('malformed', 'response is not an object');
  const err = graphqlErrors(json);
  if (err) return bad('graphql-error', err);

  const data = isRecord(json.data) ? json.data : null;
  const d = data?.submissionDetails;
  if (d === null || d === undefined) return bad('not-ready', 'submissionDetails is empty');
  if (!isRecord(d)) return bad('malformed', 'submissionDetails is not an object');

  const { statusCode, timestamp, code } = d;
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode)) return bad('malformed', 'statusCode missing');
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return bad('malformed', 'timestamp missing');
  }
  if (typeof code !== 'string') return bad('malformed', 'code missing');
  const lang = isRecord(d.lang) ? d.lang : null;
  const langName = str(lang?.name);
  if (!langName) return bad('malformed', 'lang.name missing');
  const question = isRecord(d.question) ? d.question : null;

  return {
    ok: true,
    value: {
      statusCode,
      code,
      timestamp: toSeconds(timestamp),
      runtimeDisplay: str(d.runtimeDisplay),
      memoryDisplay: str(d.memoryDisplay),
      lang: langName,
      langLabel: str(lang?.verboseName),
      questionId: str(question?.questionId),
      titleSlug: str(question?.titleSlug),
    },
  };
}

const DIFFICULTIES: ReadonlySet<string> = new Set(['Easy', 'Medium', 'Hard']);

export function parseQuestion(json: unknown): Parsed<QuestionInfo> {
  if (!isRecord(json)) return bad('malformed', 'response is not an object');
  const err = graphqlErrors(json);
  if (err) return bad('graphql-error', err);

  const data = isRecord(json.data) ? json.data : null;
  const q = data?.question;
  if (!isRecord(q)) return bad('not-ready', 'question is empty');

  const questionId = str(q.questionId);
  const frontendId = str(q.questionFrontendId);
  const title = str(q.title);
  const slug = str(q.titleSlug);
  const difficulty = str(q.difficulty);
  if (!questionId || !frontendId || !title || !slug) return bad('malformed', 'question identity fields missing');
  if (!difficulty || !DIFFICULTIES.has(difficulty)) return bad('malformed', `unknown difficulty "${difficulty}"`);

  const tags = Array.isArray(q.topicTags)
    ? q.topicTags.flatMap((t) => (isRecord(t) && typeof t.name === 'string' && t.name ? [t.name] : []))
    : [];

  return {
    ok: true,
    value: {
      questionId,
      frontendId,
      title,
      slug,
      difficulty: difficulty as Difficulty,
      tags: [...new Set(tags)],
      isPaidOnly: q.isPaidOnly === true,
    },
  };
}
