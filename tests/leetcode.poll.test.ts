import { describe, expect, it } from 'vitest';
import type { Parsed } from '../core/leetcode/graphql';
import { pollSubmission, type PollDeps } from '../core/leetcode/poll';
import type { SubmissionDetails } from '../core/leetcode/types';

const details = (statusCode: number): Parsed<SubmissionDetails> => ({
  ok: true,
  value: { statusCode, code: 'x', timestamp: 1, lang: 'python3' },
});
const notReady: Parsed<SubmissionDetails> = { ok: false, reason: 'not-ready', message: 'empty' };

/** Virtual clock: sleeping advances time, so tests run instantly and deterministically. */
function fakeDeps(responses: Array<Parsed<SubmissionDetails> | Error>) {
  let t = 0;
  let calls = 0;
  const deps: PollDeps = {
    now: () => t,
    sleep: async (ms) => {
      t += ms;
    },
    fetchDetails: async () => {
      const r = responses[Math.min(calls++, responses.length - 1)]!;
      if (r instanceof Error) throw r;
      return r;
    },
  };
  return { deps, calls: () => calls };
}

describe('pollSubmission', () => {
  it('returns immediately when the first lookup is already terminal', async () => {
    const { deps, calls } = fakeDeps([details(10)]);
    expect(await pollSubmission('1', deps)).toMatchObject({ status: 'done', details: { statusCode: 10 } });
    expect(calls()).toBe(1);
  });

  it('keeps polling through pending (16) and empty details', async () => {
    const { deps, calls } = fakeDeps([notReady, details(16), details(16), details(11)]);
    expect(await pollSubmission('1', deps)).toMatchObject({ status: 'done', details: { statusCode: 11 } });
    expect(calls()).toBe(4);
  });

  it('retries through network errors', async () => {
    const { deps } = fakeDeps([new Error('offline'), details(10)]);
    expect(await pollSubmission('1', deps)).toMatchObject({ status: 'done' });
  });

  it('stops on a status it does not recognise instead of spinning', async () => {
    const { deps, calls } = fakeDeps([details(99)]);
    expect(await pollSubmission('1', deps)).toMatchObject({ status: 'done', details: { statusCode: 99 } });
    expect(calls()).toBe(1);
  });

  it('gives up with a timeout if the judge never finishes', async () => {
    const { deps, calls } = fakeDeps([details(16)]);
    expect(await pollSubmission('1', deps, { intervalMs: 1500, timeoutMs: 5000 })).toEqual({ status: 'timeout' });
    expect(calls()).toBe(5); // t = 0, 1.5, 3, 4.5, 6 s
  });

  it('times out even when every attempt throws', async () => {
    const { deps } = fakeDeps([new Error('offline')]);
    expect(await pollSubmission('1', deps, { timeoutMs: 3000 })).toEqual({ status: 'timeout' });
  });

  it('fails fast, without retrying, when LeetCode rejects the query', async () => {
    const { deps, calls } = fakeDeps([{ ok: false, reason: 'graphql-error', message: 'bad field' }]);
    expect(await pollSubmission('1', deps)).toEqual({ status: 'failed', message: 'graphql-error: bad field' });
    expect(calls()).toBe(1);
  });

  it('fails fast on a malformed response', async () => {
    const { deps } = fakeDeps([{ ok: false, reason: 'malformed', message: 'statusCode missing' }]);
    expect(await pollSubmission('1', deps)).toMatchObject({ status: 'failed' });
  });
});
