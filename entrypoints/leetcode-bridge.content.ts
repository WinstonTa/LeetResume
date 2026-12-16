// Isolated world: receives hints from the page, does the authoritative LeetCode
// lookups itself, and hands captured solves to the background worker.
import { AttemptTracker } from '../core/leetcode/attempts';
import { captureSubmission, type CaptureDeps } from '../core/leetcode/capture';
import {
  QUESTION_QUERY,
  SUBMISSION_DETAILS_QUERY,
  parseQuestion,
  parseSubmissionDetails,
  type Parsed,
} from '../core/leetcode/graphql';
import { HintBoard } from '../core/leetcode/hints';
import { slugFromPath } from '../core/leetcode/matchers';
import type { QuestionInfo } from '../core/leetcode/types';
import { parsePageMessage, type RuntimeMessage } from '../core/messages';

const TAG = '[LeetResume]';

function csrfToken(): string {
  return /(?:^|;\s*)csrftoken=([^;]+)/.exec(document.cookie)?.[1] ?? '';
}

async function graphql(operationName: string, query: string, variables: Record<string, unknown>): Promise<unknown> {
  const res = await fetch('https://leetcode.com/graphql', {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json', 'x-csrftoken': csrfToken() },
    body: JSON.stringify({ operationName, query, variables }),
  });
  return res.json();
}

export default defineContentScript({
  matches: ['https://leetcode.com/problems/*', 'https://leetcode.com/contest/*/problems/*'],
  runAt: 'document_start',
  main() {
    const hints = new HintBoard();
    const attempts = new AttemptTracker(() => Math.floor(Date.now() / 1000));
    const handled = new Set<string>();
    const questions = new Map<string, QuestionInfo>();

    const deps: CaptureDeps = {
      hints,
      attempts,
      now: () => Date.now(),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      fetchDetails: async (id) =>
        parseSubmissionDetails(await graphql('submissionDetails', SUBMISSION_DETAILS_QUERY, { submissionId: Number(id) })),
      fetchQuestion: async (slug): Promise<Parsed<QuestionInfo>> => {
        const cached = questions.get(slug);
        if (cached) return { ok: true, value: cached };
        const parsed = parseQuestion(await graphql('questionData', QUESTION_QUERY, { titleSlug: slug }));
        if (parsed.ok) questions.set(slug, parsed.value);
        return parsed;
      },
    };

    // Start the elapsed-time clock when a problem page is opened, including SPA navigations.
    const openCurrent = () => {
      const slug = slugFromPath(location.pathname);
      if (slug) attempts.open(slug);
    };
    openCurrent();
    console.info(TAG, 'ready on', location.pathname);
    (window as unknown as { navigation?: EventTarget }).navigation?.addEventListener('navigatesuccess', openCurrent);

    async function onSubmitted(slug: string, submissionId: string) {
      if (handled.has(submissionId)) return;
      handled.add(submissionId);
      console.info(TAG, `submission ${submissionId} detected on ${slug}, waiting for the verdict`);
      try {
        const outcome = await captureSubmission(deps, { slug, submissionId });
        if (outcome.status === 'accepted') {
          const message: RuntimeMessage = { type: 'solve-captured', solve: outcome.solve };
          await browser.runtime.sendMessage(message);
          console.info(TAG, `captured ${outcome.solve.slug} (attempt ${outcome.solve.attempts}) and queued it`);
        } else if (outcome.status === 'not-accepted') {
          console.info(TAG, `submission ${submissionId}: ${outcome.label}, recorded as a failed attempt`);
        } else if (outcome.status === 'failed' || outcome.status === 'timeout') {
          console.warn(TAG, `could not capture submission ${submissionId}:`, outcome);
        }
      } catch (error) {
        console.warn(TAG, `capture error for submission ${submissionId}`, error);
      }
    }

    window.addEventListener('message', (event) => {
      // Same window only; the content is still validated and treated as a hint.
      if (event.source !== window || event.origin !== location.origin) return;
      const message = parsePageMessage(event.data);
      if (!message) return;
      if (message.type === 'verdict') hints.post(message.verdict);
      else void onSubmitted(message.slug, message.submissionId);
    });
  },
});
