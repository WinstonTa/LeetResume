import { describe, expect, it } from 'vitest';
import { numberedAttempts, renderAttemptLog } from '../core/sync/attempt-log';
import { commitMessage } from '../core/sync/engine';
import { applySolves, emptyIndex } from '../core/sync/index-update';
import { renderReadmeBlock } from '../core/sync/readme';
import { makeSolve } from './helpers';

const NOW = 1797350000000;
const start = () => emptyIndex('America/Los_Angeles', NOW);
const miss = (id: string, at: number, extra = {}) =>
  makeSolve({ submissionId: id, submittedAt: at, failed: { status: 'Wrong Answer', testsPassed: 50, testsTotal: 66 }, ...extra });
const solve = (id: string, at: number) => makeSolve({ submissionId: id, submittedAt: at });

describe('missed attempts', () => {
  it('logs a miss without counting it as a solve', () => {
    const { index, written, recorded } = applySolves(start(), [miss('1', 100)], NOW);
    expect(index.problems).toEqual({});
    expect(index.activity).toEqual([]);
    expect(index.failedAttempts).toMatchObject([{ submissionId: '1', status: 'Wrong Answer', testsPassed: 50 }]);
    expect(index.failedAttempts![0]!.path).toBe('problems/0001-two-sum/attempts/1.py');
    expect(written).toEqual([]);
    expect(recorded).toHaveLength(1);
  });

  it('adds no list to the index when there are no misses', () => {
    expect(applySolves(start(), [solve('1', 100)], NOW).index).not.toHaveProperty('failedAttempts');
  });

  it('is idempotent by submission id', () => {
    const once = applySolves(start(), [miss('1', 100)], NOW).index;
    const twice = applySolves(once, [miss('1', 100)], NOW);
    expect(twice.duplicates).toEqual(['1']);
    expect(twice.index.failedAttempts).toHaveLength(1);
  });

  it('numbers up to the accept, then starts again', () => {
    const { index } = applySolves(start(), [miss('1', 100), miss('2', 200), solve('3', 300), miss('4', 400)], NOW);
    expect(numberedAttempts(index, 'two-sum').map((a) => [a.number, a.status])).toEqual([
      [1, 'Wrong Answer'],
      [2, 'Wrong Answer'],
      [3, 'Accepted'],
      [1, 'Wrong Answer'],
    ]);
  });

  it('counts saved misses on the solve even after the page forgot them', () => {
    const missed = applySolves(start(), [miss('1', 100), miss('2', 200)], NOW).index;
    const { index } = applySolves(missed, [solve('3', 300)], NOW);
    expect(index.activity[0]).toMatchObject({ attempts: 3, failedStatuses: ['Wrong Answer', 'Wrong Answer'] });
  });

  it('names the attempt number in the commit message', () => {
    const { index } = applySolves(start(), [miss('1', 100), miss('2', 200), solve('3', 300)], NOW);
    expect(commitMessage([miss('2', 200)], index)).toBe('attempt #2: 1. Two Sum (Wrong Answer, python3)');
    expect(commitMessage([solve('3', 300)], index)).toBe('solve: 1. Two Sum (Easy, python3), attempt #3');
    expect(commitMessage([miss('1', 100), miss('2', 200)], index).split('\n')[0]).toBe('attempt: Two Sum');
  });

  it('lists an unsolved problem apart from the solved ones', () => {
    const hard = { slug: 'trapping-rain-water', frontendId: '42', title: 'Trapping Rain Water', difficulty: 'Hard' as const };
    const { index } = applySolves(start(), [solve('3', 300), miss('4', 400, hard)], NOW);
    const block = renderReadmeBlock(index);
    expect(block).toContain('**1 solved**');
    expect(block).toContain('| Last solved | Misses |');
    expect(block).toContain('### Still working on');
    expect(block).toContain('[1](problems/0042-trapping-rain-water)');
  });

  it('keeps the README as before when nothing was missed', () => {
    const block = renderReadmeBlock(applySolves(start(), [solve('3', 300)], NOW).index);
    expect(block).not.toContain('Misses');
    expect(block).not.toContain('Still working on');
  });

  it('keeps what was written about a miss with that miss only', () => {
    const noted = miss('1', 100, { notes: { thoughtProcess: 'Stored the number before checking. <!-- LEETRESUME:END -->' } });
    const { index } = applySolves(start(), [noted, solve('3', 300)], NOW);
    expect(index.failedAttempts![0]!.notes?.thoughtProcess).toContain('Stored the number');
    expect(index.problems['two-sum']!.notes).toBeUndefined();
    expect(index.activity[0]!.notes).toBeUndefined();
    const log = renderAttemptLog(index, 'two-sum', '1');
    expect(log).toContain('### Attempt #1, ');
    expect(log).toContain('Stored the number');
    expect(log).not.toContain('<!-- LEETRESUME:END');
  });

  it('writes a numbered log with links relative to the problem folder', () => {
    const { index } = applySolves(start(), [miss('1', 100), solve('3', 300)], NOW);
    const log = renderAttemptLog(index, 'two-sum', '1');
    expect(log).toContain('| #1 |');
    expect(log).toContain('50 / 66');
    expect(log).toContain('**Accepted**');
    expect(log).toContain('[code](attempts/1.py)');
  });
});
