// GitHub's OAuth device flow for a GitHub App. It needs only the public client id:
// there is no client secret, so it is safe to run inside an extension.
import { GitHubError, type FetchLike } from '../sync/github';

export interface Tokens {
  accessToken: string;
  /** Milliseconds since the epoch; absent when the app's tokens do not expire. */
  expiresAt?: number;
  /** Single use: every renewal returns a new one. */
  refreshToken?: string;
}

export interface DeviceCode {
  deviceCode: string;
  /** The short code the user types at github.com/login/device. */
  userCode: string;
  expiresAt: number;
  intervalSec: number;
}

export type PollOutcome =
  | { status: 'granted'; tokens: Tokens }
  | { status: 'pending' }
  | { status: 'slow-down'; intervalSec?: number }
  | { status: 'failed'; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined);

async function post(doFetch: FetchLike, path: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await doFetch(`https://github.com/login/${path}`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
    });
  } catch (error) {
    throw new GitHubError('network', 0, `network error: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (res.status === 429 || res.status >= 500) throw new GitHubError('server', res.status, `GitHub sign-in: ${res.status}`);
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    data = undefined;
  }
  // OAuth errors arrive as { error } with various statuses; let the caller read them.
  if (!isRecord(data) || (!res.ok && !str(data.error))) {
    throw new GitHubError('unexpected', res.status, `GitHub sign-in failed (${res.status}).`);
  }
  return data;
}

function parseTokens(data: Record<string, unknown>, now: number): Tokens | null {
  const accessToken = str(data.access_token);
  if (!accessToken) return null;
  const lifetime = num(data.expires_in);
  const refreshToken = str(data.refresh_token);
  return {
    accessToken,
    ...(lifetime ? { expiresAt: now + lifetime * 1000 } : {}),
    ...(refreshToken ? { refreshToken } : {}),
  };
}

export async function requestDeviceCode(clientId: string, doFetch: FetchLike, now: number): Promise<DeviceCode> {
  const data = await post(doFetch, 'device/code', { client_id: clientId });
  const deviceCode = str(data.device_code);
  const userCode = str(data.user_code);
  if (!deviceCode || !userCode) {
    throw new GitHubError('unexpected', 200, `GitHub did not return a sign-in code${str(data.error) ? ` (${str(data.error)})` : ''}.`);
  }
  return { deviceCode, userCode, expiresAt: now + (num(data.expires_in) ?? 900) * 1000, intervalSec: num(data.interval) ?? 5 };
}

export async function pollForTokens(clientId: string, deviceCode: string, doFetch: FetchLike, now: number): Promise<PollOutcome> {
  const data = await post(doFetch, 'oauth/access_token', {
    client_id: clientId,
    device_code: deviceCode,
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
  });
  const tokens = parseTokens(data, now);
  if (tokens) return { status: 'granted', tokens };
  switch (str(data.error)) {
    case 'authorization_pending':
      return { status: 'pending' };
    case 'slow_down': {
      const intervalSec = num(data.interval);
      return { status: 'slow-down', ...(intervalSec ? { intervalSec } : {}) };
    }
    case 'expired_token':
      return { status: 'failed', message: 'The code expired. Start the sign-in again.' };
    case 'access_denied':
      return { status: 'failed', message: 'The sign-in was cancelled on GitHub.' };
    default:
      return { status: 'failed', message: `GitHub refused the sign-in (${str(data.error) ?? 'unknown error'}).` };
  }
}

/** New tokens, or null when GitHub says the refresh token can no longer be used. */
export async function refreshTokens(clientId: string, refreshToken: string, doFetch: FetchLike, now: number): Promise<Tokens | null> {
  const data = await post(doFetch, 'oauth/access_token', { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken });
  const tokens = parseTokens(data, now);
  if (tokens) return tokens;
  if (str(data.error) === 'bad_refresh_token') return null;
  throw new GitHubError('unexpected', 200, `GitHub could not renew the sign-in (${str(data.error) ?? 'unknown error'}).`);
}
