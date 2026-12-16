import { describe, expect, it } from 'vitest';
import { parseCheckBody, toPercentile } from '../core/leetcode/verdict';
import { leetcodeFixture } from './helpers';

describe('parseCheckBody (recorded LeetCode payloads)', () => {
  it('recognises a pending poll', () => {
    expect(parseCheckBody(leetcodeFixture('check-pending.json'))).toEqual({ kind: 'pending' });
  });

  it('parses an accepted verdict with percentiles and judge time', () => {
    const r = parseCheckBody(leetcodeFixture('check-accepted.json'));
    expect(r).toMatchObject({
      kind: 'final',
      submissionId: '2217703741',
      statusCode: 10,
      statusMsg: 'Accepted',
      accepted: true,
      lang: 'python3',
      runtimePercentile: 69.1083,
      judgedAtSec: 1797343243, // task_finish_time is milliseconds
    });
    expect(r.kind === 'final' && r.memoryPercentile).toBeCloseTo(54.5708, 3);
  });

  it('parses a wrong answer: not accepted, null percentiles become undefined', () => {
    const r = parseCheckBody(leetcodeFixture('check-wrong-answer.json'));
    expect(r).toMatchObject({ kind: 'final', statusCode: 11, statusMsg: 'Wrong Answer', accepted: false });
    expect(r.kind === 'final' && r.runtimePercentile).toBeUndefined();
    expect(r.kind === 'final' && r.memoryPercentile).toBeUndefined();
  });

  it('never exposes the failing test case', () => {
    const r = parseCheckBody(leetcodeFixture('check-wrong-answer.json'));
    expect(JSON.stringify(r)).not.toMatch(/expected_output|last_testcase|code_output|\[3,2,4\]/);
  });
});

describe('parseCheckBody (defensive)', () => {
  const accepted = leetcodeFixture('check-accepted.json') as Record<string, unknown>;

  it.each([null, undefined, 42, 'text', [], {}, { state: 'FAILURE' }, { state: 'SUCCESS' }])(
    'returns unrecognized for %j',
    (body) => {
      expect(parseCheckBody(body).kind).toBe('unrecognized');
    },
  );

  it('uses the id from the URL when the body omits it', () => {
    const { submission_id: _omit, ...rest } = accepted;
    expect(parseCheckBody(rest, '555')).toMatchObject({ kind: 'final', submissionId: '555' });
    expect(parseCheckBody(rest).kind).toBe('unrecognized');
  });

  it('accepts a numeric submission id', () => {
    expect(parseCheckBody({ ...accepted, submission_id: 777 })).toMatchObject({ submissionId: '777' });
  });

  it('rejects a non-numeric submission id', () => {
    expect(parseCheckBody({ ...accepted, submission_id: '../etc' }).kind).toBe('unrecognized');
  });

  it('does not call a submission accepted unless code and message agree', () => {
    expect(parseCheckBody({ ...accepted, status_msg: 'Wrong Answer' })).toMatchObject({ accepted: false });
    expect(parseCheckBody({ ...accepted, status_code: 11 })).toMatchObject({ accepted: false });
  });

  it('drops out-of-range or non-numeric percentiles', () => {
    const r = parseCheckBody({ ...accepted, runtime_percentile: 150, memory_percentile: '50' });
    expect(r).toMatchObject({ kind: 'final' });
    expect(r.kind === 'final' && r.runtimePercentile).toBeUndefined();
    expect(r.kind === 'final' && r.memoryPercentile).toBeUndefined();
  });
});

describe('toPercentile', () => {
  it('keeps values in [0, 100] and rejects everything else', () => {
    expect(toPercentile(0)).toBe(0);
    expect(toPercentile(100)).toBe(100);
    expect(toPercentile(55.5)).toBe(55.5);
    for (const v of [-0.1, 100.1, NaN, Infinity, null, undefined, '5']) expect(toPercentile(v)).toBeUndefined();
  });

  it('removes floating-point noise but keeps LeetCode\'s four decimals', () => {
    expect(toPercentile(18.413500000000006)).toBe(18.4135); // seen on live LeetCode
    expect(toPercentile(54.570800000000034)).toBe(54.5708);
    expect(toPercentile(69.1083)).toBe(69.1083);
    expect(toPercentile(100)).toBe(100);
  });
});
