// Deterministic fixture generator. Run with `pnpm fixtures`.
// Output is committed so both repos test against identical data.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localDate } from '../core/contract/dates';
import { attemptPath, solutionPath } from '../core/contract/paths';
import type { ActivityEntry, Difficulty, LeetcodeIndex, Notes, Problem } from '../core/contract/types';

const TZ = 'America/Los_Angeles';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');

// ---- seeded PRNG so output is stable between runs -------------------------
function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261214);
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

// ---- real problems (frontendId, slug, title, difficulty, tags) -------------
type Seed = [string, string, string, Difficulty, string[]];
const REAL: Seed[] = [
  ['1', 'two-sum', 'Two Sum', 'Easy', ['Array', 'Hash Table']],
  ['2', 'add-two-numbers', 'Add Two Numbers', 'Medium', ['Linked List', 'Math', 'Recursion']],
  ['3', 'longest-substring-without-repeating-characters', 'Longest Substring Without Repeating Characters', 'Medium', ['Hash Table', 'String', 'Sliding Window']],
  ['11', 'container-with-most-water', 'Container With Most Water', 'Medium', ['Array', 'Two Pointers', 'Greedy']],
  ['15', '3sum', '3Sum', 'Medium', ['Array', 'Two Pointers', 'Sorting']],
  ['20', 'valid-parentheses', 'Valid Parentheses', 'Easy', ['String', 'Stack']],
  ['21', 'merge-two-sorted-lists', 'Merge Two Sorted Lists', 'Easy', ['Linked List', 'Recursion']],
  ['33', 'search-in-rotated-sorted-array', 'Search in Rotated Sorted Array', 'Medium', ['Array', 'Binary Search']],
  ['46', 'permutations', 'Permutations', 'Medium', ['Array', 'Backtracking']],
  ['49', 'group-anagrams', 'Group Anagrams', 'Medium', ['Array', 'Hash Table', 'String', 'Sorting']],
  ['53', 'maximum-subarray', 'Maximum Subarray', 'Medium', ['Array', 'Divide and Conquer', 'Dynamic Programming']],
  ['56', 'merge-intervals', 'Merge Intervals', 'Medium', ['Array', 'Sorting']],
  ['70', 'climbing-stairs', 'Climbing Stairs', 'Easy', ['Math', 'Dynamic Programming', 'Memoization']],
  ['72', 'edit-distance', 'Edit Distance', 'Medium', ['String', 'Dynamic Programming']],
  ['76', 'minimum-window-substring', 'Minimum Window Substring', 'Hard', ['Hash Table', 'String', 'Sliding Window']],
  ['84', 'largest-rectangle-in-histogram', 'Largest Rectangle in Histogram', 'Hard', ['Array', 'Stack', 'Monotonic Stack']],
  ['94', 'binary-tree-inorder-traversal', 'Binary Tree Inorder Traversal', 'Easy', ['Stack', 'Tree', 'Depth-First Search', 'Binary Tree']],
  ['98', 'validate-binary-search-tree', 'Validate Binary Search Tree', 'Medium', ['Tree', 'Depth-First Search', 'Binary Search Tree', 'Binary Tree']],
  ['102', 'binary-tree-level-order-traversal', 'Binary Tree Level Order Traversal', 'Medium', ['Tree', 'Breadth-First Search', 'Binary Tree']],
  ['121', 'best-time-to-buy-and-sell-stock', 'Best Time to Buy and Sell Stock', 'Easy', ['Array', 'Dynamic Programming']],
  ['125', 'valid-palindrome', 'Valid Palindrome', 'Easy', ['Two Pointers', 'String']],
  ['141', 'linked-list-cycle', 'Linked List Cycle', 'Easy', ['Hash Table', 'Linked List', 'Two Pointers']],
  ['146', 'lru-cache', 'LRU Cache', 'Medium', ['Hash Table', 'Linked List', 'Design', 'Doubly-Linked List']],
  ['153', 'find-minimum-in-rotated-sorted-array', 'Find Minimum in Rotated Sorted Array', 'Medium', ['Array', 'Binary Search']],
  ['200', 'number-of-islands', 'Number of Islands', 'Medium', ['Array', 'Depth-First Search', 'Breadth-First Search', 'Union Find', 'Matrix']],
  ['206', 'reverse-linked-list', 'Reverse Linked List', 'Easy', ['Linked List', 'Recursion']],
  ['207', 'course-schedule', 'Course Schedule', 'Medium', ['Depth-First Search', 'Breadth-First Search', 'Graph', 'Topological Sort']],
  ['208', 'implement-trie-prefix-tree', 'Implement Trie (Prefix Tree)', 'Medium', ['Hash Table', 'String', 'Design', 'Trie']],
  ['215', 'kth-largest-element-in-an-array', 'Kth Largest Element in an Array', 'Medium', ['Array', 'Sorting', 'Heap (Priority Queue)', 'Quickselect']],
  ['238', 'product-of-array-except-self', 'Product of Array Except Self', 'Medium', ['Array', 'Prefix Sum']],
  ['239', 'sliding-window-maximum', 'Sliding Window Maximum', 'Hard', ['Array', 'Queue', 'Sliding Window', 'Monotonic Queue']],
  ['295', 'find-median-from-data-stream', 'Find Median from Data Stream', 'Hard', ['Two Pointers', 'Design', 'Heap (Priority Queue)', 'Data Stream']],
  ['322', 'coin-change', 'Coin Change', 'Medium', ['Array', 'Dynamic Programming', 'Breadth-First Search']],
  ['347', 'top-k-frequent-elements', 'Top K Frequent Elements', 'Medium', ['Array', 'Hash Table', 'Heap (Priority Queue)', 'Bucket Sort']],
  ['560', 'subarray-sum-equals-k', 'Subarray Sum Equals K', 'Medium', ['Array', 'Hash Table', 'Prefix Sum']],
  ['704', 'binary-search', 'Binary Search', 'Easy', ['Array', 'Binary Search']],
  ['743', 'network-delay-time', 'Network Delay Time', 'Medium', ['Graph', 'Heap (Priority Queue)', 'Shortest Path']],
  ['1143', 'longest-common-subsequence', 'Longest Common Subsequence', 'Medium', ['String', 'Dynamic Programming']],
  // Non-numeric id on purpose: exercises folder naming and sort fallbacks.
  ['LCP 01', 'guess-numbers', 'Guess Numbers', 'Easy', ['Array']],
];

