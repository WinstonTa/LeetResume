import { describe, expect, it } from 'vitest';
import { README_END, README_START, compareFrontendId, mergeReadme, renderReadmeBlock } from '../core/sync/readme';
import { applySolves, emptyIndex } from '../core/sync/index-update';
import { makeSolve } from './helpers';

const NOW = Date.UTC(2026, 11, 16);

function sampleIndex() {
  return applySolves(
    emptyIndex('America/Los_Angeles', NOW),
    [
      makeSolve(),
      makeSolve({ submissionId: '2', slug: 'median-of-two-sorted-arrays', frontendId: '4', title: 'Median of Two Sorted Arrays', difficulty: 'Hard', tags: ['Array', 'Binary Search'], submittedAt: 1797343240 + 100, percentilesAt: 1797343240 + 103 }),
    ],
    NOW,
  ).index;
}

describe('compareFrontendId', () => {
  it('sorts numerically, then non-numeric ids', () => {
    expect(['10', '2', 'LCP 01', '1'].sort(compareFrontendId)).toEqual(['1', '2', '10', 'LCP 01']);
  });
});

describe('renderReadmeBlock', () => {
  const block = renderReadmeBlock(sampleIndex());

  it('is wrapped in the markers', () => {
    expect(block.startsWith(README_START)).toBe(true);
    expect(block.endsWith(README_END)).toBe(true);
  });

  it('summarises counts and the last solve', () => {
    expect(block).toContain('**2 solved** · Easy 1 · Medium 0 · Hard 1');
    expect(block).toContain('Last solved: [Median of Two Sorted Arrays](https://leetcode.com/problems/median-of-two-sorted-arrays/)');
  });

  const rowsOf = (text: string) => text.split('\n').filter((l) => /^\| \d/.test(l));

  it('lists the most recently solved problem first, with links to the solution files', () => {
    const rows = rowsOf(block);
    expect(rows[0]).toContain('| 4 |');
    expect(rows[1]).toContain('| 1 | [Two Sum](https://leetcode.com/problems/two-sum/) | Easy | Array, Hash Table | [python3](problems/0001-two-sum/solution.py) | 1 | 2026-12-15 |');
  });

  it('moves a problem solved again to the top and counts its solves', () => {
    const again = applySolves(sampleIndex(), [makeSolve({ submissionId: '3', submittedAt: 1797343240 + 86_400, percentilesAt: 1797343240 + 86_400 })], NOW).index;
    const rows = rowsOf(renderReadmeBlock(again));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('[Two Sum]');
    expect(rows[0]).toContain('| 2 | 2026-12-16 |');
  });

  it('orders solves made at the same moment by problem number', () => {
    const tied = applySolves(emptyIndex('UTC', NOW), [makeSolve({ submissionId: '9', slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers' }), makeSolve()], NOW).index;
    expect(rowsOf(renderReadmeBlock(tied))[0]).toContain('[Two Sum]');
  });

  it('escapes table-breaking characters in titles and tags', () => {
    const idx = sampleIndex();
    idx.problems['two-sum']!.title = 'A | B\nC';
    idx.problems['two-sum']!.tags = ['x|y'];
    const out = renderReadmeBlock(idx);
    expect(out).toContain('[A \\| B C]');
    expect(out).toContain('x\\|y');
  });

  it('renders an empty index without rows', () => {
    const out = renderReadmeBlock(emptyIndex('UTC', NOW));
    expect(out).toContain('**0 solved**');
  });

  it('is deterministic', () => {
    expect(renderReadmeBlock(sampleIndex())).toBe(block);
  });
});

describe('mergeReadme', () => {
  const block = renderReadmeBlock(sampleIndex());
  const text = (r: ReturnType<typeof mergeReadme>) => {
    if (!r.ok) throw new Error(r.reason);
    return r.text;
  };

  it('creates a README when none exists', () => {
    const out = text(mergeReadme(null, block));
    expect(out.startsWith('# LeetCode Solutions')).toBe(true);
    expect(out).toContain(block);
  });

  it('appends below an existing README that has no markers, leaving it intact', () => {
    const mine = '# My notes\n\nHand-written intro.\n';
    const out = text(mergeReadme(mine, block));
    expect(out.startsWith('# My notes\n\nHand-written intro.')).toBe(true);
    expect(out).toContain(block);
  });

  it('replaces only what is between the markers', () => {
    const existing = `# Mine\n\nIntro\n\n${README_START}\nOLD\n${README_END}\n\nFooter I wrote\n`;
    const out = text(mergeReadme(existing, block));
    expect(out).not.toContain('OLD');
    expect(out.startsWith('# Mine\n\nIntro\n\n')).toBe(true);
    expect(out.endsWith('\n\nFooter I wrote\n')).toBe(true);
  });

  it('is idempotent', () => {
    const once = text(mergeReadme('# Mine\n', block));
    expect(text(mergeReadme(once, block))).toBe(once);
  });

  it('keeps CRLF line endings', () => {
    const out = text(mergeReadme('# Mine\r\n\r\nText\r\n', block));
    expect(out).not.toMatch(/[^\r]\n/);
  });

  it.each([
    ['only a start marker', `a\n${README_START}\nb`],
    ['only an end marker', `a\n${README_END}\nb`],
    ['duplicate blocks', `${README_START}\n${README_END}\n${README_START}\n${README_END}`],
    ['markers out of order', `${README_END}\nx\n${README_START}`],
  ])('refuses %s and does not guess', (_name, existing) => {
    const r = mergeReadme(existing, block);
    expect(r.ok).toBe(false);
  });

  it('handles an empty existing README', () => {
    expect(text(mergeReadme('', block))).toBe(`${block}\n`);
  });
});
