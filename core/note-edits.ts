import type { Notes } from './contract/types';
import type { KeyValueStorage } from './pending';
import { sanitizeNotes } from './notes';

const KEY = 'pendingNoteEdits';

/**
 * An edit to the notes of a problem that is already in the repository. `notes` is the
 * complete form (a blank field means "remove it"); null clears them. Only the latest
 * edit per problem is kept, since it replaces the earlier one anyway.
 */
export interface NoteEdit {
  slug: string;
  notes: Notes | null;
  /** Identifies this exact edit, so a sync never removes a newer one saved while it ran. */
  queuedAt: number;
}

/** Durable queue of note edits waiting to be committed. Serialized like PendingStore. */
export class NoteEditStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly now: () => number = Date.now,
  ) {}

  put(slug: string, notes: unknown): Promise<NoteEdit> {
    return this.serialize(async () => {
      const all = await this.read();
      const edit: NoteEdit = { slug, notes: sanitizeNotes(notes), queuedAt: Math.max(this.now(), (all[slug]?.queuedAt ?? 0) + 1) };
      all[slug] = edit;
      await this.storage.set(KEY, all);
      return edit;
    });
  }

  list(): Promise<NoteEdit[]> {
    return this.serialize(async () => Object.values(await this.read()).sort((a, b) => a.queuedAt - b.queuedAt));
  }

  /** Removes exactly these edits; one replaced by a newer edit meanwhile stays queued. */
  removeApplied(applied: NoteEdit[]): Promise<void> {
    return this.serialize(async () => {
      const all = await this.read();
      let changed = false;
      for (const edit of applied) {
        if (all[edit.slug]?.queuedAt === edit.queuedAt) {
          delete all[edit.slug];
          changed = true;
        }
      }
      if (changed) await this.storage.set(KEY, all);
    });
  }

  private async read(): Promise<Record<string, NoteEdit>> {
    const raw = await this.storage.get(KEY);
    return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? { ...(raw as Record<string, NoteEdit>) } : {};
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.tail.then(task, task);
    this.tail = run.catch(() => undefined);
    return run;
  }
}