// ---- hand-written notes for the featured problems --------------------------
const RICH_NOTES: Record<string, Notes> = {
  'two-sum': {
    pattern: 'hash-map',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(n)',
    takeaway: 'Store each value\'s index as you scan; look up the complement instead of re-scanning.',
    thoughtProcess:
      'First instinct was two nested loops, O(n^2).\n\nThe repeated work is "have I seen target - x before?". A hash map answers that in O(1), so one pass is enough.\n\nEdge case: the same element must not be used twice, so check the map *before* inserting the current value.',
    approaches: [
      { name: 'Nested loops', kind: 'brute-force', timeComplexity: 'O(n^2)', spaceComplexity: 'O(1)', summary: 'Check every pair.' },
      { name: 'One-pass hash map', kind: 'optimal', timeComplexity: 'O(n)', spaceComplexity: 'O(n)', summary: 'Look up the complement while scanning.' },
    ],
  },
  'valid-parentheses': {
    pattern: 'stack',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(n)',
    takeaway: 'Nesting means last-opened must be first-closed, which is exactly a stack.',
    thoughtProcess:
      'Counting brackets fails on "([)]": counts balance but nesting is wrong.\n\nWhat matters is *order*, and the most recent unmatched opener must close first: LIFO, so a stack.',
  },
  'merge-intervals': {
    pattern: 'sorting',
    timeComplexity: 'O(n log n)',
    spaceComplexity: 'O(n)',
    takeaway: 'Sort by start; then overlap is only ever a comparison with the last merged interval.',
    thoughtProcess:
      'Unsorted, any interval may overlap any other. Sorting by start turns it into a single sweep: if the next start is <= the current end, extend the end with max(); otherwise begin a new interval.\n\nGotcha: use max() on the end, since one interval can fully contain the next.',
  },
  'longest-substring-without-repeating-characters': {
    pattern: 'sliding-window',
    timeComplexity: 'O(n)',
    spaceComplexity: 'O(k)',
    takeaway: 'Keep a window with no repeats; on a duplicate, jump the left edge past its previous index.',
    thoughtProcess:
      'Brute force checks every substring, O(n^3). A window that only grows right and shrinks from the left cuts that to one pass.\n\nStoring last-seen index per character lets the left edge jump instead of creeping.',
    approaches: [
      { name: 'Check all substrings', kind: 'brute-force', timeComplexity: 'O(n^3)', spaceComplexity: 'O(k)' },
      { name: 'Sliding window + last-seen map', kind: 'optimal', timeComplexity: 'O(n)', spaceComplexity: 'O(k)' },
    ],
  },
  'lru-cache': {
    pattern: 'design',
    timeComplexity: 'O(1)',
    spaceComplexity: 'O(capacity)',
    takeaway: 'Hash map for lookup plus a doubly linked list for recency order gives O(1) get and put.',
    thoughtProcess:
      'Need O(1) lookup *and* O(1) "move to most recent" and "evict oldest". A map alone cannot order; a list alone cannot look up.\n\nCombine them: the map stores key -> list node. Sentinel head/tail nodes remove all the null-pointer edge cases.',
  },
  'number-of-islands': {
    pattern: 'dfs',
    timeComplexity: 'O(m*n)',
    spaceComplexity: 'O(m*n)',
    takeaway: 'Flood-fill each unvisited land cell once and count the fills.',
  },
  'coin-change': {
    pattern: 'dynamic-programming',
    timeComplexity: 'O(amount * coins)',
    spaceComplexity: 'O(amount)',
    takeaway: 'Greedy fails for arbitrary coin sets; build the minimum count bottom-up per amount.',
    thoughtProcess:
      'Greedy (largest coin first) breaks on coins [1,3,4], amount 6: it gives 4+1+1 but 3+3 is better.\n\nThe subproblem is "fewest coins for amount a", and dp[a] = 1 + min(dp[a - c]).',
  },
  'minimum-window-substring': {
    pattern: 'sliding-window',
    timeComplexity: 'O(n + m)',
    spaceComplexity: 'O(m)',
    takeaway: 'Expand until the window is valid, then shrink from the left while it stays valid.',
  },
};
const FEATURED = new Set(Object.keys(RICH_NOTES));

