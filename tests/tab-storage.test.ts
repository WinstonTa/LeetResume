import { describe, expect, it, vi } from 'vitest';
import { tabStorage } from '../core/tab-storage';

describe('tabStorage', () => {
  it('reads and writes while the extension is connected', async () => {
    const data: Record<string, unknown> = {};
    const lost = vi.fn();
    const storage = tabStorage(() => ({ get: async (k) => ({ [k]: data[k] }), set: async (items) => void Object.assign(data, items) }), lost);
    await storage.set('a', 1);
    expect(await storage.get('a')).toBe(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it('neither throws nor loses silently once disconnected', async () => {
    const lost = vi.fn();
    const storage = tabStorage(() => undefined, lost);
    await expect(storage.get('a')).resolves.toBeUndefined();
    expect(lost).not.toHaveBeenCalled();
    await expect(storage.set('a', 1)).resolves.toBeUndefined();
    expect(lost).toHaveBeenCalled();
  });
});
