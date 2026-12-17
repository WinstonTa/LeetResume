import type { Difficulty, Notes } from '../contract/types';

export interface QuestionInfo {
  questionId: string;
  frontendId: string;
  title: string;
  slug: string;
  difficulty: Difficulty;
  tags: string[];
  isPaidOnly: boolean;
}

export interface SubmissionDetails {
  /** 10 Accepted, 11 Wrong Answer, ..., 16 still judging. */
  statusCode: number;
  code: string;
  /** Unix seconds. */
  timestamp: number;
  runtimeDisplay?: string;
  memoryDisplay?: string;
  /** LeetCode language slug, e.g. python3. */
  lang: string;
  langLabel?: string;
  questionId?: string;
  titleSlug?: string;
}

/** Everything the sync step needs about one submission: accepted, unless `failed` is set. */
export interface CapturedSolve {
  submissionId: string;
  slug: string;
  questionId: string;
  frontendId: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  isPaidOnly: boolean;
  lang: string;
  code: string;
  /** Unix seconds. */
  submittedAt: number;
  runtime?: string;
  memory?: string;
  runtimePercentile?: number;
  memoryPercentile?: number;
  /** Unix seconds the percentiles were measured; set only with a percentile. */
  percentilesAt?: number;
  /** Submissions made in this session leading to this accept, including it. */
  attempts: number;
  failedStatuses: string[];
  /** Best effort: seconds from opening the problem page to this accept. */
  elapsedSec?: number;
  /** The author's write-up, attached from the notes panel before the solve is synced. */
  notes?: Notes;
  /** Set when LeetCode did not accept it; kept only if the author saves missed attempts. */
  failed?: { status: string; testsPassed?: number; testsTotal?: number };
}
