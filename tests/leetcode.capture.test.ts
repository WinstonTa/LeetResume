import { describe, expect, it } from 'vitest';
import { AttemptTracker } from '../core/leetcode/attempts';
import { captureSubmission, type CaptureDeps } from '../core/leetcode/capture';
import { parseQuestion, parseSubmissionDetails, type Parsed } from '../core/leetcode/graphql';
import { HintBoard } from '../core/leetcode/hints';
import type { QuestionInfo, SubmissionDetails } from '../core/leetcode/types';
import { parseCheckBody } from '../core/leetcode/verdict';
import { leetcodeFixture, sequence } from './helpers';

const accepted = parseSubmissionDetails(leetcodeFixture('submission-details-accepted.json'));
const wrong = parseSubmissionDetails(leetcodeFixture('submission-details-wrong-answer.json'));
const pending = parseSubmissionDetails(leetcodeFixture('submission-details-pending.json'));
const question = parseQuestion(leetcodeFixture('question-two-sum.json'));

function finalHint(file: string) {
  const r = parseCheckBody(leetcodeFixture(file));
  if (r.kind !== 'final') throw new Error('fixture is not a final verdict');
  const { kind: _kind, ...verdict } = r;
  return verdict;
}

function setup(overrides: Partial<CaptureDeps> = {}) {
  let t = 0;
  const hints = new HintBoard();
  const attempts = new AttemptTracker(() => 1_797_343_000 + Math.floor(t / 1000));
  const deps: CaptureDeps = {
    fetchDetails: sequence<Parsed<SubmissionDetails>>(accepted),
    fetchQuestion: sequence<Parsed<QuestionInfo>>(question),
    sleep: async (ms) => {
      t += ms;
    },
    now: () => t,
    hints,
    attempts,
    hintWaitMs: 0, // no real waiting in tests
    ...overrides,
  };
  return { deps, hints, attempts };
}

const input = { slug: 'two-sum', submissionId: '2217703741' };

describe('captureSubmission with missed attempts saved', () => {
  const saving = () => setup({ fetchDetails: sequence<Parsed<SubmissionDetails>>(wrong), saveMisses: async () => true });

  it('hands back the wrong code, its verdict and how far it got', async () => {
    const { deps, hints } = saving();
    hints.post(finalHint('check-wrong-answer.json'));
    const outcome = await captureSubmission(deps, { slug: 'two-sum', submissionId: '2217703584' });
    expect(outcome).toMatchObject({
      status: 'not-accepted',
      miss: {
        submissionId: '2217703584',
        slug: 'two-sum',
        title: 'Two Sum',
        lang: 'python3',
        failed: { status: 'Wrong Answer', testsPassed: 50, testsTotal: 66 },
      },
    });
  });

  it('leaves the tally out when the page never reported it', async () => {
    const outcome = await captureSubmission(saving().deps, input);
    expect(outcome.status === 'not-accepted' && outcome.miss?.failed).toEqual({ status: 'Wrong Answer' });
  });

  it('saves nothing while the switch is off', async () => {
    const { deps } = setup({ fetchDetails: sequence<Parsed<SubmissionDetails>>(wrong), saveMisses: async () => false });
    expect(await captureSubmission(deps, input)).not.toHaveProperty('miss');
  });
});

