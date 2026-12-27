// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatCountdown, mountNotesPanel, type NotesPanel, type NotesPanelDeps } from '../ui/notes-panel';

describe('formatCountdown', () => {
  it.each([
    [90_000, '1:30'],
    [83_000, '1:23'],
    [9_001, '0:10'],
    [1_000, '0:01'],
    [0, '0:00'],
    [-5_000, '0:00'],
  ])('%i ms -> %s', (ms, text) => expect(formatCountdown(ms)).toBe(text));
});

const NOW = 1_800_000_000_000;

let drafts: Record<string, string>;
let deps: NotesPanelDeps & { submit: ReturnType<typeof vi.fn>; hold: ReturnType<typeof vi.fn> };
let panel: NotesPanel;

const root = () => document.documentElement.lastElementChild!.shadowRoot!;
const q = <T extends Element>(sel: string) => root().querySelector<T>(sel)!;
const type = (sel: string, value: string) => {
  const el = q<HTMLInputElement | HTMLTextAreaElement>(sel);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
};
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  drafts = {};
  deps = {
    loadDraft: async (slug) => drafts[slug] ?? '',
    saveDraft: async (slug, text) => void (drafts[slug] = text),
    clearDraft: async (slug) => void delete drafts[slug],
    submit: vi.fn(async () => true),
    hold: vi.fn(async () => NOW + 200_000),
  };
  panel = mountNotesPanel(deps);
  panel.setScratchpadButton(true);
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.lastElementChild?.remove();
});

describe('scratchpad', () => {
  it('offers no Notes button while Developer mode is off, on any page change', () => {
    panel.setScratchpadButton(false);
    panel.setProblem('two-sum');
    expect(q<HTMLElement>('.launcher').hidden).toBe(true);
    panel.setScratchpadButton(true);
    expect(q<HTMLElement>('.launcher').hidden).toBe(false);
    q<HTMLButtonElement>('.launcher').click();
    panel.setScratchpadButton(true);
    expect(q<HTMLElement>('.launcher').hidden).toBe(true); // not over the open scratchpad
  });

  it('shows a launcher on a problem page and none elsewhere', async () => {
    expect(q<HTMLElement>('.launcher').hidden).toBe(true);
    panel.setProblem('two-sum');
    expect(q<HTMLElement>('.launcher').hidden).toBe(false);
    panel.setProblem(null);
    expect(q<HTMLElement>('.launcher').hidden).toBe(true);
  });

  it('autosaves what is typed, after a short pause', async () => {
    panel.setProblem('two-sum');
    q<HTMLButtonElement>('.launcher').click();
    type('#thought', 'brute force first');
    expect(drafts['two-sum']).toBeUndefined();
    await vi.advanceTimersByTimeAsync(600);
    expect(drafts['two-sum']).toBe('brute force first');
  });

  it('does not overwrite text typed before the saved draft finished loading', async () => {
    drafts['two-sum'] = 'older draft';
    panel.setProblem('two-sum');
    type('#thought', 'typed already');
    await flush();
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('typed already');
  });

  it('restores the saved draft when the problem is opened', async () => {
    drafts['two-sum'] = 'earlier thoughts';
    panel.setProblem('two-sum');
    await flush();
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('earlier thoughts');
  });

  it('keeps drafts separate per problem', async () => {
    drafts['a'] = 'A text';
    drafts['b'] = 'B text';
    panel.setProblem('a');
    await flush();
    panel.setProblem('b');
    await flush();
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('B text');
  });
});