const PATTERNS = ['hash-map', 'two-pointers', 'sliding-window', 'binary-search', 'dfs', 'bfs', 'dynamic-programming', 'backtracking', 'stack', 'heap', 'union-find', 'topological-sort', 'prefix-sum', 'greedy', 'trie'] as const;
const COMPLEXITIES = ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)', 'O(n^2)'] as const;
const TAG_POOL = ['Array', 'String', 'Hash Table', 'Dynamic Programming', 'Math', 'Sorting', 'Greedy', 'Tree', 'Graph', 'Stack', 'Binary Search', 'Two Pointers', 'Heap (Priority Queue)', 'Backtracking'];
const FAIL_POOL = ['Wrong Answer', 'Time Limit Exceeded', 'Runtime Error', 'Memory Limit Exceeded', 'Compile Error'];

// ---- build the problem pool -------------------------------------------------
interface Entry { slug: string; frontendId: string; title: string; difficulty: Difficulty; tags: string[] }
const pool: Entry[] = REAL.map(([frontendId, slug, title, difficulty, tags]) => ({ slug, frontendId, title, difficulty, tags }));
for (let n = pool.length + 1; pool.length < 150; n++) {
  const num = 2000 + n;
  const r = rand();
  pool.push({
    slug: `practice-problem-${num}`,
    frontendId: String(num),
    title: `Practice Problem ${num}`,
    difficulty: r < 0.3 ? 'Easy' : r < 0.85 ? 'Medium' : 'Hard',
    tags: [...new Set([pick(TAG_POOL), pick(TAG_POOL)])],
  });
}
// Stable shuffle so featured problems are spread through the timeline.
const queue = [...pool].sort(() => rand() - 0.5);

