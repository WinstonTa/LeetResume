import { describe, expect, it } from 'vitest';
import type { CapturedSolve } from '../core/leetcode/types';
import { parseCapturedSolve, parseRuntimeMessage } from '../core/messages';

const solve: CapturedSolve = {
  submissionId: '2217703741',
  slug: 'two-sum',
  questionId: '1',
  frontendId: '1',
  title: 'Two Sum',
  difficulty: 'Easy',
  tags: ['Array', 'Hash Table'],
  isPaidOnly: false,
  lang: 'python3',
  code: 'class Solution: pass',
  submittedAt: 1797343240,
  runtime: '1 ms',
  memory: '20.3 MB',
  runtimePercentile: 69.1083,
  memoryPercentile: 54.57,
  percentilesAt: 1797343243,
  attempts: 2,
  failedStatuses: ['Wrong Answer'],
  elapsedSec: 300,
};

describe('parseCapturedSolve', () => {
  it('round-trips a complete solve', () => {
    expect(parseCapturedSolve(solve)).toEqual(solve);
  });

  it('accepts a minimal solve with no optional fields', () => {
    const minimal = {
      submissionId: '1', slug: 'x', questionId: '1', frontendId: '1', title: 'X', difficulty: 'Hard',
      tags: [], isPaidOnly: true, lang: 'cpp', code: '', submittedAt: 5, attempts: 1, failedStatuses: [],
    };
    expect(parseCapturedSolve(minimal)).toEqual(minimal);
  });

  it('drops unknown fields', () => {
    expect(JSON.stringify(parseCapturedSolve({ ...solve, token: 'ghp_secret' }))).not.toMatch(/ghp_secret|token/);
  });

  it.each([
    ['null', null],
    ['bad submission id', { ...solve, submissionId: 'abc' }],
    ['bad slug', { ...solve, slug: 'Two Sum' }],
    ['empty title', { ...solve, title: '' }],
    ['unknown difficulty', { ...solve, difficulty: 'Trivial' }],
    ['tags not an array', { ...solve, tags: 'Array' }],
    ['non-string tag', { ...solve, tags: [1] }],
    ['too many tags', { ...solve, tags: Array.from({ length: 31 }, (_, i) => `t${i}`) }],
    ['isPaidOnly missing', { ...solve, isPaidOnly: undefined }],
    ['bad language', { ...solve, lang: 'Python 3' }],
    ['code too large', { ...solve, code: 'x'.repeat(1_000_001) }],
    ['non-integer timestamp', { ...solve, submittedAt: 1.5 }],
    ['zero attempts', { ...solve, attempts: 0 }],
    ['too many failed statuses', { ...solve, failedStatuses: Array(21).fill('Wrong Answer') }],
  ])('rejects %s', (_name, data) => {
    expect(parseCapturedSolve(data)).toBeNull();
  });

  it('rejects a percentile that has no measured-at time (the contract requires one)', () => {
    const { percentilesAt: _omit, ...withoutTime } = solve;
    expect(parseCapturedSolve(withoutTime)).toBeNull();
  });

  it('drops an out-of-range percentile, and with it the measured-at time', () => {
    const r = parseCapturedSolve({ ...solve, runtimePercentile: 500, memoryPercentile: undefined, percentilesAt: undefined });
    expect(r).not.toBeNull();
    expect(r && 'percentilesAt' in r).toBe(false);
    expect(r && 'runtimePercentile' in r).toBe(false);
  });
});

describe('parseRuntimeMessage', () => {
  it('accepts a solve-captured message', () => {
    expect(parseRuntimeMessage({ type: 'solve-captured', solve })).toEqual({ type: 'solve-captured', solve });
  });

  it('keeps a missed attempt marked as missed, and rejects a malformed mark', () => {
    const missed = { ...solve, failed: { status: 'Wrong Answer', testsPassed: 50, testsTotal: 66 } };
    expect(parseRuntimeMessage({ type: 'solve-captured', solve: missed })).toEqual({ type: 'solve-captured', solve: missed });
    for (const failed of ['yes', {}, { status: '' }]) {
      expect(parseRuntimeMessage({ type: 'solve-captured', solve: { ...solve, failed } })).toBeNull();
    }
  });

  it('accepts sync-now and ignores extra fields', () => {
    expect(parseRuntimeMessage({ type: 'sync-now', solve: 'junk' })).toEqual({ type: 'sync-now' });
  });

  it.each([null, {}, { type: 'other', solve }, { type: 'solve-captured' }, { type: 'solve-captured', solve: {} }])(
    'rejects %j',
    (data) => {
      expect(parseRuntimeMessage(data)).toBeNull();
    },
  );
});

describe('notes in messages', () => {
  it('keeps sanitized notes on a captured solve', () => {
    const parsed = parseCapturedSolve({ ...solve, notes: { pattern: ' DP ', evil: 1 } });
    expect(parsed?.notes).toEqual({ pattern: 'DP' });
  });

  it('drops notes that contain nothing', () => {
    expect(parseCapturedSolve({ ...solve, notes: { pattern: '  ' } })).toEqual(solve);
  });

  it('parses notes-submit with and without notes', () => {
    expect(parseRuntimeMessage({ type: 'notes-submit', submissionId: '12', notes: { takeaway: 'Short.' } })).toEqual({
      type: 'notes-submit',
      submissionId: '12',
      notes: { takeaway: 'Short.' },
    });
    expect(parseRuntimeMessage({ type: 'notes-submit', submissionId: '12' })).toEqual({ type: 'notes-submit', submissionId: '12' });
  });

  it('parses notes-hold and rejects a bad id', () => {
    expect(parseRuntimeMessage({ type: 'notes-hold', submissionId: '12' })).toEqual({ type: 'notes-hold', submissionId: '12' });
    expect(parseRuntimeMessage({ type: 'notes-hold', submissionId: '../x' })).toBeNull();
  });

  it('parses note-edit (sanitized) and list-problems', () => {
    expect(parseRuntimeMessage({ type: 'note-edit', slug: 'two-sum', notes: { pattern: ' DP ' } })).toEqual({
      type: 'note-edit',
      slug: 'two-sum',
      notes: { pattern: 'DP' },
    });
    expect(parseRuntimeMessage({ type: 'note-edit', slug: 'two-sum', notes: { pattern: ' ' } })).toEqual({ type: 'note-edit', slug: 'two-sum' });
    expect(parseRuntimeMessage({ type: 'note-edit', slug: '../x' })).toBeNull();
    expect(parseRuntimeMessage({ type: 'list-problems' })).toEqual({ type: 'list-problems' });
  });

  it('rejects notes-submit with a bad id', () => {
    expect(parseRuntimeMessage({ type: 'notes-submit', submissionId: 'abc' })).toBeNull();
    expect(parseRuntimeMessage({ type: 'notes-submit' })).toBeNull();
  });
});

describe('sign-in messages', () => {
  it.each(['sign-in', 'sign-out', 'list-repos'])('accepts %s and drops anything extra', (type) => {
    expect(parseRuntimeMessage({ type, token: 'x' })).toEqual({ type });
  });

  it('accepts a connection test only with all of its fields', () => {
    const message = { type: 'test-connection', repo: 'me/leetcode', branch: '', timezone: 'UTC' };
    expect(parseRuntimeMessage(message)).toEqual(message);
    expect(parseRuntimeMessage({ type: 'test-connection', repo: 'me/leetcode' })).toBeNull();
    expect(parseRuntimeMessage({ ...message, repo: 'x'.repeat(201) })).toBeNull();
  });
});
