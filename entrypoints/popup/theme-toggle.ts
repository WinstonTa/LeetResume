// The switch at the top right of the popup. localStorage, not extension storage, so
// the theme is applied before the first paint.
import { THEME_KEY, resolveTheme, type Theme } from '../../core/theme';

export function initThemeToggle(button: HTMLElement): void {
  const apply = (theme: Theme) => {
    document.documentElement.dataset.theme = theme;
    button.setAttribute('aria-checked', String(theme === 'dark'));
    button.title = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode';
  };
  apply(resolveTheme(localStorage.getItem(THEME_KEY), matchMedia('(prefers-color-scheme: dark)').matches));
  button.addEventListener('click', () => {
    const next: Theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem(THEME_KEY, next);
    apply(next);
  });
}
