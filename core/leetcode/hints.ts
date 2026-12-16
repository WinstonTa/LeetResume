import type { FinalVerdict } from './verdict';

/**
 * Meeting point between the page's own verdict polling (a free hint) and our
 * capture flow. In the normal case the hint arrives first and our single
 * submissionDetails call is already terminal, so we send no extra polling traffic.
 * If no hint arrives in time the caller falls back to polling.
 */
export class HintBoard {
  private readonly verdicts = new Map<string, FinalVerdict>();
  private readonly waiters = new Map<string, Array<(v: FinalVerdict | null) => void>>();
  private readonly timers = new Map<string, Array<ReturnType<typeof setTimeout>>>();

  post(verdict: FinalVerdict): void {
    this.verdicts.set(verdict.submissionId, verdict);
    for (const timer of this.timers.get(verdict.submissionId) ?? []) clearTimeout(timer);
    this.timers.delete(verdict.submissionId);
    for (const resolve of this.waiters.get(verdict.submissionId) ?? []) resolve(verdict);
    this.waiters.delete(verdict.submissionId);
  }

  /** Resolves with the verdict if one was or becomes available within `ms`, else null. */
  wait(submissionId: string, ms: number): Promise<FinalVerdict | null> {
    const existing = this.verdicts.get(submissionId);
    if (existing) return Promise.resolve(existing);

    return new Promise((resolve) => {
      const list = this.waiters.get(submissionId) ?? [];
      list.push(resolve);
      this.waiters.set(submissionId, list);

      const timer = setTimeout(() => {
        const remaining = (this.waiters.get(submissionId) ?? []).filter((w) => w !== resolve);
        if (remaining.length) this.waiters.set(submissionId, remaining);
        else this.waiters.delete(submissionId);
        resolve(null);
      }, ms);
      const timers = this.timers.get(submissionId) ?? [];
      timers.push(timer);
      this.timers.set(submissionId, timers);
    });
  }

  /** The verdict for an id, if one was posted. */
  get(submissionId: string): FinalVerdict | undefined {
    return this.verdicts.get(submissionId);
  }
}
