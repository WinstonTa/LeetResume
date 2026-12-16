// Pure helpers behind the debug "Copy LeetResume log" button. Nothing here may
// reveal a user's code, so the report holds statuses, ids and counts only.

export type LogLevel = 'info' | 'warn';

/** Object keys whose values are never written to the log. */
const REDACTED_KEYS = new Set(['code']);

export function formatArg(value: unknown, maxLength = 400): string {
  let text: string;
  if (typeof value === 'string') text = value;
  else if (value instanceof Error) text = `${value.name}: ${value.message}`;
  else if (value === undefined) text = 'undefined';
  else {
    try {
      text = JSON.stringify(value, (key, v: unknown) => (REDACTED_KEYS.has(key) ? '[omitted]' : v)) ?? String(value);
    } catch {
      text = String(value);
    }
  }
  return text.length > maxLength ? `${text.slice(0, maxLength)}…` : text;
}

interface Entry {
  at: number;
  level: LogLevel;
  text: string;
}

/** Fixed-size log: the newest `max` lines survive. */
export class LogBuffer {
  private entries: Entry[] = [];

  constructor(
    private readonly max = 200,
    private readonly now: () => number = Date.now,
  ) {}

  add(level: LogLevel, args: unknown[]): void {
    this.entries.push({ at: this.now(), level, text: args.map((a) => formatArg(a)).join(' ') });
    if (this.entries.length > this.max) this.entries.shift();
  }

  get size(): number {
    return this.entries.length;
  }

  lines(): string[] {
    return this.entries.map((e) => `${new Date(e.at).toISOString().slice(11, 23)} ${e.level.toUpperCase().padEnd(4)} ${e.text}`);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** One line per queued solve: identity, outcome stats and timing, never the code. */
export function summarizeQueue(raw: unknown): string[] {
  if (!isRecord(raw)) return ['(empty)'];
  const solves = Object.values(raw).filter(isRecord);
  if (solves.length === 0) return ['(empty)'];

  return solves
    .sort((a, b) => (num(a.submittedAt) ?? 0) - (num(b.submittedAt) ?? 0))
    .map((s) => {
      const parts = [
        typeof s.slug === 'string' ? s.slug : '?',
        typeof s.lang === 'string' ? s.lang : '?',
        `submission ${typeof s.submissionId === 'string' ? s.submissionId : '?'}`,
        `attempts ${num(s.attempts) ?? '?'}`,
      ];
      const elapsed = num(s.elapsedSec);
      if (elapsed !== undefined) parts.push(`elapsed ${elapsed}s`);
      const failed = Array.isArray(s.failedStatuses) ? s.failedStatuses.filter((f) => typeof f === 'string') : [];
      if (failed.length) parts.push(`failed: ${failed.join(', ')}`);
      const rp = num(s.runtimePercentile);
      const mp = num(s.memoryPercentile);
      if (rp !== undefined) parts.push(`runtime ${rp}%`);
      if (mp !== undefined) parts.push(`memory ${mp}%`);
      const pa = num(s.percentilesAt);
      if (pa !== undefined) parts.push(`percentiles at ${new Date(pa * 1000).toISOString()}`);
      const at = num(s.submittedAt);
      if (at !== undefined) parts.push(`submitted ${new Date(at * 1000).toISOString()}`);
      return `- ${parts.join(' | ')}`;
    });
}

export interface ReportInfo {
  version: string;
  mode: string;
  path: string;
  /** Milliseconds since the epoch. */
  now: number;
  userAgent: string;
}

export function buildReport(info: ReportInfo, buffer: LogBuffer, queueRaw: unknown): string {
  const chrome = /Chrome\/[\d.]+/.exec(info.userAgent)?.[0] ?? 'unknown browser';
  const queue = summarizeQueue(queueRaw);
  const queueCount = queue[0] === '(empty)' ? 0 : queue.length;
  return [
    'LeetResume diagnostics',
    `version: ${info.version} (${info.mode} build)`,
    `page: ${info.path}`,
    `time: ${new Date(info.now).toISOString()}`,
    `browser: ${chrome}`,
    '',
    `--- queued solves (${queueCount}) ---`,
    ...queue,
    '',
    `--- log (${buffer.size} lines) ---`,
    ...buffer.lines(),
  ].join('\n');
}
