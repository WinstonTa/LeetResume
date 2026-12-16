import { describe, expect, it } from 'vitest';
import { LogBuffer, buildReport, formatArg, summarizeQueue } from '../core/diagnostics';

describe('formatArg', () => {
  it('passes strings through and describes errors', () => {
    expect(formatArg('hello')).toBe('hello');
    expect(formatArg(new TypeError('boom'))).toBe('TypeError: boom');
    expect(formatArg(undefined)).toBe('undefined');
  });

  it('serialises objects but never the code field, at any depth', () => {
    const text = formatArg({ status: 'accepted', solve: { slug: 'two-sum', code: 'SECRET SOURCE' } });
    expect(text).toContain('two-sum');
    expect(text).not.toContain('SECRET SOURCE');
    expect(text).toContain('[omitted]');
  });

  it('truncates long values', () => {
    const text = formatArg('x'.repeat(1000), 50);
    expect(text).toHaveLength(51);
    expect(text.endsWith('…')).toBe(true);
  });

  it('survives values JSON cannot serialise', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => formatArg(circular)).not.toThrow();
    expect(() => formatArg(10n)).not.toThrow();
  });
});

describe('LogBuffer', () => {
  it('formats lines with a time and level', () => {
    const buffer = new LogBuffer(10, () => Date.UTC(2026, 11, 15, 14, 0, 1, 123));
    buffer.add('info', ['captured', 'two-sum']);
    buffer.add('warn', ['slow']);
    expect(buffer.lines()).toEqual(['14:00:01.123 INFO captured two-sum', '14:00:01.123 WARN slow']);
  });

  it('keeps only the newest lines once full', () => {
    const buffer = new LogBuffer(3);
    for (let i = 1; i <= 5; i++) buffer.add('info', [`line ${i}`]);
    expect(buffer.size).toBe(3);
    expect(buffer.lines().map((l) => l.slice(-6))).toEqual(['line 3', 'line 4', 'line 5']);
  });
});

describe('summarizeQueue', () => {
  const solve = {
    slug: 'two-sum',
    lang: 'python3',
    submissionId: '2217703741',
    attempts: 2,
    failedStatuses: ['Wrong Answer'],
    runtimePercentile: 69.1,
    memoryPercentile: 54.6,
    percentilesAt: 1797343243,
    submittedAt: 1797343240,
    elapsedSec: 59,
    code: 'SECRET SOURCE',
  };

  it('describes a solve without ever including its code', () => {
    const lines = summarizeQueue({ '2217703741': solve });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('two-sum | python3 | submission 2217703741 | attempts 2 | elapsed 59s | failed: Wrong Answer');
    expect(lines[0]).toContain('elapsed 59s');
    expect(lines[0]).toContain('runtime 69.1%');
    expect(lines[0]).toContain('percentiles at 2026-12-15T14:00:43.000Z'); // 1797343243
    expect(lines[0]).toContain('submitted 2026-12-15T14:00:40.000Z'); // 1797343240
    expect(lines.join('\n')).not.toContain('SECRET SOURCE');
  });

  it('orders by submission time', () => {
    const lines = summarizeQueue({ b: { ...solve, slug: 'later', submittedAt: 200 }, a: { ...solve, slug: 'earlier', submittedAt: 100 } });
    expect(lines[0]).toContain('earlier');
    expect(lines[1]).toContain('later');
  });

  it.each([undefined, null, 5, 'x', [], {}])('reports %j as empty', (raw) => {
    expect(summarizeQueue(raw)).toEqual(['(empty)']);
  });

  it('tolerates malformed entries', () => {
    expect(() => summarizeQueue({ a: 5, b: null, c: { attempts: 'x', failedStatuses: [1, 'ok'] } })).not.toThrow();
  });
});

describe('buildReport', () => {
  const info = {
    version: '0.0.0',
    mode: 'development',
    path: '/problems/two-sum/',
    now: Date.UTC(2026, 11, 15, 14, 0, 5),
    userAgent: 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36',
  };

  it('has header, queue and log sections', () => {
    const buffer = new LogBuffer(10, () => Date.UTC(2026, 11, 15, 14, 0, 1));
    buffer.add('info', ['ready']);
    const report = buildReport(info, buffer, undefined);
    expect(report).toContain('version: 0.0.0 (development build)');
    expect(report).toContain('browser: Chrome/143.0.0.0');
    expect(report).toContain('--- queued solves (0) ---');
    expect(report).toContain('(empty)');
    expect(report).toContain('--- log (1 lines) ---');
    expect(report).toContain('INFO ready');
  });

  it('counts queued solves and omits the full user agent', () => {
    const report = buildReport(info, new LogBuffer(), { x: { slug: 'two-sum', lang: 'cpp', submissionId: '1', attempts: 1, submittedAt: 5 } });
    expect(report).toContain('--- queued solves (1) ---');
    expect(report).not.toContain('Mozilla');
  });
});
