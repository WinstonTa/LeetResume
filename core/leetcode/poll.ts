import { PENDING_STATUS_CODE, type Parsed } from './graphql';
import type { SubmissionDetails } from './types';

export interface PollDeps {
  fetchDetails(submissionId: string): Promise<Parsed<SubmissionDetails>>;
  sleep(ms: number): Promise<void>;
  /** Milliseconds, monotonic enough for a timeout. */
  now(): number;
}

export type PollResult =
  | { status: 'done'; details: SubmissionDetails }
  | { status: 'timeout' }
  | { status: 'failed'; message: string };

/**
 * Polls submissionDetails until the judge is done. A result is "done" once the
 * status is anything other than the pending code (16), so an unfamiliar new
 * status still terminates instead of spinning until the timeout. Transient
 * problems (network error, empty details) are retried; a GraphQL error or a
 * malformed response means the contract with LeetCode changed, so we stop.
 */
export async function pollSubmission(
  submissionId: string,
  deps: PollDeps,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<PollResult> {
  const intervalMs = opts.intervalMs ?? 1500;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const start = deps.now();

  for (;;) {
    try {
      const r = await deps.fetchDetails(submissionId);
      if (r.ok) {
        if (r.value.statusCode !== PENDING_STATUS_CODE) return { status: 'done', details: r.value };
      } else if (r.reason !== 'not-ready') {
        return { status: 'failed', message: `${r.reason}: ${r.message}` };
      }
    } catch {
      // Network blip: fall through and retry until the timeout.
    }
    if (deps.now() - start >= timeoutMs) return { status: 'timeout' };
    await deps.sleep(intervalMs);
  }
}
