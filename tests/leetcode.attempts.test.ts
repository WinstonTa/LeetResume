import { describe, expect, it } from 'vitest';
import { AttemptTracker } from '../core/leetcode/attempts';

function setup() {
  let now = 1_000;
  const tracker = new AttemptTracker(() => now);
  return { tracker, advance: (s: number) => void (now += s) };
}

describe('AttemptTracker', () => {
  it('a first-try accept is one attempt with no failures', () => {
    const { tracker } = setup();
    expect(tracker.complete('two-sum')).toEqual({ attempts: 1, failedStatuses: [] });
  });

  it('counts failures before the accept and reports their statuses in order', () => {
    const { tracker } = setup();
    tracker.recordFailure('two-sum', 'Wrong Answer');
    tracker.recordFailure('two-sum', 'Time Limit Exceeded');
    expect(tracker.complete('two-sum')).toMatchObject({
      attempts: 3,
      failedStatuses: ['Wrong Answer', 'Time Limit Exceeded'],
    });
  });

  it('measures elapsed time from when the problem was opened', () => {
    const { tracker, advance } = setup();
    tracker.open('two-sum');
    advance(125);
    expect(tracker.complete('two-sum').elapsedSec).toBe(125);
  });

  it('omits elapsed time when the open was never seen rather than guessing', () => {
    const { tracker } = setup();
    tracker.recordFailure('two-sum', 'Wrong Answer');
    expect('elapsedSec' in tracker.complete('two-sum')).toBe(false);
  });

  it('keeps the original open time if the page is opened again', () => {
    const { tracker, advance } = setup();
    tracker.open('two-sum');
    advance(60);
    tracker.open('two-sum');
    advance(60);
    expect(tracker.complete('two-sum').elapsedSec).toBe(120);
  });

  it('starts a fresh session after an accept', () => {
    const { tracker } = setup();
    tracker.recordFailure('two-sum', 'Wrong Answer');
    tracker.complete('two-sum');
    expect(tracker.complete('two-sum')).toEqual({ attempts: 1, failedStatuses: [] });
  });

  it('tracks problems independently', () => {
    const { tracker } = setup();
    tracker.recordFailure('two-sum', 'Wrong Answer');
    expect(tracker.complete('valid-parentheses').attempts).toBe(1);
    expect(tracker.complete('two-sum').attempts).toBe(2);
  });

  it('bounds how many statuses it lists but keeps the attempt count exact', () => {
    const { tracker } = setup();
    for (let i = 0; i < 50; i++) tracker.recordFailure('two-sum', 'Wrong Answer');
    const r = tracker.complete('two-sum');
    expect(r.failedStatuses).toHaveLength(20);
    expect(r.attempts).toBe(51);
  });
});
