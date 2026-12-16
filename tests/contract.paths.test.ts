import { describe, expect, it } from 'vitest';
import { isValidTimeZone, localDate } from '../core/contract/dates';
import { extensionFor, problemDir, solutionPath } from '../core/contract/paths';

describe('paths', () => {
  it('zero-pads numeric ids so GitHub sorts folders', () => {
    expect(problemDir('1', 'two-sum')).toBe('problems/0001-two-sum');
    expect(problemDir('1143', 'longest-common-subsequence')).toBe('problems/1143-longest-common-subsequence');
  });

  it('slugifies non-numeric ids', () => {
    expect(problemDir('LCP 01', 'guess-numbers')).toBe('problems/lcp-01-guess-numbers');
  });

  it('falls back to the slug when the id has no usable characters', () => {
    expect(problemDir('???', 'weird')).toBe('problems/weird');
    expect(problemDir('', 'weird')).toBe('problems/weird');
  });

  it('maps languages to extensions', () => {
    expect(extensionFor('python3')).toBe('py');
    expect(extensionFor('golang')).toBe('go');
    expect(extensionFor('mysql')).toBe('sql');
    expect(extensionFor('postgresql')).toBe('sql');
  });

  it('uses txt for languages it does not know, never throwing', () => {
    expect(extensionFor('brainfuck')).toBe('txt');
    expect(extensionFor('')).toBe('txt');
  });

  it('builds full solution paths', () => {
    expect(solutionPath('1', 'two-sum', 'python3')).toBe('problems/0001-two-sum/solution.py');
    expect(solutionPath('1', 'two-sum', 'cpp')).toBe('problems/0001-two-sum/solution.cpp');
  });
});

describe('dates', () => {
  it('puts a 6pm Los Angeles solve on the local day, not the UTC day', () => {
    // 2026-12-15T02:00:00Z is 2026-12-14 18:00 in Los Angeles (PST, UTC-8).
    const at = Date.UTC(2026, 11, 15, 2, 0, 0) / 1000;
    expect(localDate(at, 'America/Los_Angeles')).toBe('2026-12-14');
    expect(localDate(at, 'UTC')).toBe('2026-12-15');
  });

  it('handles daylight saving (PDT, UTC-7)', () => {
    const at = Date.UTC(2026, 6, 5, 6, 30, 0) / 1000; // 23:30 on July 4 in LA
    expect(localDate(at, 'America/Los_Angeles')).toBe('2026-07-04');
  });

  it('handles zones ahead of UTC', () => {
    const at = Date.UTC(2026, 11, 14, 20, 0, 0) / 1000; // 05:00 next day in Tokyo
    expect(localDate(at, 'Asia/Tokyo')).toBe('2026-12-15');
  });

  it('validates timezone names', () => {
    expect(isValidTimeZone('America/Los_Angeles')).toBe(true);
    expect(isValidTimeZone('UTC')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });
});
