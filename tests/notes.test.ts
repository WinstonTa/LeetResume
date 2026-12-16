import { describe, expect, it } from 'vitest';
import { NOTE_LIMITS, mergeNotes, sanitizeNotes } from '../core/notes';

describe('sanitizeNotes', () => {
  it('keeps filled fields and trims them', () => {
    expect(sanitizeNotes({ pattern: '  Hash map ', takeaway: 'Store complements.' })).toEqual({
      pattern: 'Hash map',
      takeaway: 'Store complements.',
    });
  });

  it('returns null when nothing is filled in', () => {
    expect(sanitizeNotes({ pattern: '   ', thoughtProcess: '', approaches: [] })).toBeNull();
    expect(sanitizeNotes(null)).toBeNull();
    expect(sanitizeNotes('text')).toBeNull();
    expect(sanitizeNotes([])).toBeNull();
  });

  it('drops unknown fields and ignores a supplied updatedAt', () => {
    expect(sanitizeNotes({ pattern: 'DP', evil: '<script>', updatedAt: '2000-01-01T00:00:00Z' })).toEqual({ pattern: 'DP' });
  });

  it('caps text to the contract limits', () => {
    const notes = sanitizeNotes({ pattern: 'p'.repeat(500), thoughtProcess: 't'.repeat(20_000), timeComplexity: 'x'.repeat(99) })!;
    expect(notes.pattern).toHaveLength(NOTE_LIMITS.pattern);
    expect(notes.thoughtProcess).toHaveLength(NOTE_LIMITS.thoughtProcess);
    expect(notes.timeComplexity).toHaveLength(NOTE_LIMITS.complexity);
  });

  it('ignores non-string field values', () => {
    expect(sanitizeNotes({ pattern: 5, takeaway: { a: 1 }, thoughtProcess: 'ok' })).toEqual({ thoughtProcess: 'ok' });
  });

  describe('approaches', () => {
    it('keeps valid approaches and discards nameless or malformed ones', () => {
      const notes = sanitizeNotes({
        approaches: [
          { name: 'Brute force', kind: 'brute-force', timeComplexity: 'O(n^2)', summary: 'Try every pair.' },
          { name: '  ' },
          'junk',
          { kind: 'optimal' },
          { name: 'One pass', kind: 'not-a-kind' },
        ],
      });
      expect(notes?.approaches).toEqual([
        { name: 'Brute force', kind: 'brute-force', timeComplexity: 'O(n^2)', summary: 'Try every pair.' },
        { name: 'One pass' },
      ]);
    });

    it('keeps at most six', () => {
      const approaches = Array.from({ length: 10 }, (_, i) => ({ name: `A${i}` }));
      expect(sanitizeNotes({ approaches })?.approaches).toHaveLength(NOTE_LIMITS.approaches);
    });
  });
});

describe('mergeNotes', () => {
  const NOW = Date.UTC(2026, 11, 15, 14, 0, 0);

  it('stamps updatedAt', () => {
    expect(mergeNotes(undefined, { pattern: 'DP' }, NOW)).toEqual({ pattern: 'DP', updatedAt: '2026-12-15T14:00:00.000Z' });
  });

  it('lets new fields replace old ones and keeps the rest', () => {
    const merged = mergeNotes({ pattern: 'Old', takeaway: 'Keep me', updatedAt: '2020-01-01T00:00:00.000Z' }, { pattern: 'New' }, NOW);
    expect(merged).toEqual({ pattern: 'New', takeaway: 'Keep me', updatedAt: '2026-12-15T14:00:00.000Z' });
  });
});
