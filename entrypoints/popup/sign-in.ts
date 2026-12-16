// The popup's "Sign in with GitHub" controls. The background worker does the signing
// in; this only shows where it has got to.
import type { AuthState } from '../../core/auth/session';
import type { BackgroundReply, RuntimeMessage } from '../../core/messages';

export interface SignInDeps {
  /** False until a GitHub App is configured; only the token option is then shown. */
  available: boolean;
  installUrl: string;
  state(): Promise<AuthState>;
  requestPermission(): Promise<boolean>;
  send(message: RuntimeMessage): Promise<BackgroundReply>;
  copy(text: string): Promise<void>;
  openVerification(): void;
}

export function initSignIn(deps: SignInDeps, doc: Document = document): { render(): Promise<void> } {
  const $ = <T extends HTMLElement>(id: string) => doc.getElementById(id) as T;
  const message = $('signin-message');
  const repo = $<HTMLInputElement>('repo');
  const say = (text: string, bad = false) => {
    message.textContent = text;
    message.className = bad ? 'bad' : 'hint';
  };
  let reposLoaded = false;

  async function loadRepos() {
    reposLoaded = true;
    say('Loading your repositories…');
    const reply = await deps.send({ type: 'list-repos' });
    if (!reply.ok) return say(reply.error, true);
    const repos = reply.repos ?? [];
    $('repos').replaceChildren(...repos.map((value) => Object.assign(doc.createElement('option'), { value })));
    if (repos.length === 0) return say('Next, choose a repository with the link above, then press Refresh list.');
    if (repos.length === 1 && !repo.value) repo.value = repos[0]!;
    say('Pick a repository below, then press Save.');
  }

  async function render() {
    if (!deps.available) return;
    const { tokens, pending, error } = await deps.state();
    const tokenSection = $<HTMLDetailsElement>('token-section');
    if ($('signin').hidden) {
      // First render: fold the token option away behind the sign-in button.
      $('signin').hidden = false;
      tokenSection.querySelector('summary')!.hidden = false;
      tokenSection.open = false;
    }
    $('code-view').hidden = !pending;
    $('signed-in').hidden = !!pending || !tokens;
    $('signed-out').hidden = !!pending || !!tokens;
    $('user-code').textContent = pending?.userCode ?? '';

    if (tokens && !pending) {
      if (!reposLoaded) await loadRepos();
      return;
    }
    reposLoaded = false;
    say(error && !pending ? error : '', !!error);
  }

  $<HTMLAnchorElement>('install-link').href = deps.installUrl;
  $('sign-in').addEventListener('click', async () => {
    // The permission request has to come first, while this still counts as a click.
    if (!(await deps.requestPermission().catch(() => false))) return say('LeetResume needs that permission to sign in with GitHub.', true);
    say('Asking GitHub for a code…');
    const reply = await deps.send({ type: 'sign-in' });
    if (!reply.ok) return say(reply.error, true);
    await render();
  });
  for (const id of ['cancel-sign-in', 'sign-out']) {
    $(id).addEventListener('click', async () => {
      await deps.send({ type: 'sign-out' });
      await render();
    });
  }
  $('copy-code').addEventListener('click', async () => {
    await deps.copy($('user-code').textContent ?? '');
    say('Code copied.');
  });
  $('open-github').addEventListener('click', () => deps.openVerification());
  $('refresh-repos').addEventListener('click', () => void loadRepos());

  return { render };
}
