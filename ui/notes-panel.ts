// The notes panel: a scratchpad while solving, then a short form once a solve is accepted,
// or once a submission misses and the author keeps missed attempts.
// Lives in a shadow root so LeetCode's CSS and keyboard shortcuts cannot interfere with it.
import type { Notes } from '../core/contract/types';
import { NOTE_LIMITS, PATTERN_SUGGESTIONS } from '../core/notes';

export interface NotesPanelDeps {
  loadDraft(slug: string): Promise<string>;
  saveDraft(slug: string, text: string): Promise<void>;
  clearDraft(slug: string): Promise<void>;
  /** Attach notes (or skip, when undefined). Resolves false if the solve was already synced. */
  submit(submissionId: string, notes: Notes | undefined): Promise<boolean>;
  /** Ask for more time while typing. Resolves the new release time (ms), or null if too late. */
  hold(submissionId: string): Promise<number | null>;
}

export interface SolvedInfo {
  submissionId: string;
  slug: string;
  title: string;
  /** When the solve stops waiting for notes (ms since epoch). */
  releaseAt: number;
  /** LeetCode's verdict when the submission was not accepted, e.g. "Wrong Answer". */
  missed?: string;
}

export interface NotesPanel {
  /** The problem currently open, or null off a problem page. Switches the scratchpad. */
  setProblem(slug: string | null): void;
  /** Whether the "Notes" button that opens the scratchpad is offered. Off until told otherwise. */
  setScratchpadButton(enabled: boolean): void;
  /** A submission was captured: open the form with a sync countdown. */
  showSolved(info: SolvedInfo): void;
  /** An accepted or unjudged submission could not be captured; say so instead of failing silently. */
  showNotSaved(): void;
  /** The extension was reloaded or updated under this tab, so nothing here can be saved. */
  showDisconnected(): void;
}

