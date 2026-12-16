import type { BackgroundReply, RuntimeMessage } from '../../core/messages';
import type { KeyValueStorage } from '../../core/pending';
import { NoteEditStore } from '../../core/note-edits';
import { PendingStore } from '../../core/pending';
import { STATUS_KEY, initialStatus, type SyncStatus } from '../../core/sync/runner';
import { SettingsStore, parseSettings, testConnection, type Settings } from '../../core/sync/settings';
import { commitUrl, describeStatus } from '../../core/sync/status-view';
import { initNotesEditor } from './notes-editor';

const storage: KeyValueStorage = {
  get: async (key) => (await browser.storage.local.get(key))[key],
  set: (key, value) => browser.storage.local.set({ [key]: value }),
};
const settingsStore = new SettingsStore(storage);
const queue = new PendingStore(storage);
const noteEdits = new NoteEditStore(storage);
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const repo = $<HTMLInputElement>('repo');
const token = $<HTMLInputElement>('token');
const branch = $<HTMLInputElement>('branch');
const timezone = $<HTMLInputElement>('timezone');
const message = $('message');

let saved: Settings | null = null;

function say(text: string, kind: 'good' | 'bad' | '' = '') {
  message.textContent = text;
  message.className = kind;
}

async function renderStatus() {
  const stored = (await storage.get(STATUS_KEY)) as Partial<SyncStatus> | undefined;
  const status: SyncStatus = { ...initialStatus(), ...stored, pending: (await queue.list()).length + (await noteEdits.list()).length };
  if (!saved && status.state !== 'syncing') status.state = 'not-configured';
  const view = describeStatus(status, Date.now());

  $('status').className = `card ${view.tone}`;
  $('headline').textContent = view.headline;
  $('detail').textContent = view.detail ?? '';
  $('detail').hidden = !view.detail;

  const commit = $('commit');
  commit.replaceChildren();
  commit.hidden = !(saved && status.lastCommit);
  if (saved && status.lastCommit) {
    const a = document.createElement('a');
    a.href = commitUrl(saved.owner, saved.repo, status.lastCommit);
    a.target = '_blank';
    a.rel = 'noreferrer';
    a.textContent = 'View latest commit';
    commit.append(a);
  }
  ($('sync') as HTMLButtonElement).disabled = !saved || status.state === 'syncing';
}

async function loadForm() {
  saved = await settingsStore.load();
  repo.value = saved ? `${saved.owner}/${saved.repo}` : '';
  branch.value = saved?.branch ?? '';
  timezone.value = saved?.timezone ?? localZone;
  token.value = '';
  token.placeholder = saved ? 'saved (leave blank to keep)' : 'github_pat_…';
}

/** Builds settings from the form; a blank token keeps the saved one. */
function readForm(): Settings | string {
  const parsed = parseSettings({ token: token.value || saved?.token || '', repo: repo.value, branch: branch.value, timezone: timezone.value }, localZone);
  return parsed.ok ? parsed.settings : parsed.error;
}

$('test').addEventListener('click', async () => {
  const s = readForm();
  if (typeof s === 'string') return say(s, 'bad');
  say('Checking…');
  const result = await testConnection(s);
  say(result.message, result.ok ? 'good' : 'bad');
});

$('settings').addEventListener('submit', async (event) => {
  event.preventDefault();
  const s = readForm();
  if (typeof s === 'string') return say(s, 'bad');
  await settingsStore.save(s);
  await loadForm();
  say('Saved. Checking the connection…');
  void send({ type: 'sync-now' });
  await renderStatus();
  const result = await testConnection(s);
  say(`Saved. ${result.message}`, result.ok ? 'good' : 'bad');
});

$('sync').addEventListener('click', () => void send({ type: 'sync-now' }));

async function send(msg: RuntimeMessage) {
  try {
    (await browser.runtime.sendMessage(msg)) as BackgroundReply | undefined;
  } catch (error) {
    say(`Could not reach the background worker: ${error instanceof Error ? error.message : String(error)}`, 'bad');
  }
}

initNotesEditor({
  listProblems: async () => {
    const reply = (await browser.runtime.sendMessage({ type: 'list-problems' } satisfies RuntimeMessage)) as BackgroundReply | undefined;
    if (!reply) throw new Error('The background worker did not answer.');
    if (!reply.ok) throw new Error(reply.error);
    return reply.problems ?? [];
  },
  pendingEdits: () => noteEdits.list(),
  saveEdit: async (slug, notes) => {
    const reply = (await browser.runtime.sendMessage({ type: 'note-edit', slug, ...(notes ? { notes } : {}) } satisfies RuntimeMessage)) as
      | BackgroundReply
      | undefined;
    if (!reply?.ok) throw new Error(reply && !reply.ok ? reply.error : 'The background worker did not answer.');
  },
});

// Live updates while the popup is open: the worker writes status/queue to storage.
browser.storage.onChanged.addListener(() => void renderStatus());

void loadForm().then(renderStatus);
