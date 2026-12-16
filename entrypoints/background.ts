import { parseRuntimeMessage, type BackgroundReply } from '../core/messages';
import { PendingStore } from '../core/pending';

const store = new PendingStore({
  get: async (key) => (await browser.storage.local.get(key))[key],
  set: (key, value) => browser.storage.local.set({ [key]: value }),
});

export default defineBackground(() => {
  browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    // Only this extension's own content scripts may queue solves.
    if (sender.id !== browser.runtime.id) return;
    const message = parseRuntimeMessage(raw);
    if (!message) {
      sendResponse({ ok: false, error: 'invalid message' } satisfies BackgroundReply);
      return;
    }

    // Queued durably first; the GitHub sync (next increment) drains this queue.
    store
      .add(message.solve)
      .then((added) => {
        console.log('LeetResume queued', message.solve.slug, added ? '(new)' : '(duplicate)');
        sendResponse({ ok: true, added } satisfies BackgroundReply);
      })
      .catch((error: unknown) => sendResponse({ ok: false, error: String(error) } satisfies BackgroundReply));
    return true; // keep the channel open for the async reply
  });
});
