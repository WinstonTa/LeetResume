import { GITHUB_APP } from '../core/auth/config';
import { listRepositories } from '../core/auth/repos';
import { AuthSession } from '../core/auth/session';
import { parseRuntimeMessage, type BackgroundReply } from '../core/messages';
import { NoteEditStore } from '../core/note-edits';
import { NOTES_GRACE_MS, PendingStore, type KeyValueStorage } from '../core/pending';
import { STATUS_KEY, SyncRunner, initialStatus, type SyncStatus } from '../core/sync/runner';
import { listProblems } from '../core/sync/engine';
import { GitHubClient } from '../core/sync/github';
import { SettingsStore, describeError, parseSettings, testConnection, type Settings } from '../core/sync/settings';

const storage: KeyValueStorage = {
  get: async (key) => (await browser.storage.local.get(key))[key],
  set: (key, value) => browser.storage.local.set({ [key]: value }),
};
const store = new PendingStore(storage);
const settings = new SettingsStore(storage);
const edits = new NoteEditStore(storage);

const RETRY_ALARM = 'leetresume-retry';
const DRAIN_ALARM = 'leetresume-drain';
const RELEASE_ALARM = 'leetresume-release';
const SIGN_IN_ALARM = 'leetresume-sign-in';

const session = new AuthSession(storage, GITHUB_APP.clientId);

/** A signed-in user's settings carry no token until just before use. */
const authorize = async (s: Settings): Promise<Settings> => (s.auth === 'app' ? { ...s, token: await session.accessToken() } : s);

const runner = new SyncRunner({
  queue: store,
  edits,
  loadSettings: () => settings.load(),
  authorize,
  loadStatus: async () => ({ ...initialStatus(), ...((await storage.get(STATUS_KEY)) as Partial<SyncStatus> | undefined) }),
  saveStatus: (status) => storage.set(STATUS_KEY, status),
  now: () => Date.now(),
});

/** Wakes the worker when the next held solve's notes window ends, even if its tab is closed by then. */
async function scheduleRelease(): Promise<void> {
  const next = await store.nextRelease(Date.now());
  if (next !== null) await browser.alarms.create(RELEASE_ALARM, { when: next });
}

/** Runs a sync and arranges the next retry when GitHub said "try later". Never throws. */
async function sync(reason: string): Promise<void> {
  try {
    const status = await runner.run();
    await scheduleRelease();
    console.log(`LeetResume sync (${reason}): ${status.state}, ${status.pending} pending`);
    if (status.state === 'error' && status.error?.transient && status.error.retryAt) {
      await browser.alarms.create(RETRY_ALARM, { when: Math.max(status.error.retryAt, Date.now() + 30_000) });
    }
  } catch (error) {
    console.warn('LeetResume sync crashed', error);
  }
}

/**
 * Waits for the user to approve the code on GitHub. The popup is closed by then, so
 * this runs here; the alarm restarts it if the service worker is stopped meanwhile.
 */
