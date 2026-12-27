// Parsing of the page's own verdict polling (the /v2/check/ response body).
// The body is untrusted: it is used as a hint to start the authoritative
// submissionDetails lookup, never as the source of stored solution data.

export interface FinalVerdict {
  submissionId: string;
  statusCode: number;
  statusMsg: string;
  accepted: boolean;
  lang?: string;
  runtimePercentile?: number;
  memoryPercentile?: number;
  /** Unix seconds the judge finished (from task_finish_time, which is milliseconds). */
  judgedAtSec?: number;
  /** How far a run got, e.g. 50 of 66. Null for compile errors. */
  testsPassed?: number;
  testsTotal?: number;
}

export type CheckResult =
  | { kind: 'pending' }
  | ({ kind: 'final' } & FinalVerdict)
  | { kind: 'unrecognized' };

export const STATUS_ACCEPTED = 10;

/** Human labels for the status codes we have seen LeetCode use. */
export const STATUS_LABELS: Readonly<Record<number, string>> = {
  10: 'Accepted',
  11: 'Wrong Answer',
  12: 'Memory Limit Exceeded',
  13: 'Output Limit Exceeded',
  14: 'Time Limit Exceeded',
  15: 'Runtime Error',
  20: 'Compile Error',
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * A percentile in [0, 100]; null (LeetCode sends it for failed runs) and junk become undefined.
 * Rounded to 4 decimals, LeetCode's own precision: it sometimes sends float noise such as
 * 18.413500000000006, which would otherwise be stored and shown verbatim.
 */
export function toPercentile(v: unknown): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) return undefined;
  return Math.round(v * 1e4) / 1e4;
}

/** A test tally that makes sense (0 <= passed <= total, total > 0), or nothing. */
export function toTestCounts(passed: unknown, total: unknown): { testsPassed?: number; testsTotal?: number } {
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  return whole(passed) && whole(total) && total > 0 && passed <= total ? { testsPassed: passed, testsTotal: total } : {};
}

/**
 * @param body parsed JSON of a check response
 * @param expectedId submission id from the request URL, used if the body omits it
 */
export function parseCheckBody(body: unknown, expectedId?: string): CheckResult {
  if (!isRecord(body)) return { kind: 'unrecognized' };

  if (body.state === 'PENDING' || body.state === 'STARTED') return { kind: 'pending' };
  if (body.state !== 'SUCCESS') return { kind: 'unrecognized' };

  const { status_code: statusCode, status_msg: statusMsg } = body;
  if (typeof statusCode !== 'number' || !Number.isInteger(statusCode)) return { kind: 'unrecognized' };
  if (typeof statusMsg !== 'string' || statusMsg.length === 0 || statusMsg.length > 100) {
    return { kind: 'unrecognized' };
  }

  const rawId = body.submission_id ?? expectedId;
  const submissionId = typeof rawId === 'number' ? String(rawId) : rawId;
  if (typeof submissionId !== 'string' || !/^\d+$/.test(submissionId)) return { kind: 'unrecognized' };

  const finish = body.task_finish_time;
  return {
    kind: 'final',
    submissionId,
    statusCode,
    statusMsg,
    accepted: statusCode === STATUS_ACCEPTED && statusMsg === 'Accepted',
    lang: typeof body.lang === 'string' ? body.lang : undefined,
    runtimePercentile: toPercentile(body.runtime_percentile),
    memoryPercentile: toPercentile(body.memory_percentile),
    judgedAtSec: typeof finish === 'number' && Number.isFinite(finish) && finish > 0 ? Math.floor(finish / 1000) : undefined,
    ...toTestCounts(body.total_correct, body.total_testcases),
  };
}
