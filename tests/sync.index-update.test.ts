import { describe, expect, it } from 'vitest';
import { validateIndex } from '../core/contract/validate';
import { InvalidIndexError, applyNoteEdits, applySolves, emptyIndex } from '../core/sync/index-update';
import { makeSolve } from './helpers';

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
const LA = 'America/Los_Angeles';

describe('emptyIndex', () => {
  it('is a valid index', () => {
    expect(validateIndex(emptyIndex(LA, NOW)).ok).toBe(true);
  });

  it('falls back to UTC for an unknown timezone', () => {
    expect(emptyIndex('Not/AZone', NOW).timezone).toBe('UTC');
  });
});

describe('applySolves', () => {
  it('adds a problem, a solution and an activity entry', () => {
    const { index, written } = applySolves(emptyIndex(LA, NOW), [makeSolve()], NOW);
    const problem = index.problems['two-sum']!;
    expect(problem.title).toBe('Two Sum');
    expect(problem.featured).toBe(false);
    expect(problem.solutions['python3']!.path).toBe('problems/0001-two-sum/solution.py');
    expect(problem.solutions['python3']!.runtimePercentile).toBe(69.1083);
    expect(index.activity).toHaveLength(1);
    expect(written).toHaveLength(1);
    expect(validateIndex(index).ok).toBe(true);
  });

  it('uses the index timezone for the activity date, not UTC', () => {
    // 1797400204 is 2026-12-16T05:50:04Z, which is still Dec 15 in Los Angeles.
    const solve = makeSolve({ submittedAt: 1797400204, percentilesAt: 1797400206 });
    const la = applySolves(emptyIndex(LA, NOW), [solve], NOW).index;
    const utc = applySolves(emptyIndex('UTC', NOW), [solve], NOW).index;
    expect(la.activity[0]!.date).toBe('2026-12-15');
    expect(utc.activity[0]!.date).toBe('2026-12-16');
  });

  it('carries attempts, failed statuses and elapsed time', () => {
    const solve = makeSolve({ attempts: 2, failedStatuses: ['Wrong Answer'], elapsedSec: 59 });
    const entry = applySolves(emptyIndex(LA, NOW), [solve], NOW).index.activity[0]!;
    expect(entry).toMatchObject({ attempts: 2, failedStatuses: ['Wrong Answer'], elapsedSec: 59 });
  });

  it('omits empty optional fields', () => {
    const entry = applySolves(emptyIndex(LA, NOW), [makeSolve()], NOW).index.activity[0]!;
    expect('failedStatuses' in entry).toBe(false);
    expect('elapsedSec' in entry).toBe(false);
  });

  it('is idempotent by submission id', () => {
    const first = applySolves(emptyIndex(LA, NOW), [makeSolve()], NOW);
    const again = applySolves(first.index, [makeSolve()], NOW + 1000);
    expect(again.duplicates).toEqual(['1000']);
    expect(again.written).toEqual([]);
    expect(again.index.activity).toHaveLength(1);
  });

  it('does not mutate its input', () => {
    const base = emptyIndex(LA, NOW);
    const snapshot = JSON.stringify(base);
    applySolves(base, [makeSolve()], NOW);
    expect(JSON.stringify(base)).toBe(snapshot);
  });

  it('keeps notes and the featured flag when a problem is solved again', () => {
    const first = applySolves(emptyIndex(LA, NOW), [makeSolve()], NOW).index;
    first.problems['two-sum']!.featured = true;
    first.problems['two-sum']!.notes = { pattern: 'Hash map', takeaway: 'Store complements.' };
    const next = applySolves(first, [makeSolve({ submissionId: '2000', submittedAt: 1797343240 + 86400, percentilesAt: 1797343240 + 86403, lang: 'cpp' })], NOW).index;
    const problem = next.problems['two-sum']!;
    expect(problem.featured).toBe(true);
    expect(problem.notes?.pattern).toBe('Hash map');
    expect(Object.keys(problem.solutions).sort()).toEqual(['cpp', 'python3']);
    expect(next.activity).toHaveLength(2);
  });

  it('stores notes attached to a solve, stamped with the sync time', () => {
    const { index } = applySolves(emptyIndex(LA, NOW), [makeSolve({ notes: { pattern: 'Hash map', thoughtProcess: 'Look up the complement.' } })], NOW);
    expect(index.problems['two-sum']!.notes).toEqual({
      pattern: 'Hash map',
      thoughtProcess: 'Look up the complement.',
      updatedAt: new Date(NOW).toISOString(),
    });
  });

  it('a re-solve with new notes updates only the fields it fills in', () => {
    const first = applySolves(emptyIndex(LA, NOW), [makeSolve({ notes: { pattern: 'Hash map', takeaway: 'Keep this.' } })], NOW).index;
    const next = applySolves(first, [makeSolve({ submissionId: '2000', submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103, notes: { pattern: 'Two pointers' } })], NOW).index;
    expect(next.problems['two-sum']!.notes).toMatchObject({ pattern: 'Two pointers', takeaway: 'Keep this.' });
  });

  it('a solve without notes leaves existing notes alone', () => {
    const first = applySolves(emptyIndex(LA, NOW), [makeSolve({ notes: { pattern: 'Hash map' } })], NOW).index;
    const next = applySolves(first, [makeSolve({ submissionId: '2000', submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103 })], NOW).index;
    expect(next.problems['two-sum']!.notes?.pattern).toBe('Hash map');
  });

  it('a newer solve of the same language replaces the file; history stays', () => {
    const first = applySolves(emptyIndex(LA, NOW), [makeSolve()], NOW).index;
    const later = makeSolve({ submissionId: '2000', code: 'new', submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103 });
    const { index, written } = applySolves(first, [later], NOW);
    expect(index.problems['two-sum']!.solutions['python3']!.submissionId).toBe('2000');
    expect(written.map((s) => s.submissionId)).toEqual(['2000']);
    expect(index.activity.map((a) => a.submissionId)).toEqual(['1000', '2000']);
  });

  it('an older solve arriving late does not replace a newer solution, but is still logged', () => {
    const newer = makeSolve({ submissionId: '2000', submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103 });
    const first = applySolves(emptyIndex(LA, NOW), [newer], NOW).index;
    const { index, written } = applySolves(first, [makeSolve()], NOW);
    expect(index.problems['two-sum']!.solutions['python3']!.submissionId).toBe('2000');
    expect(written).toEqual([]);
    expect(index.activity.map((a) => a.submissionId)).toEqual(['1000', '2000']);
  });

  it('keeps the activity log chronological whatever the arrival order', () => {
    const a = makeSolve({ submissionId: 'a', submittedAt: 1797343240 + 300, percentilesAt: 1797343240 + 303 });
    const b = makeSolve({ submissionId: 'b', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium', submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103 });
    const { index } = applySolves(emptyIndex(LA, NOW), [a, b], NOW);
    expect(index.activity.map((e) => e.submissionId)).toEqual(['b', 'a']);
  });

  it('refreshes updatedAt', () => {
    const { index } = applySolves(emptyIndex(LA, 0), [makeSolve()], NOW);
    expect(index.updatedAt).toBe(new Date(NOW).toISOString());
  });

  it('refuses to produce an invalid index', () => {
    // percentilesAt without percentiles is allowed, but a bogus timezone-date mismatch is not;
    // an out-of-range percentile reaching here must be rejected, not written.
    const bad = makeSolve({ runtimePercentile: 250 });
    expect(() => applySolves(emptyIndex(LA, NOW), [bad], NOW)).toThrow(InvalidIndexError);
  });
});

describe('what each attempt keeps', () => {
  const NOW = Date.UTC(2026, 11, 16);
  const later = { submissionId: '2', submittedAt: 1797343340, percentilesAt: 1797343343 };
  const both = () =>
    applySolves(emptyIndex('UTC', NOW), [makeSolve({ notes: { takeaway: 'first', pattern: 'Hash map' } }), makeSolve({ ...later, runtime: '0 ms', notes: { takeaway: 'second' } })], NOW).index;

  it('records its own code path, runtime and notes', () => {
    const [first, second] = both().activity;
    expect(first).toMatchObject({ path: 'problems/0001-two-sum/attempts/1000.py', runtime: '1 ms', notes: { takeaway: 'first', pattern: 'Hash map' } });
    expect(second).toMatchObject({ path: 'problems/0001-two-sum/attempts/2.py', runtime: '0 ms', notes: { takeaway: 'second' } });
    expect(second!.notes).not.toHaveProperty('pattern');
    expect(both().problems['two-sum']!.notes).toMatchObject({ takeaway: 'second', pattern: 'Hash map' });
  });

  it('applies a later note edit to the latest attempt only', () => {
    const edited = applyNoteEdits(both(), [{ slug: 'two-sum', notes: { takeaway: 'revised' }, queuedAt: 1 }], NOW).index;
    expect(edited.activity.map((a) => a.notes?.takeaway)).toEqual(['first', 'revised']);
    const cleared = applyNoteEdits(edited, [{ slug: 'two-sum', notes: null, queuedAt: 2 }], NOW).index;
    expect(cleared.activity.map((a) => a.notes?.takeaway)).toEqual(['first', undefined]);
  });

  it('gives no notes to an attempt that had none written', () => {
    const index = applySolves(emptyIndex('UTC', NOW), [makeSolve()], NOW).index;
    expect(index.activity[0]).not.toHaveProperty('notes');
  });
});
