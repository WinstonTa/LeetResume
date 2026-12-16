// Storage for the content script. When the extension is reloaded or updated, a tab
// that was already open keeps running the old script with no extension APIs.
import type { KeyValueStorage } from './pending';

/**
 * `area` returns undefined once the script is disconnected. Reads then find nothing
 * and writes call `onDisconnected`, so the author can be told instead of an error
 * being thrown into LeetCode's page.
 */
export function tabStorage(
  area: () => { get(key: string): Promise<Record<string, unknown>>; set(items: Record<string, unknown>): Promise<void> } | undefined,
  onDisconnected: () => void,
): KeyValueStorage {
  return {
    get: async (key) => (await area()?.get(key))?.[key],
    set: async (key, value) => {
      const connected = area();
      if (connected) await connected.set({ [key]: value });
      else onDisconnected();
    },
  };
}
