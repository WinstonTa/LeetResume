// Floating "Copy LeetResume log" button, shown while Developer mode is on. It lives
// inside a shadow root so LeetCode's CSS cannot affect it.

const STYLE = `
  button { font: 12px/1 system-ui, sans-serif; padding: 9px 12px; color: #fff; background: #1f6feb;
    border: 1px solid #0b4fbd; border-radius: 6px; cursor: pointer; box-shadow: 0 2px 8px rgba(0,0,0,.35); }
  button:hover { background: #388bfd; }
  textarea { display: block; width: 460px; height: 260px; margin-bottom: 8px; font: 11px/1.3 ui-monospace, monospace; }
`;

/** Returns a function that removes the button again. */
export function mountDiagnosticsButton(buildReport: () => Promise<string>): () => void {
  const host = document.createElement('div');
  host.style.cssText = 'all: initial; position: fixed; right: 12px; bottom: 12px; z-index: 2147483647;';
  const root = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = STYLE;
  const button = document.createElement('button');
  button.type = 'button';
  const LABEL = 'Copy LeetResume log';
  button.textContent = LABEL;
  root.append(style, button);

  const reset = () => setTimeout(() => (button.textContent = LABEL), 3000);

  button.addEventListener('click', async () => {
    let report: string;
    try {
      report = await buildReport();
    } catch (error) {
      button.textContent = 'Could not build the log';
      console.warn('[LeetResume] diagnostics failed', error);
      reset();
      return;
    }
    const lines = report.split('\n').length;
    try {
      await navigator.clipboard.writeText(report);
      button.textContent = `Copied ${lines} lines`;
      reset();
    } catch {
      // Clipboard blocked: show the text selected so Ctrl+C works.
      const area = document.createElement('textarea');
      area.value = report;
      root.prepend(area);
      area.select();
      button.textContent = 'Press Ctrl+C now';
    }
  });

  document.documentElement.appendChild(host);
  return () => host.remove();
}
