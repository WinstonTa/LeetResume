// The popup's notes editor: pick a solved problem, edit its write-up, queue the change.
import type { Notes } from '../../core/contract/types';
import type { NoteEdit } from '../../core/note-edits';
import { NOTE_LIMITS, PATTERN_SUGGESTIONS } from '../../core/notes';
import type { ProblemSummary } from '../../core/sync/engine';

export interface NotesEditorDeps {
  /** Problems currently in the repository's index. Rejects with a readable message. */
  listProblems(): Promise<ProblemSummary[]>;
  /** Edits saved here that have not been committed yet; shown instead of the repository's notes. */
  pendingEdits(): Promise<NoteEdit[]>;
  /** Queue the edit; `notes` undefined clears them. */
  saveEdit(slug: string, notes: Notes | undefined): Promise<void>;
}

/** Problems whose number or title contains every word typed, in the order given. */
export function filterProblems(problems: ProblemSummary[], query: string): ProblemSummary[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return problems;
  return problems.filter((p) => {
    const hay = `${p.frontendId} ${p.title}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function initNotesEditor(deps: NotesEditorDeps, doc: Document = document): void {
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const section = $<HTMLDetailsElement>('notes-section');
  const listView = $('notes-list-view');
  const filter = $<HTMLInputElement>('notes-filter');
  const message = $('notes-message');
  const list = $('notes-list');
  const form = $<HTMLFormElement>('notes-form');
  const title = $('notes-title');
  const thought = $<HTMLTextAreaElement>('n-thought');
  const pattern = $<HTMLInputElement>('n-pattern');
  const time = $<HTMLInputElement>('n-time');
  const space = $<HTMLInputElement>('n-space');
  const takeaway = $<HTMLTextAreaElement>('n-takeaway');
  const save = $<HTMLButtonElement>('notes-save');

  thought.maxLength = NOTE_LIMITS.thoughtProcess;
  pattern.maxLength = NOTE_LIMITS.pattern;
  time.maxLength = space.maxLength = NOTE_LIMITS.complexity;
  takeaway.maxLength = NOTE_LIMITS.takeaway;
  $('n-patterns').replaceChildren(
    ...PATTERN_SUGGESTIONS.map((p) => Object.assign(doc.createElement('option'), { value: p })),
  );

  let problems: ProblemSummary[] = [];
  let editing: ProblemSummary | null = null;

  function renderList() {
    list.replaceChildren(
      ...filterProblems(problems, filter.value).map((p) => {
        const li = doc.createElement('li');
        const button = doc.createElement('button');
        button.type = 'button';
        const name = doc.createElement('span');
        name.textContent = `${p.frontendId}. ${p.title}`;
        const tag = doc.createElement('span');
        tag.className = 'tag';
        tag.textContent = p.notes ? 'has notes' : 'no notes';
        button.append(name, tag);
        button.addEventListener('click', () => open(p));
        li.append(button);
        return li;
      }),
    );
  }

  async function load() {
    message.textContent = 'Loading from GitHub…';
    message.className = '';
    list.replaceChildren();
    try {
      const [fresh, pending] = await Promise.all([deps.listProblems(), deps.pendingEdits()]);
      const overlay = new Map(pending.map((e) => [e.slug, e.notes]));
      problems = fresh.map((p) => {
        if (!overlay.has(p.slug)) return p;
        const { notes: _old, ...rest } = p;
        const notes = overlay.get(p.slug);
        return notes ? { ...rest, notes } : rest;
      });
      message.textContent = problems.length ? '' : 'No solved problems in the repository yet.';
      renderList();
    } catch (error) {
      message.textContent = errorText(error);
      message.className = 'bad';
    }
  }

  function open(p: ProblemSummary) {
    editing = p;
    title.textContent = `${p.frontendId}. ${p.title}`;
    thought.value = p.notes?.thoughtProcess ?? '';
    pattern.value = p.notes?.pattern ?? '';
    time.value = p.notes?.timeComplexity ?? '';
    space.value = p.notes?.spaceComplexity ?? '';
    takeaway.value = p.notes?.takeaway ?? '';
    listView.hidden = true;
    form.hidden = false;
    thought.focus();
  }

  function back() {
    editing = null;
    form.hidden = true;
    listView.hidden = false;
    renderList();
  }

  function collect(): Notes | undefined {
    const notes: Notes = {
      ...(thought.value.trim() ? { thoughtProcess: thought.value.trim() } : {}),
      ...(pattern.value.trim() ? { pattern: pattern.value.trim() } : {}),
      ...(time.value.trim() ? { timeComplexity: time.value.trim() } : {}),
      ...(space.value.trim() ? { spaceComplexity: space.value.trim() } : {}),
      ...(takeaway.value.trim() ? { takeaway: takeaway.value.trim() } : {}),
    };
    return Object.keys(notes).length ? notes : undefined;
  }

  section.addEventListener('toggle', () => {
    if (section.open && !editing) void load();
  });
  filter.addEventListener('input', renderList);
  $('notes-back').addEventListener('click', back);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!editing) return;
    const target = editing;
    const notes = collect();
    save.disabled = true;
    try {
      await deps.saveEdit(target.slug, notes);
      // Keep the list in step with what was saved, so reopening shows it before the commit lands.
      const { notes: _old, ...rest } = target;
      problems = problems.map((p) => (p.slug === target.slug ? (notes ? { ...rest, notes } : rest) : p));
      back();
      message.textContent = `Saved notes for ${target.title}. Syncing…`;
      message.className = 'good';
    } catch (error) {
      message.textContent = errorText(error);
      message.className = 'bad';
      listView.hidden = false;
    } finally {
      save.disabled = false;
    }
  });
}
