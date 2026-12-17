// Hand-written mirror of schema/leetcode-index.schema.json. The schema is the
// source of truth; tests/contract.validate.test.ts keeps fixtures honest.

export type Difficulty = 'Easy' | 'Medium' | 'Hard';

export interface Solution {
  path: string;
  /** Unix seconds of the accepted submission. */
  submittedAt: number;
  submissionId?: string;
  runtime?: string;
  memory?: string;
  /** 0-100. A snapshot taken at `percentilesAt`. */
  runtimePercentile?: number;
  memoryPercentile?: number;
  /** Unix seconds when the percentiles were measured. Present whenever a percentile is. */
  percentilesAt?: number;
}

export interface Approach {
  name: string;
  kind?: 'brute-force' | 'improved' | 'optimal' | 'alternative';
  timeComplexity?: string;
  spaceComplexity?: string;
  summary?: string;
}

export interface Notes {
  pattern?: string;
  timeComplexity?: string;
  spaceComplexity?: string;
  takeaway?: string;
  /** Markdown. */
  thoughtProcess?: string;
  approaches?: Approach[];
  updatedAt?: string;
}

export interface Problem {
  frontendId: string;
  questionId?: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  featured: boolean;
  /** Keyed by LeetCode language slug (python3, cpp, ...). */
  solutions: Record<string, Solution>;
  notes?: Notes;
}

export interface ActivityEntry {
  slug: string;
  /** YYYY-MM-DD in the index timezone. */
  date: string;
  /** Unix seconds. */
  at: number;
  lang: string;
  submissionId: string;
  attempts?: number;
  failedStatuses?: string[];
  elapsedSec?: number;
  /** The code as submitted this time. Absent on entries written before attempts were kept. */
  path?: string;
  runtime?: string;
  memory?: string;
  /** What was written about this attempt; `Problem.notes` is the current write-up. */
  notes?: Notes;
}

/** A submission LeetCode did not accept. Self-contained: the problem may never have been solved. */
export interface FailedAttempt {
  slug: string;
  frontendId: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  /** YYYY-MM-DD in the index timezone. */
  date: string;
  /** Unix seconds. */
  at: number;
  lang: string;
  submissionId: string;
  status: string;
  testsPassed?: number;
  testsTotal?: number;
  path: string;
  /** What was written about this miss; never part of `Problem.notes`. */
  notes?: Notes;
}

export interface LeetcodeIndex {
  version: 1;
  /** IANA zone, e.g. America/Los_Angeles. */
  timezone: string;
  updatedAt: string;
  /** Keyed by LeetCode titleSlug. */
  problems: Record<string, Problem>;
  /** Append-only, oldest first. */
  activity: ActivityEntry[];
  /** Oldest first. Absent unless the author saves missed attempts. */
  failedAttempts?: FailedAttempt[];
}
