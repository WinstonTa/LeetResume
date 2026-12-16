import { describe, expect, it } from 'vitest';
import { initialStatus, type SyncStatus } from '../core/sync/runner';
import { commitUrl, describeStatus, timeAgo } from '../core/sync/status-view';

const NOW = Date.UTC(2026, 11, 16, 3, 0, 0);
const status = (over: Partial<SyncStatus>): SyncStatus => ({ ...initialStatus(), ...over });

describe('timeAgo', () => {
  it.each([
    [0, 'just now'],
    [30_000, 'just now'],
    [5 * 60_000, '5 min ago'],
    [3 * 3_600_000, '3 h ago'],
    [2 * 86_400_000, '2 d ago'],
  ])('%i ms ago is %s', (ms, text) => {
    expect(timeAgo(NOW - ms, NOW)).toBe(text);
  });

  it('never goes negative for a future time', () => {
    expect(timeAgo(NOW + 5000, NOW)).toBe('just now');
  });
});

describe('describeStatus', () => {
  it('tells an unconfigured user their solves are safe', () => {
    const v = describeStatus(status({ state: 'not-configured', pending: 2 }), NOW);
    expect(v.tone).toBe('warn');
    expect(v.detail).toContain('2 solves saved on this device');
  });

  it('uses the singular for one solve', () => {
    expect(describeStatus(status({ state: 'not-configured', pending: 1 }), NOW).detail).toContain('1 solve saved');
  });

  it('reports up to date with the last sync time and any warning', () => {
    const v = describeStatus(status({ state: 'ok', lastSyncAt: NOW - 5 * 60_000, warnings: ['README has unbalanced markers; left unchanged'] }), NOW);
    expect(v).toMatchObject({ tone: 'ok', headline: 'Up to date' });
    expect(v.detail).toContain('Last synced 5 min ago.');
    expect(v.detail).toContain('unbalanced markers');
  });

  it('treats a transient error as paused, with a countdown, and says nothing is lost', () => {
    const v = describeStatus(status({ state: 'error', pending: 3, error: { message: 'GitHub had a problem.', transient: true, retryAt: NOW + 60_000 } }), NOW);
    expect(v.tone).toBe('warn');
    expect(v.headline).toBe('Sync paused');
    expect(v.detail).toContain('Retrying in 60 s.');
    expect(v.detail).toContain('none are lost');
  });

  it('treats a permanent error as needing the user', () => {
    const v = describeStatus(status({ state: 'error', pending: 1, error: { message: 'GitHub rejected the token.', transient: false } }), NOW);
    expect(v.tone).toBe('error');
    expect(v.detail).toContain('GitHub rejected the token.');
    expect(v.detail).toContain('press Sync now');
  });

  it('does not show a negative countdown for an overdue retry', () => {
    const v = describeStatus(status({ state: 'error', pending: 1, error: { message: 'x', transient: true, retryAt: NOW - 1000 } }), NOW);
    expect(v.detail).toContain('Retrying shortly.');
  });

  it('names rejected solves and why', () => {
    const rejected = [{ submissionId: '1', slug: 'two-sum', reason: 'out of order' }];
    const v = describeStatus(status({ state: 'error', pending: 1, rejected, error: { message: 'Some solves were rejected.', transient: false } }), NOW);
    expect(v.detail).toContain('two-sum: out of order');
  });

  it('tells a new user to reload tabs that were already open', () => {
    expect(describeStatus(status({}), NOW).detail).toContain('Reload any LeetCode tab');
    expect(describeStatus(status({ state: 'not-configured' }), NOW).detail).toContain('Reload any LeetCode tab');
  });

  it('shows syncing and idle', () => {
    expect(describeStatus(status({ state: 'syncing', pending: 2 }), NOW)).toMatchObject({ tone: 'info', headline: 'Syncing…', detail: '2 solves waiting' });
    expect(describeStatus(status({}), NOW).headline).toBe('Ready');
  });
});

describe('commitUrl', () => {
  it('builds a GitHub commit link', () => {
    expect(commitUrl('jane', 'leetcode', 'abc123')).toBe('https://github.com/jane/leetcode/commit/abc123');
  });
});
