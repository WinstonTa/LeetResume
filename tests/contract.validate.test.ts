import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { validateIndex } from '../core/contract/validate';

const fixtures = path.resolve(__dirname, '..', 'fixtures');
const load = (rel: string): unknown => JSON.parse(readFileSync(path.join(fixtures, rel), 'utf8'));

describe('validateIndex: valid fixtures', () => {
  it.each(['minimal.index.json', 'large.index.json', 'missed-attempts.index.json'])('accepts %s', (file) => {
    const result = validateIndex(load(file));
    expect(result.ok, result.ok ? '' : result.errors.join('\n')).toBe(true);
  });

  it('large fixture is big enough to exercise pagination and gaps', () => {
    const result = validateIndex(load('large.index.json'));
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(Object.keys(result.index.problems)).toHaveLength(150);
    expect(result.index.activity.length).toBeGreaterThan(150);
    // Re-solves append to activity without duplicating the problem.
    expect(result.index.activity.length).toBeGreaterThan(Object.keys(result.index.problems).length);
  });

  it('allows non-numeric frontend ids', () => {
    const result = validateIndex(load('large.index.json'));
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(result.index.problems['guess-numbers']?.frontendId).toBe('LCP 01');
  });
});

describe('validateIndex: rejects invalid input', () => {
  const expectations: Record<string, RegExp> = {
    'unknown-version': /version/,
    'missing-timezone': /timezone/,
    'bad-difficulty': /difficulty/,
    'empty-solutions': /solutions/,
    'extra-property': /additional properties/,
    'orphan-activity': /no entry in problems/,
    'wrong-date': /does not match/,
    'duplicate-submission': /duplicate submissionId/,
    'out-of-order': /chronological/,
    'lang-not-in-solutions': /missing from problems/,
    'bad-timezone': /not a valid IANA zone/,
    'percentile-out-of-range': /<= 100/,
    'percentile-without-timestamp': /percentilesAt/,
    'duplicate-failed-attempt': /failedAttempts\[1\]: duplicate/,
  };

  it('has an expectation for every invalid fixture file', () => {
    const files = readdirSync(path.join(fixtures, 'invalid')).map((f) => f.replace(/\.json$/, ''));
    expect(files.sort()).toEqual(Object.keys(expectations).sort());
  });

  it.each(Object.entries(expectations))('rejects %s', (name, pattern) => {
    const result = validateIndex(load(`invalid/${name}.json`));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join('\n')).toMatch(pattern);
  });

  it.each([null, undefined, 42, 'string', [], {}])('rejects non-index value %j', (value) => {
    expect(validateIndex(value).ok).toBe(false);
  });
});
