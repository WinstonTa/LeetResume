// Isolated world: receives hints from the page, does the authoritative LeetCode
// lookups itself, and hands captured solves to the background worker.
import { AttemptTracker } from '../core/leetcode/attempts';
import { captureSubmission, type CaptureDeps } from '../core/leetcode/capture';
import { LogBuffer, buildReport } from '../core/diagnostics';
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
import { parsePageMessage, type BackgroundReply, type RuntimeMessage } from '../core/messages';
import { DEVELOPER_MODE_KEY, followDeveloperMode } from '../core/developer-mode';
import { DraftStore } from '../core/drafts';
import { SAVE_MISSES_KEY } from '../core/missed-attempts';
import { tabStorage } from '../core/tab-storage';
import { mountDiagnosticsButton } from '../ui/diagnostics-button';
import { mountNotesPanel, type NotesPanel } from '../ui/notes-panel';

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

    // Every line goes to the console and to a buffer the debug button can copy.
    const buffer = new LogBuffer();
    const log = {
      info: (...args: unknown[]) => {
        console.info(TAG, ...args);
        buffer.add('info', args);
      },
      warn: (...args: unknown[]) => {
        console.warn(TAG, ...args);
        buffer.add('warn', args);
      },
    };

    const deps: CaptureDeps = {
      hints,
      attempts,
      saveMisses: async () => (await browser.storage.local.get(SAVE_MISSES_KEY))[SAVE_MISSES_KEY] === true,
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

    // The notes panel mounts once the document exists (this script runs at document_start).
    // False once the extension has been reloaded or updated under this tab.
    const connected = () => !!browser.runtime?.id;
    const drafts = new DraftStore(tabStorage(() => (connected() ? browser.storage.local : undefined), () => panel?.showDisconnected()));
    const send = (message: RuntimeMessage) => browser.runtime.sendMessage(message) as Promise<BackgroundReply | undefined>;
    let panel: NotesPanel | null = null;
    let currentSlug: string | null = null;
    let developer = false; // Developer mode: offers the Notes and log buttons
    const mountPanel = () => {
      panel = mountNotesPanel({
        loadDraft: (slug) => drafts.get(slug),
        saveDraft: (slug, text) => drafts.set(slug, text),
        clearDraft: (slug) => drafts.clear(slug),
        submit: async (submissionId, notes) => {
          const reply = await send({ type: 'notes-submit', submissionId, ...(notes ? { notes } : {}) });
          return reply?.ok === true && reply.found === true;
        },
        hold: async (submissionId) => {
          const reply = await send({ type: 'notes-hold', submissionId });
          return reply?.ok && reply.found && reply.releaseAt !== undefined ? reply.releaseAt : null;
        },
      });
      panel.setProblem(currentSlug);
      panel.setScratchpadButton(developer);
    };
    if (document.documentElement) mountPanel();
    else document.addEventListener('DOMContentLoaded', mountPanel, { once: true });

    // Start the elapsed-time clock when a problem page is opened, including SPA navigations.
    const openCurrent = () => {
      const slug = slugFromPath(location.pathname);
      if (slug) attempts.open(slug);
      currentSlug = slug;
      panel?.setProblem(slug);
    };
    openCurrent();
    log.info('ready on', location.pathname);
    (window as unknown as { navigation?: EventTarget }).navigation?.addEventListener('navigatesuccess', openCurrent);

    async function onSubmitted(slug: string, submissionId: string) {
      if (handled.has(submissionId)) return;
      handled.add(submissionId);
      log.info(`submission ${submissionId} detected on ${slug}, waiting for the verdict`);
      try {
        const outcome = await captureSubmission(deps, { slug, submissionId });
        if (outcome.status === 'accepted') {
          const message: RuntimeMessage = { type: 'solve-captured', solve: outcome.solve };
          const reply = await send(message);
          if (reply?.ok) {
            if (reply.added && reply.releaseAt !== undefined) {
              panel?.showSolved({
                submissionId: outcome.solve.submissionId,
                slug: outcome.solve.slug,
                title: outcome.solve.title,
                releaseAt: reply.releaseAt,
              });
            }
            log.info(`captured ${outcome.solve.slug} (attempt ${outcome.solve.attempts}); background ${reply.added ? 'queued it' : 'already had it'}`);
          } else {
            log.warn(`captured ${outcome.solve.slug} but the background worker did not confirm`, reply ?? 'no reply');
            panel?.showNotSaved();
          }
        } else if (outcome.status === 'not-accepted') {
          log.info(`submission ${submissionId}: ${outcome.label}, recorded as a failed attempt`);
          if (outcome.missError) {
            log.warn(`missed attempt ${submissionId} not saved: ${outcome.missError}`);
            panel?.showNotSaved();
          }
          if (outcome.miss) {
            const reply = await send({ type: 'solve-captured', solve: outcome.miss });
            if (reply?.ok) {
              if (reply.added && reply.releaseAt !== undefined) {
                const { slug: missed, title } = outcome.miss;
                panel?.showSolved({ submissionId, slug: missed, title, releaseAt: reply.releaseAt, missed: outcome.label });
              }
              log.info(`missed attempt ${submissionId} queued`);
            } else {
              log.warn(`the background worker did not confirm missed attempt ${submissionId}`, reply ?? 'no reply');
              panel?.showNotSaved();
            }
          }
        } else {
          log.warn(`could not capture submission ${submissionId}:`, outcome);
          panel?.showNotSaved();
        }
      } catch (error) {
        log.warn(`capture error for submission ${submissionId}`, error);
        panel?.showNotSaved();
      }
    }

    window.addEventListener('message', (event) => {
      // Same window only; the content is still validated and treated as a hint.
      if (event.source !== window || event.origin !== location.origin) return;
      const message = parsePageMessage(event.data);
      if (!message) return;
      if (message.type === 'verdict') {
        log.info(`page reported verdict for ${message.verdict.submissionId}: ${message.verdict.statusMsg}`);
        hints.post(message.verdict);
      } else {
        void onSubmitted(message.slug, message.submissionId);
      }
    });

    // The Notes and log buttons are offered only while Developer mode is on in the popup.
    const report = async () =>
      buildReport(
        {
          version: connected() ? browser.runtime.getManifest().version : 'disconnected (reload the tab)',
          mode: import.meta.env.MODE,
          path: location.pathname,
          now: Date.now(),
          userAgent: navigator.userAgent,
        },
        buffer,
        connected() ? (await browser.storage.local.get('pendingSolves'))['pendingSolves'] : undefined,
      );
    void followDeveloperMode({
      read: async () => (await browser.storage.local.get(DEVELOPER_MODE_KEY))[DEVELOPER_MODE_KEY],
      onChanged: (listener) => browser.storage.local.onChanged.addListener(listener),
      show: () => {
        developer = true;
        panel?.setScratchpadButton(true);
        const removeLogButton = mountDiagnosticsButton(report);
        return () => {
          developer = false;
          panel?.setScratchpadButton(false);
          removeLogButton();
        };
      },
    });
  },
});