/** "1:23" for 83 s; never negative. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

const SAVE_DEBOUNCE_MS = 500;
const HOLD_EVERY_MS = 20_000;

const STYLE = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .wrap { position: fixed; right: 12px; bottom: 56px; z-index: 2147483646; font: 13px/1.4 system-ui, sans-serif; color: #e6edf3; }
  button { font: inherit; cursor: pointer; border-radius: 6px; border: 1px solid #30363d; background: #21262d; color: #e6edf3; padding: 7px 12px; }
  button:hover { background: #30363d; }
  button.primary { background: #1f6feb; border-color: #0b4fbd; color: #fff; }
  button.primary:hover { background: #388bfd; }
  button.ghost { background: transparent; border-color: transparent; color: #8b949e; }
  .launcher { box-shadow: 0 2px 8px rgba(0,0,0,.35); }
  .card { width: 360px; max-height: 78vh; overflow-y: auto; background: #0d1117; border: 1px solid #30363d; border-radius: 10px;
    padding: 14px; box-shadow: 0 8px 28px rgba(0,0,0,.5); }
  .head { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 8px; }
  .title { font-weight: 600; font-size: 14px; }
  .sub { color: #8b949e; font-size: 12px; margin: 0 0 10px; }
  .sub.warn { color: #d29922; }
  label { display: block; margin: 10px 0 3px; color: #8b949e; font-size: 12px; }
  input, textarea { width: 100%; font: inherit; color: #e6edf3; background: #010409; border: 1px solid #30363d; border-radius: 6px; padding: 6px 8px; }
  input:focus, textarea:focus { outline: 2px solid #1f6feb; outline-offset: -1px; }
  textarea { resize: vertical; min-height: 64px; }
  textarea.big { min-height: 150px; }
  .row { display: flex; gap: 8px; }
  .row > div { flex: 1; }
  .count { text-align: right; color: #6e7681; font-size: 11px; }
  .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 14px; }
  [hidden] { display: none !important; }
`;

export function mountNotesPanel(deps: NotesPanelDeps): NotesPanel {
  const host = document.createElement('div');
  host.style.cssText = 'all: initial;';
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = `
    <style>${STYLE}</style>
    <div class="wrap">
      <button class="launcher" type="button" hidden>Notes</button>
      <section class="card" hidden aria-label="LeetResume notes">
        <div class="head"><span class="title"></span><button class="ghost close" type="button" aria-label="Close">Close</button></div>
        <p class="sub"></p>
        <label for="thought" class="thought-label">Thought process</label>
        <textarea id="thought" class="big" maxlength="${NOTE_LIMITS.thoughtProcess}"
          placeholder="Think out loud: first instinct, dead ends, the insight. Saved as you type."></textarea>
        <div class="count"></div>
        <div class="solved-only">
          <div class="row">
            <div><label for="pattern">Pattern</label>
              <input id="pattern" list="patterns" maxlength="${NOTE_LIMITS.pattern}" placeholder="Two pointers" />
              <datalist id="patterns">${PATTERN_SUGGESTIONS.map((p) => `<option value="${p}"></option>`).join('')}</datalist></div>
          </div>
          <div class="row">
            <div><label for="time">Time</label><input id="time" maxlength="${NOTE_LIMITS.complexity}" placeholder="O(n)" /></div>
            <div><label for="space">Space</label><input id="space" maxlength="${NOTE_LIMITS.complexity}" placeholder="O(1)" /></div>
          </div>
          <label for="takeaway">Takeaway (one or two sentences)</label>
          <textarea id="takeaway" maxlength="${NOTE_LIMITS.takeaway}" placeholder="What would you tell a teammate?"></textarea>
          <div class="actions"><button class="skip" type="button">Skip</button><button class="primary save" type="button">Save &amp; sync</button></div>
        </div>
      </section>
    </div>`;

  const $ = <T extends HTMLElement>(sel: string): T => root.querySelector<T>(sel)!;
  const launcher = $<HTMLButtonElement>('.launcher');
  const card = $<HTMLElement>('.card');
  const title = $<HTMLElement>('.title');
  const sub = $<HTMLElement>('.sub');
  const thought = $<HTMLTextAreaElement>('#thought');
  const thoughtLabel = $<HTMLElement>('.thought-label');
  const thoughtHint = thought.placeholder;
  const count = $<HTMLElement>('.count');
  const solvedOnly = $<HTMLElement>('.solved-only');
  const pattern = $<HTMLInputElement>('#pattern');
  const time = $<HTMLInputElement>('#time');
  const space = $<HTMLInputElement>('#space');
  const takeaway = $<HTMLTextAreaElement>('#takeaway');
  const saveBtn = $<HTMLButtonElement>('.save');
  const skipBtn = $<HTMLButtonElement>('.skip');

  // LeetCode binds editor shortcuts on the page; keep our typing to ourselves.
  for (const type of ['keydown', 'keyup', 'keypress'] as const) card.addEventListener(type, (e) => e.stopPropagation());

  let slug: string | null = null;
  let solved: SolvedInfo | null = null;
  let ticker: ReturnType<typeof setInterval> | undefined;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let lastHold = 0;
  let released = false;
  let scratchpadButton = false;
  let closing: ReturnType<typeof setTimeout> | undefined;

  const updateCount = () => (count.textContent = `${thought.value.length} / ${NOTE_LIMITS.thoughtProcess}`);

  function renderCountdown() {
    if (!solved || released) return;
    const left = solved.releaseAt - Date.now();
    if (left <= 0) {
      released = true;
      sub.className = 'sub warn';
      sub.textContent = solved.missed
        ? 'Synced without notes.'
        : 'Synced without notes. Add them from the LeetResume popup, under Notes for solved problems.';
      solvedOnly.hidden = true;
      clearInterval(ticker);
      return;
    }
    sub.className = 'sub';
    const [verdict, ask] = solved.missed ? ['Not accepted', 'Add what happened'] : ['Accepted', 'Add notes now'];
    sub.textContent = `${verdict}. Syncing in ${formatCountdown(left)}. ${ask}, or skip. The timer waits while you type.`;
  }

  function show(mode: 'scratch' | 'solved') {
    card.hidden = false;
    launcher.hidden = true;
    solvedOnly.hidden = mode === 'scratch';
    const miss = mode === 'solved' && !!solved?.missed;
    thoughtLabel.textContent = miss ? 'What happened?' : 'Thought process';
    thought.placeholder = miss ? 'What went wrong, and what will you try next?' : thoughtHint;
    if (mode === 'scratch') {
      title.textContent = 'Scratchpad';
      sub.className = 'sub';
      sub.textContent = 'Saved on this device as you type. It becomes your thought process when you solve it.';
    }
  }

  function collapse() {
    card.hidden = true;
    renderLauncher();
  }

  function renderLauncher() {
    launcher.hidden = !scratchpadButton || slug === null || !card.hidden;
  }

  // While a miss form is up, the text box holds that attempt's note, never the scratchpad.
  async function flushDraft() {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    if (slug && !solved?.missed) await deps.saveDraft(slug, thought.value);
  }

  function loadScratchpad(problem: string) {
    void deps.loadDraft(problem).then((text) => {
      if (slug === problem && !solved?.missed && thought.value === '') {
        thought.value = text;
        updateCount();
      }
    });
  }

  /** Puts the finished form away and, after a miss, brings the scratchpad back. */
  function dismiss() {
    clearTimeout(closing);
    const wasMiss = !!solved?.missed;
    solved = null;
    saveBtn.disabled = skipBtn.disabled = false;
    if (wasMiss) {
      thought.value = '';
      updateCount();
      if (slug) loadScratchpad(slug);
    }
  }

  thought.addEventListener('input', () => {
    updateCount();
    clearTimeout(saveTimer);
    if (solved?.missed) return;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      if (slug) void deps.saveDraft(slug, thought.value);
    }, SAVE_DEBOUNCE_MS);
  });

  // Typing in any field asks the background for more time, at most every HOLD_EVERY_MS.
  const typing = () => {
    if (!solved || released || Date.now() - lastHold < HOLD_EVERY_MS) return;
    lastHold = Date.now();
    void deps.hold(solved.submissionId).then((releaseAt) => {
      if (releaseAt !== null && solved) solved.releaseAt = releaseAt;
    });
  };
  for (const el of [thought, pattern, time, space, takeaway]) el.addEventListener('input', typing);

  // A closed form that is still waiting reopens; otherwise this is the scratchpad.
  launcher.addEventListener('click', () => {
    const waiting = !!solved && !released;
    show(waiting ? 'solved' : 'scratch');
    if (waiting) renderCountdown();
  });
  $<HTMLButtonElement>('.close').addEventListener('click', () => {
    void flushDraft();
    // Closing the form is not skipping: the solve still syncs when its timer ends.
    collapse();
  });

  function collectNotes(): Notes | undefined {
    const notes: Notes = {
      ...(thought.value.trim() ? { thoughtProcess: thought.value } : {}),
      ...(pattern.value.trim() ? { pattern: pattern.value } : {}),
      ...(time.value.trim() ? { timeComplexity: time.value } : {}),
      ...(space.value.trim() ? { spaceComplexity: space.value } : {}),
      ...(takeaway.value.trim() ? { takeaway: takeaway.value } : {}),
    };
    return Object.keys(notes).length ? notes : undefined;
  }

  async function finish(withNotes: boolean) {
    if (!solved) return;
    const info = solved;
    saveBtn.disabled = skipBtn.disabled = true;
    await flushDraft();
    let found = false;
    try {
      found = await deps.submit(info.submissionId, withNotes ? collectNotes() : undefined);
    } catch {
      found = false;
    }
    if (solved !== info) return; // a newer submission has taken over the panel
    clearInterval(ticker);
    released = true;
    solvedOnly.hidden = true;
    if (found && withNotes && !info.missed) await deps.clearDraft(info.slug);
    sub.className = found ? 'sub' : 'sub warn';
    sub.textContent = !found
      ? 'This solve had already synced, so these notes could not be attached. Copy your text, then add it from the popup.'
      : withNotes
        ? 'Saved. Syncing to GitHub now.'
        : 'Skipped. Syncing to GitHub now.';
    closing = setTimeout(() => {
      dismiss();
      collapse();
    }, 2200);
  }

  saveBtn.addEventListener('click', () => void finish(true));
  skipBtn.addEventListener('click', () => void finish(false));
  root.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape' && !card.hidden) $<HTMLButtonElement>('.close').click();
  });

  document.documentElement.append(host);

  return {
    setScratchpadButton(enabled) {
      scratchpadButton = enabled;
      renderLauncher();
    },
    setProblem(next) {
      if (solved && !released) return; // finish the solved form before switching
      void flushDraft();
      dismiss();
      slug = next;
      collapse();
      thought.value = '';
      updateCount();
      if (next) loadScratchpad(next);
    },
    showDisconnected() {
      sub.className = 'sub warn';
      sub.textContent = 'LeetResume was reloaded or updated. Copy anything you typed, then reload this tab.';
    },
    showNotSaved() {
      if (solved && !released) return; // never replace a form the author is filling in
      show('scratch');
      title.textContent = 'Solve not saved';
      sub.className = 'sub warn';
      sub.textContent = 'LeetResume could not save this submission. Reload this tab, then submit again.';
    },
    showSolved(info) {
      // Submitting again must not discard what was typed about the previous attempt.
      if (solved && !released) {
        const previous = solved;
        const notes = collectNotes();
        void deps.submit(previous.submissionId, notes).then((found) => {
          if (found && notes && !previous.missed) return deps.clearDraft(previous.slug);
        });
      }
      if (saveTimer !== undefined) void flushDraft();
      clearTimeout(closing);
      if (solved || info.missed) thought.value = '';
      slug = info.slug;
      solved = { ...info };
      released = false;
      lastHold = 0;
      for (const el of [pattern, time, space, takeaway]) el.value = '';
      saveBtn.disabled = skipBtn.disabled = false;
      updateCount();
      if (!info.missed) {
        void deps.loadDraft(info.slug).then((text) => {
          if (text && !thought.value) thought.value = text;
          updateCount();
        });
      }
      title.textContent = `${info.missed ?? 'Solved'}: ${info.title}`;
      show('solved');
      renderCountdown();
      clearInterval(ticker);
      ticker = setInterval(renderCountdown, 1000);
    },
  };
}
