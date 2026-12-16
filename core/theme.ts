// The popup's light or dark appearance. Follows the system until the user picks one.
export type Theme = 'light' | 'dark';

export const THEME_KEY = 'leetresume-theme';

export function resolveTheme(stored: unknown, systemPrefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored;
  return systemPrefersDark ? 'dark' : 'light';
}
