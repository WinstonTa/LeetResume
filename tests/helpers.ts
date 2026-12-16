import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { CapturedSolve } from '../core/leetcode/types';

/** Loads a recorded LeetCode payload from fixtures/leetcode. */
export function leetcodeFixture(name: string): unknown {
  return JSON.parse(readFileSync(path.resolve(__dirname, '..', 'fixtures', 'leetcode', name), 'utf8'));
}

/** Async function that returns the given values in order, repeating the last one. */
export function sequence<T>(...values: T[]): () => Promise<T> {
  let i = 0;
  return async () => values[Math.min(i++, values.length - 1)]!;
}

/** A captured Two Sum solve (06:00 on 2026-12-15 in Los Angeles); override any field. */
export function makeSolve(overrides: Partial<CapturedSolve> = {}): CapturedSolve {
  return {
    submissionId: '1000',
    slug: 'two-sum',
    questionId: '1',
    frontendId: '1',
    title: 'Two Sum',
    difficulty: 'Easy',
    tags: ['Array', 'Hash Table'],
    isPaidOnly: false,
    lang: 'python3',
    code: 'class Solution:\n    pass',
    submittedAt: 1797343240,
    runtime: '1 ms',
    memory: '20.3 MB',
    runtimePercentile: 69.1083,
    memoryPercentile: 54.5708,
    percentilesAt: 1797343243,
    attempts: 1,
    failedStatuses: [],
    ...overrides,
  };
}
