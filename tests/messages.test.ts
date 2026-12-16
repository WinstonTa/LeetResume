import { describe, expect, it } from 'vitest';
import { PAGE_CHANNEL, parsePageMessage } from '../core/messages';

const submitted = { channel: PAGE_CHANNEL, type: 'submitted', slug: 'two-sum', submissionId: '2217703741' };
const verdict = {
  submissionId: '2217703741',
  statusCode: 10,
  statusMsg: 'Accepted',
  accepted: true,
  lang: 'python3',
  runtimePercentile: 69.1,
  memoryPercentile: 54.5,
  judgedAtSec: 1797343243,
};

describe('parsePageMessage', () => {
  it('accepts a well-formed submitted message', () => {
    expect(parsePageMessage(submitted)).toEqual(submitted);
  });

  it('accepts a well-formed verdict message', () => {
    expect(parsePageMessage({ channel: PAGE_CHANNEL, type: 'verdict', verdict })).toEqual({
      channel: PAGE_CHANNEL,
      type: 'verdict',
      verdict,
    });
  });

  it.each([null, undefined, 1, 'x', [], {}])('ignores non-message %j', (data) => {
    expect(parsePageMessage(data)).toBeNull();
  });

  it('ignores other channels and unknown types, such as LeetCode\'s own postMessage traffic', () => {
    expect(parsePageMessage({ ...submitted, channel: 'something-else' })).toBeNull();
    expect(parsePageMessage({ ...submitted, type: 'mystery' })).toBeNull();
  });

  it.each(['../etc', 'UPPER', 'two sum', '', '-x', 'x-', 'a'.repeat(201), 5])('rejects slug %j', (slug) => {
    expect(parsePageMessage({ ...submitted, slug })).toBeNull();
  });

  it.each(['12a', '', '1'.repeat(16), 123, '-1', '1e5'])('rejects submission id %j', (submissionId) => {
    expect(parsePageMessage({ ...submitted, submissionId })).toBeNull();
  });

  it('rebuilds the verdict from known fields only, dropping anything extra', () => {
    const r = parsePageMessage({
      channel: PAGE_CHANNEL,
      type: 'verdict',
      verdict: { ...verdict, evil: '<script>', code: 'secret' },
    });
    expect(JSON.stringify(r)).not.toMatch(/evil|script|secret/);
  });

  it('drops invalid optional fields rather than rejecting the message', () => {
    const r = parsePageMessage({
      channel: PAGE_CHANNEL,
      type: 'verdict',
      verdict: { ...verdict, runtimePercentile: 500, lang: 7, judgedAtSec: -3 },
    });
    expect(r).toMatchObject({ type: 'verdict' });
    expect(r?.type === 'verdict' && r.verdict.runtimePercentile).toBeUndefined();
    expect(r?.type === 'verdict' && r.verdict.lang).toBeUndefined();
    expect(r?.type === 'verdict' && r.verdict.judgedAtSec).toBeUndefined();
  });

  it.each([
    { statusCode: 'ten' },
    { statusCode: 1.5 },
    { statusMsg: '' },
    { statusMsg: 'x'.repeat(101) },
    { accepted: 'yes' },
    { submissionId: 'abc' },
  ])('rejects a verdict with bad required field %j', (bad) => {
    expect(parsePageMessage({ channel: PAGE_CHANNEL, type: 'verdict', verdict: { ...verdict, ...bad } })).toBeNull();
  });

  it('rejects a verdict message without a verdict object', () => {
    expect(parsePageMessage({ channel: PAGE_CHANNEL, type: 'verdict' })).toBeNull();
    expect(parsePageMessage({ channel: PAGE_CHANNEL, type: 'verdict', verdict: 'x' })).toBeNull();
  });
});
