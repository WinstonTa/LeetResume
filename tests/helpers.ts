import { readFileSync } from 'node:fs';
import path from 'node:path';

/** Loads a recorded LeetCode payload from fixtures/leetcode. */
export function leetcodeFixture(name: string): unknown {
  return JSON.parse(readFileSync(path.resolve(__dirname, '..', 'fixtures', 'leetcode', name), 'utf8'));
}

/** Async function that returns the given values in order, repeating the last one. */
export function sequence<T>(...values: T[]): () => Promise<T> {
  let i = 0;
  return async () => values[Math.min(i++, values.length - 1)]!;
}
