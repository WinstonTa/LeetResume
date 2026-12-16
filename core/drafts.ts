import { NOTE_LIMITS } from './notes';
import type { KeyValueStorage } from './pending';

const KEY = 'noteDrafts';
const MAX_DRAFTS = 50;

interface Draft {
  text: string;
  updatedAt: number;
}

/**
 * The scratchpad: free text the author jots while solving, kept per problem so a
 * reload or a closed tab loses nothing. It becomes the thought-process field when
 * the solve is accepted. Serialized like PendingStore so rapid saves cannot clobber each other.
 */
export class DraftStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly now: () => number = Date.now,
  ) {}

  get(slug: string): Promise<string> {
    return this.serialize(async () => (await this.read())[slug]?.text ?? '');
  }

  /** Saves the text, or deletes the draft when it is blank. Only the newest MAX_DRAFTS are kept. */
  set(slug: string, text: string): Promise<void> {
    return this.serialize(async () => {
      const all = await this.read();
      if (text.trim() === '') delete all[slug];
      else all[slug] = { text: text.slice(0, NOTE_LIMITS.thoughtProcess), updatedAt: this.now() };
      const newest = Object.entries(all)
        .sort(([, a], [, b]) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_DRAFTS);
      await this.storage.set(KEY, Object.fromEntries(newest));
    });
  }

  clear(slug: string): Promise<void> {
    return this.set(slug, '');
  }

  private async read(): Promise<Record<string, Draft>> {
    const raw = await this.storage.get(KEY);
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
    const out: Record<string, Draft> = {};
    for (const [slug, value] of Object.entries(raw)) {
      const d = value as Partial<Draft> | null;
      if (d && typeof d.text === 'string' && typeof d.updatedAt === 'number') out[slug] = { text: d.text, updatedAt: d.updatedAt };
    }
    return out;
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
