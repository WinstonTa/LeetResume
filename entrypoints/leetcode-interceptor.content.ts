// Runs in the page's own JavaScript world so it can see LeetCode's fetch calls.
// It only observes: it never changes a request or response, never throws into
// the page, and forwards just a submission id and the parsed verdict. Everything
// that gets stored is fetched later by the bridge, not taken from here.
import { parseCheckUrl, parseSubmitUrl } from '../core/leetcode/matchers';
import { parseCheckBody } from '../core/leetcode/verdict';
import { PAGE_CHANNEL, type PageMessage } from '../core/messages';

const INSTALLED = '__leetresumeInterceptor';

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function post(message: PageMessage): void {
  window.postMessage(message, window.location.origin);
}

function observeSubmit(slug: string, response: Promise<Response>): void {
  response
    .then((res) => res.clone().json())
    .then((body: unknown) => {
      const id = (body as { submission_id?: unknown } | null)?.submission_id;
      const submissionId = typeof id === 'number' ? String(id) : id;
      if (typeof submissionId === 'string') post({ channel: PAGE_CHANNEL, type: 'submitted', slug, submissionId });
    })
    .catch(() => {});
}

function observeCheck(submissionId: string, response: Promise<Response>): void {
  response
    .then((res) => res.clone().json())
    .then((body: unknown) => {
      const result = parseCheckBody(body, submissionId);
      if (result.kind === 'final') {
        const { kind: _kind, ...verdict } = result;
        post({ channel: PAGE_CHANNEL, type: 'verdict', verdict });
      }
    })
    .catch(() => {});
}

export default defineContentScript({
  matches: ['https://leetcode.com/problems/*', 'https://leetcode.com/contest/*/problems/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    const w = window as unknown as Record<string, unknown>;
    if (w[INSTALLED]) return;
    w[INSTALLED] = true;

    const originalFetch = window.fetch;
    window.fetch = function (this: unknown, ...args: Parameters<typeof fetch>) {
      const response = originalFetch.apply(this, args);
      try {
        const url = urlOf(args[0]);
        const submit = parseSubmitUrl(url);
        if (submit) observeSubmit(submit.slug, response);
        const check = parseCheckUrl(url);
        if (check) observeCheck(check.submissionId, response);
      } catch {
        // Observing must never affect the page.
      }
      return response;
    } as typeof fetch;
  },
});
