const MAX_RECORDED_FAILURES = 20;

interface Session {
  openedAt?: number;
  /** Statuses of recent failures, capped so the index stays small. */
  failures: string[];
  /** True number of failures, never capped. */
  failureCount: number;
}

const freshSession = (): Session => ({ failures: [], failureCount: 0 });

/**
 * Counts failed attempts per problem until the next accept, which closes the
 * session. State is in memory, so a page reload starts a fresh session.
 */
export class AttemptTracker {
  private readonly sessions = new Map<string, Session>();

  constructor(private readonly nowSec: () => number) {}

  /** The user opened the problem page. Starts the elapsed-time clock if not already running. */
  open(slug: string): void {
    const session = this.sessions.get(slug) ?? freshSession();
    session.openedAt ??= this.nowSec();
    this.sessions.set(slug, session);
  }

  recordFailure(slug: string, status: string): void {
    const session = this.sessions.get(slug) ?? freshSession();
    session.failureCount += 1;
    if (session.failures.length < MAX_RECORDED_FAILURES) session.failures.push(status);
    this.sessions.set(slug, session);
  }

  /** An accept happened: report this session's stats and start over. */
  complete(slug: string): { attempts: number; failedStatuses: string[]; elapsedSec?: number } {
    const session = this.sessions.get(slug) ?? freshSession();
    this.sessions.delete(slug);
    return {
      attempts: session.failureCount + 1,
      failedStatuses: session.failures,
      ...(session.openedAt !== undefined ? { elapsedSec: Math.max(0, this.nowSec() - session.openedAt) } : {}),
    };
  }
}