async function finishSignIn(): Promise<void> {
  if (!(await session.state()).pending) return void (await browser.alarms.clear(SIGN_IN_ALARM));
  await browser.alarms.create(SIGN_IN_ALARM, { periodInMinutes: 0.5 });
  await session.waitForApproval((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  await browser.alarms.clear(SIGN_IN_ALARM);
  if ((await session.state()).tokens) await sync('signed-in');
}

export default defineBackground(() => {
  void finishSignIn();
  // A slow safety net: drains anything left over after a browser restart or a missed retry.
  browser.runtime.onInstalled.addListener(() => void browser.alarms.create(DRAIN_ALARM, { periodInMinutes: 15 }));
  browser.runtime.onStartup.addListener(() => void sync('startup'));
  browser.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === SIGN_IN_ALARM) void finishSignIn();
    if (alarm.name === RETRY_ALARM || alarm.name === DRAIN_ALARM || alarm.name === RELEASE_ALARM) void sync(alarm.name);
  });

  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    // Only this extension's own content scripts and pages may talk to the worker.
    if (sender.id !== browser.runtime.id) return;
    const message = parseRuntimeMessage(raw);
    if (!message) {
      sendResponse({ ok: false, error: 'invalid message' } satisfies BackgroundReply);
      return;
    }

    if (message.type === 'sign-in' || message.type === 'sign-out' || message.type === 'list-repos' || message.type === 'test-connection') {
      // These act on the account, so a content script may not ask for them.
      if (!sender.url?.startsWith(browser.runtime.getURL('/'))) return;
      const answer = async (): Promise<BackgroundReply> => {
        if (message.type === 'sign-in') {
          await session.start();
          void finishSignIn();
        } else if (message.type === 'sign-out') {
          await session.signOut();
        } else if (message.type === 'list-repos') {
          return { ok: true, repos: await listRepositories(await session.accessToken()) };
        } else {
          const parsed = parseSettings({ ...message, token: '', auth: 'app' }, 'UTC');
          if (!parsed.ok) return { ok: false, error: parsed.error };
          return { ok: true, connection: await testConnection(await authorize(parsed.settings)) };
        }
        return { ok: true };
      };
      answer()
        .then(sendResponse)
        .catch((error: unknown) => sendResponse({ ok: false, error: describeError(error) } satisfies BackgroundReply));
      return true;
    }

    if (message.type === 'sync-now') {
      void sync('manual');
      sendResponse({ ok: true } satisfies BackgroundReply);
      return;
    }

    if (message.type === 'note-edit') {
      edits
        .put(message.slug, message.notes ?? null)
        .then(() => {
          sendResponse({ ok: true } satisfies BackgroundReply);
          void sync('note-edit');
        })
        .catch((error: unknown) => sendResponse({ ok: false, error: String(error) } satisfies BackgroundReply));
      return true;
    }

    if (message.type === 'list-problems') {
      settings
        .load()
        .then(async (s) => {
          if (!s) return sendResponse({ ok: false, error: 'Connect GitHub first.' } satisfies BackgroundReply);
          const client = new GitHubClient((await authorize(s)).token, s.owner, s.repo);
          const problems = await listProblems(client, { branch: s.branch, timezone: s.timezone });
          sendResponse({ ok: true, problems } satisfies BackgroundReply);
        })
        .catch((error: unknown) => sendResponse({ ok: false, error: describeError(error) } satisfies BackgroundReply));
      return true;
    }

    if (message.type === 'notes-hold') {
      store
        .extend(message.submissionId, Date.now())
        .then(async (releaseAt) => {
          sendResponse({ ok: true, found: releaseAt !== null, ...(releaseAt !== null ? { releaseAt } : {}) } satisfies BackgroundReply);
          await scheduleRelease();
        })
        .catch((error: unknown) => sendResponse({ ok: false, error: String(error) } satisfies BackgroundReply));
      return true;
    }

    if (message.type === 'notes-submit') {
      store
        .release(message.submissionId, message.notes)
        .then((found) => {
          sendResponse({ ok: true, found } satisfies BackgroundReply);
          void sync('notes');
        })
        .catch((error: unknown) => sendResponse({ ok: false, error: String(error) } satisfies BackgroundReply));
      return true;
    }

    // Queued durably first, held for the notes panel, and released by notes-submit or the alarm.
    // A failed sync never loses the solve.
    // A miss has no notes to wait for, so it is committed straight away.
    const releaseAt = message.solve.failed ? undefined : Date.now() + NOTES_GRACE_MS;
    store
      .add(message.solve, releaseAt)
      .then(async (added) => {
        console.log('LeetResume queued', message.solve.slug, added ? '(new)' : '(duplicate)');
        sendResponse({ ok: true, added, ...(added && releaseAt !== undefined ? { releaseAt } : {}) } satisfies BackgroundReply);
        if (message.solve.failed) await sync('missed-attempt');
        else await scheduleRelease();
      })
      .catch((error: unknown) => sendResponse({ ok: false, error: String(error) } satisfies BackgroundReply));
    return true; // keep the channel open for the async reply
  });
});