// ---- simulate ~6 months of activity ----------------------------------------
const problems: Record<string, Problem> = {};
const activity: ActivityEntry[] = [];
const solved: string[] = [];
let submissionCounter = 0;

function solve(entry: Entry, at: number, lang: string) {
  const submissionId = String(1_400_000_000 + ++submissionCounter * 37 + int(0, 30));
  const attempts = 1 + (rand() < 0.35 ? int(1, 3) : 0);
  const existing = problems[entry.slug];
  const solutionEntry = {
    path: solutionPath(entry.frontendId, entry.slug, lang),
    submittedAt: at,
    submissionId,
    runtime: `${int(0, 180)} ms`,
    memory: `${(10 + rand() * 30).toFixed(1)} MB`,
    runtimePercentile: Math.round(rand() * 10000) / 100,
    memoryPercentile: Math.round(rand() * 10000) / 100,
    percentilesAt: at,
  };
  if (existing) {
    existing.solutions[lang] = solutionEntry;
  } else {
    const rich = RICH_NOTES[entry.slug];
    const notes: Notes | undefined =
      rich ??
      (rand() < 0.5
        ? {
            pattern: pick(PATTERNS),
            timeComplexity: pick(COMPLEXITIES),
            spaceComplexity: pick(COMPLEXITIES),
            takeaway: `Key idea for ${entry.title}.`,
          }
        : undefined);
    problems[entry.slug] = {
      frontendId: entry.frontendId,
      title: entry.title,
      difficulty: entry.difficulty,
      tags: entry.tags,
      featured: FEATURED.has(entry.slug),
      solutions: { [lang]: solutionEntry },
      ...(notes ? { notes } : {}),
    };
    solved.push(entry.slug);
  }
  activity.push({
    slug: entry.slug,
    date: localDate(at, TZ),
    at,
    lang,
    submissionId,
    attempts,
    ...(attempts > 1 ? { failedStatuses: Array.from({ length: attempts - 1 }, () => pick(FAIL_POOL)) } : {}),
    elapsedSec: int(300, 4800),
    path: attemptPath(entry.frontendId, entry.slug, lang, submissionId),
    runtime: solutionEntry.runtime,
    memory: solutionEntry.memory,
    ...(!existing && problems[entry.slug]!.notes ? { notes: problems[entry.slug]!.notes } : {}),
  });
}

const byslug = new Map(pool.map((e) => [e.slug, e]));
const start = Date.UTC(2026, 5, 1);
for (let day = 0; day < 197; day++) {
  const d = new Date(start + day * 86_400_000);
  const inGap = d.getUTCMonth() === 7 && d.getUTCDate() >= 10 && d.getUTCDate() <= 21; // deliberate August gap
  if (inGap || rand() > 0.62) continue;
  for (let k = int(1, 3); k > 0; k--) {
    // Evening in Los Angeles is next-day UTC: exercises the timezone boundary.
    const at = Math.floor(
      Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8 + int(17, 23), int(0, 59), int(0, 59)) / 1000,
    );
    const wantResolve = solved.length > 5 && (rand() < 0.15 || queue.length === 0);
    if (wantResolve) {
      const slug = pick(solved);
      solve(byslug.get(slug)!, at, pick(['cpp', 'java', 'python3']));
    } else if (queue.length) {
      solve(queue.shift()!, at, rand() < 0.7 ? 'python3' : rand() < 0.66 ? 'cpp' : 'java');
    }
  }
}
activity.sort((a, b) => a.at - b.at);

