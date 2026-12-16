import type { Approach, Notes } from './contract/types';

/** Length limits from the contract schema; the UI enforces the same numbers. */
export const NOTE_LIMITS = {
  pattern: 80,
  complexity: 40,
  takeaway: 500,
  thoughtProcess: 8000,
  approaches: 6,
  approachName: 80,
  approachSummary: 600,
} as const;

const KINDS: ReadonlyArray<NonNullable<Approach['kind']>> = ['brute-force', 'improved', 'optimal', 'alternative'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A trimmed, length-capped string, or undefined when empty or not a string. */
function text(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

function sanitizeApproach(value: unknown): Approach | null {
  if (!isRecord(value)) return null;
  const name = text(value.name, NOTE_LIMITS.approachName);
  if (!name) return null;
  const kind = KINDS.find((k) => k === value.kind);
  const timeComplexity = text(value.timeComplexity, NOTE_LIMITS.complexity);
  const spaceComplexity = text(value.spaceComplexity, NOTE_LIMITS.complexity);
  const summary = text(value.summary, NOTE_LIMITS.approachSummary);
  return {
    name,
    ...(kind ? { kind } : {}),
    ...(timeComplexity ? { timeComplexity } : {}),
    ...(spaceComplexity ? { spaceComplexity } : {}),
    ...(summary ? { summary } : {}),
  };
}

/**
 * Rebuilds notes from untrusted input: unknown fields are dropped, text is trimmed
 * and capped to the contract's limits, empty fields are omitted. Returns null when
 * nothing worth saving remains. `updatedAt` is never taken from input; see mergeNotes.
 */
export function sanitizeNotes(input: unknown): Notes | null {
  if (!isRecord(input)) return null;
  const pattern = text(input.pattern, NOTE_LIMITS.pattern);
  const timeComplexity = text(input.timeComplexity, NOTE_LIMITS.complexity);
  const spaceComplexity = text(input.spaceComplexity, NOTE_LIMITS.complexity);
  const takeaway = text(input.takeaway, NOTE_LIMITS.takeaway);
  const thoughtProcess = text(input.thoughtProcess, NOTE_LIMITS.thoughtProcess);
  const approaches = Array.isArray(input.approaches)
    ? input.approaches
        .slice(0, NOTE_LIMITS.approaches)
        .map(sanitizeApproach)
        .filter((a): a is Approach => a !== null)
    : [];

  const notes: Notes = {
    ...(pattern ? { pattern } : {}),
    ...(timeComplexity ? { timeComplexity } : {}),
    ...(spaceComplexity ? { spaceComplexity } : {}),
    ...(takeaway ? { takeaway } : {}),
    ...(thoughtProcess ? { thoughtProcess } : {}),
    ...(approaches.length ? { approaches } : {}),
  };
  return Object.keys(notes).length ? notes : null;
}

/**
 * Applies new notes over existing ones. A field the author filled in replaces the
 * old value; a field left blank keeps it, so saving a partial form after a re-solve
 * never erases earlier write-ups.
 */
export function mergeNotes(existing: Notes | undefined, incoming: Notes, nowMs: number): Notes {
  const { updatedAt: _ignored, ...rest } = existing ?? {};
  return { ...rest, ...incoming, updatedAt: new Date(nowMs).toISOString() };
}

/** Suggestions for the pattern field; free text is still allowed, but a shared vocabulary makes filters group well. */
export const PATTERN_SUGGESTIONS = [
  'Two pointers', 'Sliding window', 'Hash map', 'Binary search', 'Prefix sum', 'Intervals', 'Linked list',
  'Stack', 'Monotonic stack', 'Heap / priority queue', 'Tree traversal', 'BFS', 'DFS', 'Graph',
  'Union-find', 'Topological sort', 'Trie', 'Backtracking', 'Dynamic programming', 'Greedy',
  'Divide and conquer', 'Bit manipulation', 'Math', 'Simulation',
] as const;