describe('after a solve is accepted', () => {
  const info = { submissionId: '77', slug: 'two-sum', title: 'Two Sum', releaseAt: NOW + 90_000 };

  it('opens the form with the scratchpad text and a countdown', async () => {
    drafts['two-sum'] = 'my reasoning';
    panel.setProblem('two-sum');
    panel.showSolved(info);
    await flush();
    expect(q<HTMLElement>('.card').hidden).toBe(false);
    expect(q<HTMLElement>('.title').textContent).toBe('Solved: Two Sum');
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('my reasoning');
    expect(q<HTMLElement>('.sub').textContent).toContain('1:30');
  });

  it('submits the filled-in fields and clears the draft', async () => {
    drafts['two-sum'] = 'old';
    panel.showSolved(info);
    await flush();
    type('#thought', 'Look up the complement.');
    type('#pattern', 'Hash map');
    type('#time', 'O(n)');
    type('#space', 'O(n)');
    type('#takeaway', 'Trade space for time.');
    q<HTMLButtonElement>('.save').click();
    await flush();
    expect(deps.submit).toHaveBeenCalledWith('77', {
      thoughtProcess: 'Look up the complement.',
      pattern: 'Hash map',
      timeComplexity: 'O(n)',
      spaceComplexity: 'O(n)',
      takeaway: 'Trade space for time.',
    });
    expect(drafts['two-sum']).toBeUndefined();
    expect(q<HTMLElement>('.sub').textContent).toContain('Saved');
  });

  it('omits blank fields', async () => {
    panel.showSolved(info);
    await flush();
    type('#pattern', 'DP');
    q<HTMLButtonElement>('.save').click();
    await flush();
    expect(deps.submit).toHaveBeenCalledWith('77', { pattern: 'DP' });
  });

  it('skip submits no notes and keeps the scratchpad text', async () => {
    drafts['two-sum'] = 'keep me';
    panel.showSolved(info);
    await flush();
    q<HTMLButtonElement>('.skip').click();
    await flush();
    expect(deps.submit).toHaveBeenCalledWith('77', undefined);
    expect(drafts['two-sum']).toBe('keep me');
  });

  it('asks for more time while typing, but not on every keystroke', async () => {
    panel.showSolved(info);
    await flush();
    type('#pattern', 'D');
    type('#pattern', 'DP');
    type('#time', 'O(n)');
    expect(deps.hold).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(21_000);
    type('#takeaway', 'x');
    expect(deps.hold).toHaveBeenCalledTimes(2);
  });

  it('counts down and says so when the timer runs out', async () => {
    panel.showSolved(info);
    await flush();
    await vi.advanceTimersByTimeAsync(91_000);
    expect(q<HTMLElement>('.sub').textContent).toContain('Synced without notes');
    expect(q<HTMLElement>('.solved-only').hidden).toBe(true);
  });

  it('closing the form does not skip: the timer still decides', async () => {
    panel.showSolved(info);
    await flush();
    q<HTMLButtonElement>('.close').click();
    expect(q<HTMLElement>('.card').hidden).toBe(true);
    expect(deps.submit).not.toHaveBeenCalled();
  });

  it('is honest when the solve had already synced', async () => {
    deps.submit.mockResolvedValueOnce(false);
    drafts['two-sum'] = 'precious';
    panel.showSolved(info);
    await flush();
    type('#pattern', 'DP');
    q<HTMLButtonElement>('.save').click();
    await flush();
    expect(q<HTMLElement>('.sub').textContent).toContain('already synced');
    expect(drafts['two-sum']).toBeDefined();
  });

  it('does not lose the form to a problem switch while it is open', async () => {
    panel.showSolved(info);
    await flush();
    panel.setProblem('add-two-numbers');
    expect(q<HTMLElement>('.title').textContent).toBe('Solved: Two Sum');
  });
});

describe('capture failures', () => {
  it('says the solve was not saved and how to recover', () => {
    panel.setProblem('two-sum');
    panel.showNotSaved();
    expect(q<HTMLElement>('.card').hidden).toBe(false);
    expect(q('.title').textContent).toBe('Solve not saved');
    expect(q('.sub').textContent).toContain('Reload this tab');
    expect(q<HTMLElement>('.solved-only').hidden).toBe(true);
  });

  it('leaves an open notes form alone', () => {
    panel.showSolved({ submissionId: '1', slug: 'two-sum', title: 'Two Sum', releaseAt: NOW + 90_000 });
    panel.showNotSaved();
    expect(q('.title').textContent).toBe('Solved: Two Sum');
  });
});

describe('a disconnected tab', () => {
  it('asks for a reload without discarding what was typed', () => {
    panel.setProblem('two-sum');
    q<HTMLButtonElement>('.launcher').click();
    type('#thought', 'use a map');
    panel.showDisconnected();
    expect(q('.sub').textContent).toContain('reload this tab');
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('use a map');
  });
});

describe('after a missed submission', () => {
  const miss = (submissionId = '1') => ({ submissionId, slug: 'two-sum', title: 'Two Sum', releaseAt: NOW + 90_000, missed: 'Wrong Answer' });

  beforeEach(async () => {
    drafts['two-sum'] = 'my scratchpad';
    panel.setProblem('two-sum');
    await flush();
  });

  it('asks what happened, in an empty box', async () => {
    panel.showSolved(miss());
    await flush();
    expect(q('.title').textContent).toBe('Wrong Answer: Two Sum');
    expect(q('.thought-label').textContent).toBe('What happened?');
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('');
  });

  it('saves the note to that attempt and leaves the scratchpad alone', async () => {
    panel.showSolved(miss());
    type('#thought', 'off by one');
    q<HTMLButtonElement>('.save').click();
    await vi.advanceTimersByTimeAsync(3000);
    expect(deps.submit).toHaveBeenCalledWith('1', { thoughtProcess: 'off by one' });
    expect(drafts['two-sum']).toBe('my scratchpad');
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('my scratchpad');
  });

  it('keeps what was typed when the next submission arrives first', async () => {
    panel.showSolved(miss('1'));
    type('#thought', 'off by one');
    panel.showSolved(miss('2'));
    await flush();
    expect(deps.submit).toHaveBeenCalledWith('1', { thoughtProcess: 'off by one' });
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('');
  });

  it('gives the accept form the scratchpad, not the miss note', async () => {
    panel.showSolved(miss('1'));
    type('#thought', 'off by one');
    panel.showSolved({ submissionId: '2', slug: 'two-sum', title: 'Two Sum', releaseAt: NOW + 90_000 });
    await flush();
    expect(q<HTMLTextAreaElement>('#thought').value).toBe('my scratchpad');
  });

  it('is not closed by the previous form finishing', async () => {
    panel.showSolved(miss('1'));
    q<HTMLButtonElement>('.skip').click();
    await flush();
    panel.showSolved(miss('2'));
    await vi.advanceTimersByTimeAsync(3000);
    expect(q<HTMLElement>('.card').hidden).toBe(false);
  });
});