const large: LeetcodeIndex = {
  version: 1,
  timezone: TZ,
  updatedAt: new Date(activity[activity.length - 1]!.at * 1000).toISOString(),
  problems,
  activity,
};

// ---- minimal fixture + invalid mutations -----------------------------------
const AT = 1_781_000_000; // fixed instant; date derived below
const minimal: LeetcodeIndex = {
  version: 1,
  timezone: TZ,
  updatedAt: new Date(AT * 1000).toISOString(),
  problems: {
    'two-sum': {
      frontendId: '1',
      title: 'Two Sum',
      difficulty: 'Easy',
      tags: ['Array', 'Hash Table'],
      featured: true,
      solutions: {
        python3: { path: solutionPath('1', 'two-sum', 'python3'), submittedAt: AT, submissionId: '1400000001', runtime: '42 ms', memory: '17.4 MB', runtimePercentile: 69.11, memoryPercentile: 54.57, percentilesAt: AT },
      },
      notes: { pattern: 'hash-map', timeComplexity: 'O(n)', spaceComplexity: 'O(n)', takeaway: 'One pass, look up the complement.' },
    },
  },
  activity: [{ slug: 'two-sum', date: localDate(AT, TZ), at: AT, lang: 'python3', submissionId: '1400000001', attempts: 2, failedStatuses: ['Wrong Answer'] }],
};


const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** Clone the minimal index and let `fn` break it; `a` and `p` are its only activity entry and problem. */
const edit = (fn: (m: LeetcodeIndex, a: ActivityEntry, p: Problem) => void): LeetcodeIndex => {
  const m = clone(minimal);
  fn(m, m.activity[0]!, m.problems['two-sum']!);
  return m;
};
const invalid: Record<string, unknown> = {
  'unknown-version': { ...clone(minimal), version: 2 },
  'missing-timezone': (({ timezone: _omitted, ...rest }) => rest)(clone(minimal)),
  'bad-difficulty': { ...edit(() => {}), problems: { 'two-sum': { ...clone(minimal).problems['two-sum'], difficulty: 'Trivial' } } },
  'empty-solutions': edit((_m, _a, p) => { p.solutions = {}; }),
  'extra-property': { ...clone(minimal), stats: { totalSolved: 1 } },
  'orphan-activity': edit((_m, a) => { a.slug = 'does-not-exist'; }),
  'wrong-date': edit((_m, a) => { a.date = '1999-01-01'; }),
  'duplicate-submission': edit((m, a) => { m.activity.push({ ...a }); }),
  'out-of-order': edit((m, a) => { m.activity.unshift({ ...a, submissionId: '1400000002', at: AT + 100, date: localDate(AT + 100, TZ) }); }),
  'lang-not-in-solutions': edit((_m, a) => { a.lang = 'cpp'; }),
  'bad-timezone': { ...clone(minimal), timezone: 'Mars/Olympus_Mons' },
  'percentile-out-of-range': edit((_m, _a, p) => { p.solutions['python3']!.runtimePercentile = 101; }),
  'percentile-without-timestamp': edit((_m, _a, p) => { delete p.solutions['python3']!.percentilesAt; }),
};

mkdirSync(path.join(root, 'invalid'), { recursive: true });
const write = (file: string, data: unknown) => writeFileSync(path.join(root, file), JSON.stringify(data, null, 2) + '\n');
write('minimal.index.json', minimal);
write('large.index.json', large);
for (const [name, data] of Object.entries(invalid)) write(`invalid/${name}.json`, data);
console.log(`large: ${Object.keys(problems).length} problems, ${activity.length} activity entries; invalid cases: ${Object.keys(invalid).length}`);