describe('captureSubmission', () => {
  it('captures an accepted solve using the page hint for percentiles', async () => {
    const { deps, hints } = setup();
    hints.post(finalHint('check-accepted.json'));

    const outcome = await captureSubmission(deps, input);

    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(outcome.solve).toMatchObject({
      submissionId: '2217703741',
      slug: 'two-sum',
      questionId: '1',
      frontendId: '1',
      title: 'Two Sum',
      difficulty: 'Easy',
      tags: ['Array', 'Hash Table'],
      isPaidOnly: false,
      lang: 'python3',
      submittedAt: 1797343240,
      runtime: '1 ms',
      memory: '20.3 MB',
      runtimePercentile: 69.1083,
      percentilesAt: 1797343243, // the judge's finish time, not "now"
      attempts: 1,
      failedStatuses: [],
    });
    expect(outcome.solve.code).toContain('class Solution');
  });

  it('still captures when the page hint never arrives, without inventing percentiles', async () => {
    const { deps } = setup();
    const outcome = await captureSubmission(deps, input);
    expect(outcome.status).toBe('accepted');
    if (outcome.status !== 'accepted') return;
    expect(outcome.solve.runtimePercentile).toBeUndefined();
    expect(outcome.solve.percentilesAt).toBeUndefined();
  });

  it('polls through the pending state before deciding', async () => {
    const { deps } = setup({ fetchDetails: sequence(pending, pending, accepted) });
    expect((await captureSubmission(deps, input)).status).toBe('accepted');
  });

  it('records a failed attempt, then reports it on the later accept', async () => {
    const { deps } = setup({ fetchDetails: sequence(wrong, accepted) });

    expect(await captureSubmission(deps, { slug: 'two-sum', submissionId: '2217703584' })).toEqual({
      status: 'not-accepted',
      statusCode: 11,
      label: 'Wrong Answer',
    });

    const second = await captureSubmission(deps, input);
    expect(second.status).toBe('accepted');
    if (second.status !== 'accepted') return;
    expect(second.solve.attempts).toBe(2);
    expect(second.solve.failedStatuses).toEqual(['Wrong Answer']);
  });

  it('does not store the failing test case or the failed code anywhere in the outcome', async () => {
    const { deps, hints } = setup({ fetchDetails: sequence(wrong) });
    hints.post(finalHint('check-wrong-answer.json'));
    const outcome = await captureSubmission(deps, { slug: 'two-sum', submissionId: '2217703584' });
    expect(JSON.stringify(outcome)).not.toMatch(/\[3,2,4\]|expected_output|class Solution/);
  });

  it('trusts submissionDetails over a page hint that claims acceptance', async () => {
    // A script on the page can post anything. The authoritative lookup says Wrong Answer.
    const { deps, hints } = setup({ fetchDetails: sequence(wrong) });
    hints.post({ ...finalHint('check-accepted.json'), submissionId: '2217703584' });
    const outcome = await captureSubmission(deps, { slug: 'two-sum', submissionId: '2217703584' });
    expect(outcome.status).toBe('not-accepted');
  });

  it('keeps the attempt session intact if the question lookup fails, so a retry is not miscounted', async () => {
    const failing: Parsed<QuestionInfo> = { ok: false, reason: 'graphql-error', message: 'rate limited' };
    const { deps } = setup({ fetchQuestion: sequence(failing, question) });

    const first = await captureSubmission(deps, input);
    expect(first).toMatchObject({ status: 'failed' });
    expect(first.status === 'failed' && first.message).toMatch(/rate limited/);

    const retry = await captureSubmission(deps, input);
    expect(retry.status === 'accepted' && retry.solve.attempts).toBe(1);
  });

  it('flags premium problems so a caller can skip them', async () => {
    const premium: Parsed<QuestionInfo> = question.ok
      ? { ok: true, value: { ...question.value, isPaidOnly: true } }
      : question;
    const { deps } = setup({ fetchQuestion: sequence(premium) });
    const outcome = await captureSubmission(deps, input);
    expect(outcome.status === 'accepted' && outcome.solve.isPaidOnly).toBe(true);
  });

  it('reports a timeout when the judge never finishes', async () => {
    const { deps } = setup({ fetchDetails: sequence(pending) });
    expect(await captureSubmission(deps, input)).toEqual({ status: 'timeout' });
  });

  it('reports failure when LeetCode rejects the query', async () => {
    const broken: Parsed<SubmissionDetails> = { ok: false, reason: 'graphql-error', message: 'unknown field' };
    const { deps } = setup({ fetchDetails: sequence(broken) });
    expect(await captureSubmission(deps, input)).toMatchObject({ status: 'failed' });
  });

  it('uses a fallback label for status codes it has not seen', async () => {
    const odd = parseSubmissionDetails({
      data: { submissionDetails: { code: 'x', timestamp: 5, statusCode: 99, lang: { name: 'cpp' } } },
    });
    const { deps } = setup({ fetchDetails: sequence(odd) });
    expect(await captureSubmission(deps, input)).toMatchObject({ status: 'not-accepted', label: 'Status 99' });
  });
});
