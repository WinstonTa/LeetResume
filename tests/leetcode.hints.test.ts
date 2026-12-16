import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HintBoard } from '../core/leetcode/hints';
import type { FinalVerdict } from '../core/leetcode/verdict';

const verdict = (submissionId: string): FinalVerdict => ({
  submissionId,
  statusCode: 10,
  statusMsg: 'Accepted',
  accepted: true,
});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('HintBoard', () => {
  it('resolves immediately if the verdict was posted before waiting', async () => {
    const board = new HintBoard();
    board.post(verdict('1'));
    await expect(board.wait('1', 10_000)).resolves.toMatchObject({ submissionId: '1' });
  });

  it('resolves when the verdict arrives during the wait, and clears the timer', async () => {
    const board = new HintBoard();
    const pending = board.wait('1', 10_000);
    board.post(verdict('1'));
    await expect(pending).resolves.toMatchObject({ submissionId: '1' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('resolves null if no verdict arrives in time', async () => {
    const board = new HintBoard();
    const pending = board.wait('1', 10_000);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(pending).resolves.toBeNull();
  });

  it('serves several waiters for the same id', async () => {
    const board = new HintBoard();
    const a = board.wait('1', 10_000);
    const b = board.wait('1', 10_000);
    board.post(verdict('1'));
    expect((await a)?.submissionId).toBe('1');
    expect((await b)?.submissionId).toBe('1');
  });

  it('keeps ids independent', async () => {
    const board = new HintBoard();
    const one = board.wait('1', 1000);
    board.post(verdict('2'));
    await vi.advanceTimersByTimeAsync(1000);
    await expect(one).resolves.toBeNull();
    expect(board.get('2')?.submissionId).toBe('2');
    expect(board.get('1')).toBeUndefined();
  });

  it('a late verdict after a timed-out wait is still stored for next time', async () => {
    const board = new HintBoard();
    const pending = board.wait('1', 100);
    await vi.advanceTimersByTimeAsync(100);
    await pending;
    board.post(verdict('1'));
    await expect(board.wait('1', 100)).resolves.toMatchObject({ submissionId: '1' });
  });
});
