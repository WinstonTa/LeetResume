// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { filterProblems, initNotesEditor, type NotesEditorDeps } from '../entrypoints/popup/notes-editor';
import type { ProblemSummary } from '../core/sync/engine';

const problems: ProblemSummary[] = [
  { slug: 'add-two-numbers', frontendId: '2', title: 'Add Two Numbers', difficulty: 'Medium', lastAt: 20 },
  { slug: 'two-sum', frontendId: '1', title: 'Two Sum', difficulty: 'Easy', lastAt: 10, notes: { pattern: 'Hash map', thoughtProcess: 'Complement.' } },
];

describe('filterProblems', () => {
  it('matches by title words or number, ignoring case', () => {
    expect(filterProblems(problems, 'two').map((p) => p.slug)).toEqual(['add-two-numbers', 'two-sum']);
    expect(filterProblems(problems, 'SUM').map((p) => p.slug)).toEqual(['two-sum']);
    expect(filterProblems(problems, '2').map((p) => p.slug)).toEqual(['add-two-numbers']);
    expect(filterProblems(problems, 'add numbers').map((p) => p.slug)).toEqual(['add-two-numbers']);
    expect(filterProblems(problems, 'zzz')).toEqual([]);
  });
  it('returns everything for a blank query', () => {
    expect(filterProblems(problems, '  ')).toHaveLength(2);
  });
});

let deps: NotesEditorDeps & { saveEdit: ReturnType<typeof vi.fn>; listProblems: ReturnType<typeof vi.fn> };
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};
const openSection = async () => {
  el<HTMLDetailsElement>('notes-section').open = true;
  await flush();
};
const rows = () => [...document.querySelectorAll<HTMLButtonElement>('#notes-list button')];
const set = (id: string, value: string) => (el<HTMLInputElement>(id).value = value);

beforeEach(() => {
  const html = readFileSync(path.resolve(__dirname, '..', 'entrypoints', 'popup', 'index.html'), 'utf8');
  document.body.innerHTML = /<main>[\s\S]*<\/main>/.exec(html)![0];
  deps = {
    listProblems: vi.fn(async () => problems),
    pendingEdits: vi.fn(async () => []),
    saveEdit: vi.fn(async () => undefined),
  };
  initNotesEditor(deps);
});

describe('notes editor', () => {
  it('loads and lists problems when the section opens', async () => {
    await openSection();
    expect(rows().map((r) => r.textContent)).toEqual(['2. Add Two Numbershas no notes'.replace('has no', 'no'), '1. Two Sumhas notes']);
  });

  it('filters the list as you type', async () => {
    await openSection();
    set('notes-filter', 'sum');
    el('notes-filter').dispatchEvent(new Event('input'));
    expect(rows()).toHaveLength(1);
  });

  it('shows why loading failed', async () => {
    deps.listProblems.mockRejectedValueOnce(new Error('Connect GitHub first.'));
    await openSection();
    expect(el('notes-message').textContent).toBe('Connect GitHub first.');
    expect(el('notes-message').className).toBe('bad');
  });

  it('opens a problem with its existing notes filled in', async () => {
    await openSection();
    rows()[1]!.click();
    expect(el('notes-form').hidden).toBe(false);
    expect(el('notes-title').textContent).toBe('1. Two Sum');
    expect(el<HTMLTextAreaElement>('n-thought').value).toBe('Complement.');
    expect(el<HTMLInputElement>('n-pattern').value).toBe('Hash map');
  });

  it('saves the edited fields and returns to the list', async () => {
    await openSection();
    rows()[0]!.click();
    set('n-thought', ' Carry the one. ');
    set('n-pattern', 'Linked list');
    set('n-time', 'O(n)');
    el<HTMLFormElement>('notes-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(deps.saveEdit).toHaveBeenCalledWith('add-two-numbers', { thoughtProcess: 'Carry the one.', pattern: 'Linked list', timeComplexity: 'O(n)' });
    expect(el('notes-form').hidden).toBe(true);
    expect(el('notes-message').textContent).toContain('Add Two Numbers');
    expect(rows()[0]!.textContent).toContain('has notes');
  });

  it('clearing every field saves undefined, which removes the notes', async () => {
    await openSection();
    rows()[1]!.click();
    for (const id of ['n-thought', 'n-pattern', 'n-time', 'n-space', 'n-takeaway']) set(id, '');
    el<HTMLFormElement>('notes-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(deps.saveEdit).toHaveBeenCalledWith('two-sum', undefined);
    expect(rows()[1]!.textContent).toContain('no notes');
  });

  it('shows a save failure and stays on the form', async () => {
    deps.saveEdit.mockRejectedValueOnce(new Error('worker unreachable'));
    await openSection();
    rows()[0]!.click();
    set('n-pattern', 'x');
    el<HTMLFormElement>('notes-form').dispatchEvent(new Event('submit', { cancelable: true }));
    await flush();
    expect(el('notes-message').textContent).toBe('worker unreachable');
    expect(el('notes-form').hidden).toBe(false);
  });

  it('prefers a queued edit over the repository copy when opening', async () => {
    deps.pendingEdits = async () => [{ slug: 'two-sum', notes: { pattern: 'Queued' }, queuedAt: 1 }];
    document.body.innerHTML = document.body.innerHTML; // fresh listeners
    initNotesEditor(deps);
    await openSection();
    rows().find((r) => r.textContent!.includes('Two Sum'))!.click();
    expect(el<HTMLInputElement>('n-pattern').value).toBe('Queued');
  });

  it('Back returns to the list without saving', async () => {
    await openSection();
    rows()[0]!.click();
    el('notes-back').click();
    expect(el('notes-form').hidden).toBe(true);
    expect(deps.saveEdit).not.toHaveBeenCalled();
  });
});
