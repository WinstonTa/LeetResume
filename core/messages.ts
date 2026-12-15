import { toPercentile, type FinalVerdict } from './leetcode/verdict';
import type { CapturedSolve } from './leetcode/types';

/** window.postMessage channel between the MAIN-world sniffer and the isolated bridge. */
export const PAGE_CHANNEL = 'leetresume/page';

export type PageMessage =
  | { channel: typeof PAGE_CHANNEL; type: 'submitted'; slug: string; submissionId: string }
  | { channel: typeof PAGE_CHANNEL; type: 'verdict'; verdict: FinalVerdict };

/** Sent from the bridge to the background service worker. */
export type RuntimeMessage = { type: 'solve-captured'; solve: CapturedSolve };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const ID_RE = /^\d{1,15}$/;
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Validates and rebuilds a message from the page. Any script on leetcode.com can
 * post to window, so nothing here is trusted: unknown shapes return null and only
 * known, bounded fields are copied. The result is a hint, never stored data.
 */
export function parsePageMessage(data: unknown): PageMessage | null {
  if (!isRecord(data) || data.channel !== PAGE_CHANNEL) return null;

  if (data.type === 'submitted') {
    const { slug, submissionId } = data;
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 200) return null;
    if (typeof submissionId !== 'string' || !ID_RE.test(submissionId)) return null;
    return { channel: PAGE_CHANNEL, type: 'submitted', slug, submissionId };
  }

  if (data.type === 'verdict' && isRecord(data.verdict)) {
    const v = data.verdict;
    if (typeof v.submissionId !== 'string' || !ID_RE.test(v.submissionId)) return null;
    if (typeof v.statusCode !== 'number' || !Number.isInteger(v.statusCode)) return null;
    if (typeof v.statusMsg !== 'string' || v.statusMsg.length === 0 || v.statusMsg.length > 100) return null;
    if (typeof v.accepted !== 'boolean') return null;
    const judged = v.judgedAtSec;
    return {
      channel: PAGE_CHANNEL,
      type: 'verdict',
      verdict: {
        submissionId: v.submissionId,
        statusCode: v.statusCode,
        statusMsg: v.statusMsg,
        accepted: v.accepted,
        lang: typeof v.lang === 'string' && v.lang.length <= 50 ? v.lang : undefined,
        runtimePercentile: toPercentile(v.runtimePercentile),
        memoryPercentile: toPercentile(v.memoryPercentile),
        judgedAtSec: typeof judged === 'number' && Number.isFinite(judged) && judged > 0 ? Math.floor(judged) : undefined,
      },
    };
  }

  return null;
}
