// The signed-in state, kept in chrome.storage.local. Only the background worker may
// use this to renew tokens: a refresh token works once, so two renewals at the same
// moment would sign the user out.
import type { KeyValueStorage } from '../pending';
import type { FetchLike } from '../sync/github';
import { pollForTokens, refreshTokens, requestDeviceCode, type DeviceCode, type Tokens } from './device-flow';

export const AUTH_KEY = 'githubAuth';

export interface AuthState {
  pending?: DeviceCode;
  tokens?: Tokens;
  /** Why the last sign-in ended, for the popup. */
  error?: string;
}

export class SignInRequiredError extends Error {
  constructor() {
    super('Sign in to GitHub again from the LeetResume popup.');
    this.name = 'SignInRequiredError';
  }
}

/** Renew this long before expiry, so a token never lapses in the middle of a sync. */
const RENEW_MARGIN_MS = 5 * 60_000;

export async function readAuthState(storage: KeyValueStorage): Promise<AuthState> {
  const raw = await storage.get(AUTH_KEY);
  return typeof raw === 'object' && raw !== null ? (raw as AuthState) : {};
}

export class AuthSession {
  private renewing: Promise<string> | null = null;
  private polling: Promise<void> | null = null;
  /** Bumped by sign-in and sign-out, so a slower request cannot undo either. */
  private generation = 0;

  constructor(
    private readonly storage: KeyValueStorage,
    private readonly clientId: string,
    private readonly doFetch: FetchLike = (input, init) => fetch(input, init),
    private readonly now: () => number = Date.now,
  ) {}

  state(): Promise<AuthState> {
    return readAuthState(this.storage);
  }

  private save(state: AuthState): Promise<void> {
    return this.storage.set(AUTH_KEY, state);
  }

  /** Asks GitHub for a code. The caller then runs waitForApproval(). */
  async start(): Promise<DeviceCode> {
    const generation = ++this.generation;
    const pending = await requestDeviceCode(this.clientId, this.doFetch, this.now());
    const { tokens } = await this.state();
    if (generation === this.generation) await this.save({ pending, ...(tokens ? { tokens } : {}) });
    return pending;
  }

  async signOut(): Promise<void> {
    this.generation++;
    await this.save({});
  }

  /**
   * Polls until the pending code is approved, refused or expired. Safe to call at any
   * time, including after the service worker restarted: one loop runs, or none.
   */
  waitForApproval(sleep: (ms: number) => Promise<void>): Promise<void> {
    this.polling ??= this.poll(sleep).finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  private async poll(sleep: (ms: number) => Promise<void>): Promise<void> {
    for (;;) {
      const { pending } = await this.state();
      if (!pending) return;
      await sleep(pending.intervalSec * 1000);

      const generation = this.generation;
      const current = await this.state();
      if (!current.pending) return;
      if (current.pending.deviceCode !== pending.deviceCode) continue;
      const keep = current.tokens ? { tokens: current.tokens } : {};
      if (this.now() >= pending.expiresAt) {
        await this.save({ ...keep, error: 'The code expired. Start the sign-in again.' });
        return;
      }

      let outcome;
      try {
        outcome = await pollForTokens(this.clientId, pending.deviceCode, this.doFetch, this.now());
      } catch {
        continue; // offline or GitHub unavailable: the code stays valid until it expires
      }
      if (generation !== this.generation) continue;
      if (outcome.status === 'granted') return this.save({ tokens: outcome.tokens });
      if (outcome.status === 'failed') return this.save({ ...keep, error: outcome.message });
      if (outcome.status === 'slow-down') {
        await this.save({ ...keep, pending: { ...pending, intervalSec: outcome.intervalSec ?? pending.intervalSec + 5 } });
      }
    }
  }

  /** A token that is good for at least a few more minutes, renewing it if needed. */
  async accessToken(): Promise<string> {
    const { tokens } = await this.state();
    if (!tokens) throw new SignInRequiredError();
    if (tokens.expiresAt === undefined || tokens.expiresAt - RENEW_MARGIN_MS > this.now()) return tokens.accessToken;
    this.renewing ??= this.renew().finally(() => {
      this.renewing = null;
    });
    return this.renewing;
  }

  private async renew(): Promise<string> {
    const generation = this.generation;
    const { tokens } = await this.state();
    const next = tokens?.refreshToken ? await refreshTokens(this.clientId, tokens.refreshToken, this.doFetch, this.now()) : null;
    if (generation !== this.generation) throw new SignInRequiredError();
    if (!next) {
      await this.save({ error: 'Your GitHub sign-in expired.' });
      throw new SignInRequiredError();
    }
    await this.save({ ...(await this.state()), tokens: next });
    return next.accessToken;
  }
}
