import { PRODUCTION_APP_HOST, acceptedRedirectUri } from '../../shared/prices/krogerCart.ts';
import { shareTokenFromHash } from './restock.ts';

/** Where confirmation emails should land when the app is not running on an allowed origin. */
export const DEPLOYED_AUTH_REDIRECT = `https://${PRODUCTION_APP_HOST}/`;

const AUTH_QUERY_KEYS = [
  'access_token',
  'refresh_token',
  'expires_in',
  'expires_at',
  'token_type',
  'type',
  'code',
  'error',
  'error_code',
  'error_description',
];

export const EXPIRED_LINK_MESSAGE =
  'This email link has expired or was already used. Sign in if you already confirmed it, or create your account again to get a new link.';

export const INVALID_LINK_MESSAGE =
  'This email link could not be confirmed. Sign in if you already confirmed it, or create your account again to get a new link.';

export const CODE_LINK_MESSAGE =
  'This email link could not be confirmed in this browser. Open it in the browser where you created the account, or create the account again to get a new link.';

export type AuthNotice = { text: string; ok: boolean } | null;

export type AuthCallback =
  | { kind: 'none' }
  | { kind: 'session'; accessToken: string; refreshToken: string; type: string | null }
  | { kind: 'code'; code: string; type: string | null }
  | { kind: 'error'; message: string };

/**
 * Address Supabase should put in a confirmation email.
 * The current origin is used for this app's deployed site, its Cloudflare preview hosts,
 * and local web dev. Every other origin, including a native build, uses the deployed site.
 */
export function authEmailRedirectTo(pageUrl?: string | null): string {
  if (pageUrl === null) return DEPLOYED_AUTH_REDIRECT;
  const href = pageUrl ?? currentPageHref();
  if (!href) return DEPLOYED_AUTH_REDIRECT;
  try {
    const origin = new URL(href).origin;
    return acceptedRedirectUri(`${origin}/`) ?? DEPLOYED_AUTH_REDIRECT;
  } catch {
    return DEPLOYED_AUTH_REDIRECT;
  }
}

export function confirmedSessionMessage(type: string | null): { text: string; ok: true } {
  if (type === 'signup' || type === 'email' || type === 'email_change') {
    return { text: 'Your email is confirmed. You are signed in.', ok: true };
  }
  return { text: 'You are signed in.', ok: true };
}

export function confirmedWithoutSessionMessage(): { text: string; ok: true } {
  return { text: 'Your email is confirmed. Sign in to continue.', ok: true };
}

/**
 * Email-confirmation params in the current URL.
 * Shared restock hashes and Kroger returns (a ?code= or ?error= with the long state) are left alone.
 */
export function readAuthCallback(href: string): AuthCallback {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return { kind: 'none' };
  }

  const hashParams = shareTokenFromHash(url.hash) ? null : hashQuery(url.hash);
  const fromHash = hashParams ? callbackFromParams(hashParams) : null;
  if (fromHash) return fromHash;
  if (queryHasState(url.searchParams)) return { kind: 'none' };
  return callbackFromParams(url.searchParams) ?? { kind: 'none' };
}

/** Same URL with the email-confirmation hash or query removed. Share hashes and Kroger queries stay. */
export function urlWithoutAuthCallback(href: string): string {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return href;
  }
  if (readAuthCallback(href).kind === 'none') return relativeUrl(url);

  if (!shareTokenFromHash(url.hash)) {
    const hashParams = hashQuery(url.hash);
    if (hashParams && hasAuthMarker(hashParams)) url.hash = '';
  }
  if (!queryHasState(url.searchParams)) {
    for (const key of AUTH_QUERY_KEYS) url.searchParams.delete(key);
  }
  return relativeUrl(url);
}

function currentPageHref(): string {
  if (typeof window === 'undefined' || !window.location) return '';
  return window.location.href;
}

function relativeUrl(url: URL): string {
  return `${url.pathname}${url.search}${url.hash}`;
}

function hashQuery(hash: string): URLSearchParams | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw.includes('=')) return null;
  return new URLSearchParams(raw);
}

function queryHasState(params: URLSearchParams): boolean {
  // Kroger returns always include state. Supabase email codes do not.
  return (params.get('state') ?? '').length > 0;
}

function hasAuthMarker(params: URLSearchParams): boolean {
  return AUTH_QUERY_KEYS.some((key) => params.has(key));
}

function callbackFromParams(params: URLSearchParams): AuthCallback | null {
  const message = humanAuthError(params);
  if (message) return { kind: 'error', message };

  const accessToken = params.get('access_token') ?? '';
  const refreshToken = params.get('refresh_token') ?? '';
  if (accessToken && refreshToken) {
    return { kind: 'session', accessToken, refreshToken, type: params.get('type') };
  }

  const code = params.get('code') ?? '';
  if (code) return { kind: 'code', code, type: params.get('type') };
  return null;
}

function humanAuthError(params: URLSearchParams): string | null {
  const code = (params.get('error_code') ?? '').trim();
  const description = cleanDescription(params.get('error_description'));
  const error = (params.get('error') ?? '').trim();
  if (!code && !description && !error) return null;
  if (code === 'otp_expired' || /expired|invalid|already/i.test(`${description} ${error}`)) {
    return EXPIRED_LINK_MESSAGE;
  }
  if (description) {
    const sentence = description.length > 180 ? `${description.slice(0, 177)}…` : description;
    return `${sentence} Sign in if you already confirmed it, or create your account again to get a new link.`;
  }
  return INVALID_LINK_MESSAGE;
}

function cleanDescription(value: string | null): string {
  if (!value) return '';
  return value.replace(/\s+/g, ' ').trim();
}
