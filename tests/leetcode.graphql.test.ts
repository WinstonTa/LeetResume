import { describe, expect, it } from 'vitest';
import { PENDING_STATUS_CODE, parseQuestion, parseSubmissionDetails } from '../core/leetcode/graphql';
import { leetcodeFixture } from './helpers';

describe('parseSubmissionDetails', () => {
  it('parses an accepted submission', () => {
    const r = parseSubmissionDetails(leetcodeFixture('submission-details-accepted.json'));
    expect(r).toMatchObject({
      ok: true,
      value: {
        statusCode: 10,
        timestamp: 1797343240,
        runtimeDisplay: '1 ms',
        memoryDisplay: '20.3 MB',
        lang: 'python3',
        langLabel: 'Python3',
        questionId: '1',
        titleSlug: 'two-sum',
      },
    });
    expect(r.ok && r.value.code).toContain('class Solution');
  });

  it('parses the pending state, which uses status code 16', () => {
    const r = parseSubmissionDetails(leetcodeFixture('submission-details-pending.json'));
    expect(r.ok && r.value.statusCode).toBe(PENDING_STATUS_CODE);
  });

  it('parses a wrong answer', () => {
    const r = parseSubmissionDetails(leetcodeFixture('submission-details-wrong-answer.json'));
    expect(r.ok && r.value.statusCode).toBe(11);
  });

  it('converts a millisecond timestamp to seconds instead of trusting it', () => {
    const fx = structuredClone(leetcodeFixture('submission-details-accepted.json')) as {
      data: { submissionDetails: { timestamp: number } };
    };
    fx.data.submissionDetails.timestamp = 1797343240123;
    const r = parseSubmissionDetails(fx);
    expect(r.ok && r.value.timestamp).toBe(1797343240);
  });

  it('reports GraphQL errors as such', () => {
    expect(parseSubmissionDetails({ errors: [{ message: 'Cannot query field "x"' }] })).toMatchObject({
      ok: false,
      reason: 'graphql-error',
      message: 'Cannot query field "x"',
    });
  });

  it('treats empty details as not ready, a retryable state', () => {
    expect(parseSubmissionDetails({ data: { submissionDetails: null } })).toMatchObject({ ok: false, reason: 'not-ready' });
    expect(parseSubmissionDetails({ data: {} })).toMatchObject({ ok: false, reason: 'not-ready' });
  });

  it.each([null, 'x', [], { data: { submissionDetails: 'nope' } }])('rejects malformed %j', (json) => {
    const r = parseSubmissionDetails(json);
    expect(r.ok).toBe(false);
  });

  it('rejects details missing required fields', () => {
    const base = (leetcodeFixture('submission-details-accepted.json') as { data: { submissionDetails: object } }).data
      .submissionDetails;
    for (const key of ['statusCode', 'timestamp', 'code', 'lang']) {
      const broken = { ...base } as Record<string, unknown>;
      delete broken[key];
      expect(parseSubmissionDetails({ data: { submissionDetails: broken } })).toMatchObject({
        ok: false,
        reason: 'malformed',
      });
    }
  });
});

describe('parseQuestion', () => {
  it('parses Two Sum', () => {
    expect(parseQuestion(leetcodeFixture('question-two-sum.json'))).toEqual({
      ok: true,
      value: {
        questionId: '1',
        frontendId: '1',
        title: 'Two Sum',
        slug: 'two-sum',
        difficulty: 'Easy',
        tags: ['Array', 'Hash Table'],
        isPaidOnly: false,
      },
    });
  });

  it('keeps non-numeric frontend ids as strings', () => {
    const fx = structuredClone(leetcodeFixture('question-two-sum.json')) as { data: { question: Record<string, unknown> } };
    fx.data.question.questionFrontendId = 'LCP 01';
    const r = parseQuestion(fx);
    expect(r.ok && r.value.frontendId).toBe('LCP 01');
  });

  it('flags premium problems and de-duplicates tags', () => {
    const fx = structuredClone(leetcodeFixture('question-two-sum.json')) as { data: { question: Record<string, unknown> } };
    fx.data.question.isPaidOnly = true;
    fx.data.question.topicTags = [{ name: 'Array' }, { name: 'Array' }, { name: '' }, { nope: 1 }];
    const r = parseQuestion(fx);
    expect(r.ok && r.value.isPaidOnly).toBe(true);
    expect(r.ok && r.value.tags).toEqual(['Array']);
  });

  it('rejects an unknown difficulty and missing identity fields', () => {
    const fx = structuredClone(leetcodeFixture('question-two-sum.json')) as { data: { question: Record<string, unknown> } };
    fx.data.question.difficulty = 'Trivial';
    expect(parseQuestion(fx)).toMatchObject({ ok: false, reason: 'malformed' });
    fx.data.question.difficulty = 'Easy';
    delete fx.data.question.title;
    expect(parseQuestion(fx)).toMatchObject({ ok: false, reason: 'malformed' });
  });

  it('reports a missing question and GraphQL errors', () => {
    expect(parseQuestion({ data: { question: null } })).toMatchObject({ ok: false, reason: 'not-ready' });
    expect(parseQuestion({ errors: [{ message: 'boom' }] })).toMatchObject({ ok: false, reason: 'graphql-error' });
  });
});
