import {
  KROGER_CART_URL,
  KROGER_CERTIFICATION_MESSAGE,
  KROGER_SETUP_MESSAGE,
  KROGER_STATE_MESSAGE,
  acceptedRedirectUri,
  addedLine,
  authorizeUrl,
  certificationBase,
  groupForKroger,
  krogerApiBase,
  krogerFailureReason,
  oauthErrorMessage,
  safeKrogerText,
  type AddedLine,
  type CartInputLine,
  type SkippedLine,
} from './krogerCart.ts';

export type KrogerTokenRow = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string | null;
};

export type OAuthStateRow = {
  userId: string;
  redirectUri: string;
  expiresAt: number;
};

export type KrogerAccountStore = {
  getAccount(userId: string): Promise<KrogerTokenRow | null>;
  saveAccount(userId: string, row: KrogerTokenRow): Promise<void>;
  deleteAccount(userId: string): Promise<void>;
  saveState(stateHash: string, row: OAuthStateRow): Promise<void>;
  takeState(stateHash: string): Promise<OAuthStateRow | null>;
};

export type KrogerConnectDeps = {
  fetch?: typeof fetch;
  now?: () => number;
  store: KrogerAccountStore;
  /** Supabase user id. Required for every POST. */
  userId?: string | null;
  randomState?: () => string;
};

const STATE_TTL_MS = 10 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;
const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

type ReadyCreds = { clientId: string; clientSecret: string; apiBase: string };

export function memoryKrogerStore(): KrogerAccountStore {
  const accounts = new Map<string, KrogerTokenRow>();
  const states = new Map<string, OAuthStateRow>();
  return {
    async getAccount(userId) {
      return accounts.get(userId) ?? null;
    },
    async saveAccount(userId, row) {
      accounts.set(userId, row);
    },
    async deleteAccount(userId) {
      accounts.delete(userId);
    },
    async saveState(stateHash, row) {
      states.set(stateHash, row);
    },
    async takeState(stateHash) {
      const row = states.get(stateHash) ?? null;
      if (row) states.delete(stateHash);
      return row;
    },
  };
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function randomUrlState(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export async function handleKrogerConnectRequest(
  request: Request,
  source: Record<string, string | undefined>,
  deps: KrogerConnectDeps,
): Promise<Response> {
  try {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
    if (request.method !== 'POST') return json(405, { error: 'Use POST.' });
    const userId = deps.userId ?? null;
    if (!userId) return json(401, { error: 'Sign in to Smart Pantry before connecting Kroger.' });

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json(400, { error: 'Send a JSON body.' });
    }
    const action = body && typeof body === 'object' && 'action' in body ? String((body as { action?: unknown }).action ?? '') : '';
    const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
    const now = deps.now ?? Date.now;
    const fetchImpl = deps.fetch ?? fetch;
    const creds = cartCreds(source);

    if (action === 'status') return status(creds, deps.store, userId);
    if (!creds.ok) return json(503, { error: creds.message });
    if (action === 'start') return start(record, creds, deps, userId, now());
    if (action === 'finish') return finish(record, creds, deps, userId, now(), fetchImpl);
    if (action === 'disconnect') return disconnect(deps.store, userId);
    if (action === 'add') return addToCart(record, creds, deps, userId, now(), fetchImpl);
    return json(400, { error: 'Unknown Kroger action.' });
  } catch {
    return json(500, { error: 'Kroger sign-in failed.' });
  }
}

function cartCreds(source: Record<string, string | undefined>): { ok: true } & ReadyCreds | { ok: false; message: string } {
  const apiBase = krogerApiBase(source.KROGER_API_BASE);
  if (certificationBase(apiBase)) return { ok: false, message: KROGER_CERTIFICATION_MESSAGE };
  const clientId = clean(source.KROGER_CLIENT_ID);
  const clientSecret = clean(source.KROGER_CLIENT_SECRET);
  if (!clientId || !clientSecret) return { ok: false, message: KROGER_SETUP_MESSAGE };
  return { ok: true, clientId, clientSecret, apiBase };
}

async function status(
  creds: { ok: true } & ReadyCreds | { ok: false; message: string },
  store: KrogerAccountStore,
  userId: string,
): Promise<Response> {
  if (!creds.ok) return json(200, { connected: false, configured: false, message: creds.message });
  const account = await store.getAccount(userId);
  return json(200, { connected: Boolean(account), configured: true, message: null });
}

async function start(
  record: Record<string, unknown>,
  creds: ReadyCreds,
  deps: KrogerConnectDeps,
  userId: string,
  now: number,
): Promise<Response> {
  const redirectUri = acceptedRedirectUri(typeof record.redirectUri === 'string' ? record.redirectUri : '');
  if (!redirectUri) {
    return json(400, { error: 'This site address cannot be used for Kroger sign-in.' });
  }
  const state = (deps.randomState ?? randomUrlState)();
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(state)) return json(500, { error: 'Kroger sign-in failed.' });
  await deps.store.saveState(await sha256Hex(state), { userId, redirectUri, expiresAt: now + STATE_TTL_MS });
  const url = authorizeUrl({ apiBase: creds.apiBase, clientId: creds.clientId, redirectUri, state });
  return json(200, { authorizeUrl: url });
}

async function finish(
  record: Record<string, unknown>,
  creds: ReadyCreds,
  deps: KrogerConnectDeps,
  userId: string,
  now: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const state = typeof record.state === 'string' ? record.state : '';
  const redirectUri = acceptedRedirectUri(typeof record.redirectUri === 'string' ? record.redirectUri : '');
  const owned = await takeOwnedState(deps.store, state, userId, redirectUri, now);
  if (!owned) return json(400, { error: KROGER_STATE_MESSAGE });

  const errorCode = typeof record.error === 'string' ? record.error : '';
  if (errorCode) {
    const description = safeKrogerText(record.errorDescription);
    return json(400, { error: oauthErrorMessage(errorCode, description) });
  }

  const code = acceptableCode(record.code);
  if (!code) return json(400, { error: 'Kroger did not return a sign-in code. Start again from the cart.' });

  const token = await requestToken(creds, fetchImpl, now, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: owned.redirectUri,
  }, null);
  if (!token.ok) return json(400, { error: token.message });
  await deps.store.saveAccount(userId, token.row);
  return json(200, { connected: true });
}

async function disconnect(store: KrogerAccountStore, userId: string): Promise<Response> {
  await store.deleteAccount(userId);
  return json(200, { connected: false });
}

async function addToCart(
  record: Record<string, unknown>,
  creds: ReadyCreds,
  deps: KrogerConnectDeps,
  userId: string,
  now: number,
  fetchImpl: typeof fetch,
): Promise<Response> {
  const items = parseItems(record.items);
  if (!items) return json(400, { error: 'Send the cart items as a list of 80 or fewer.' });
  const prepared = groupForKroger(items);
  let account = await deps.store.getAccount(userId);
  if (!account) return json(409, { error: 'Sign in to Kroger before sending this cart.' });

  const skipped: SkippedLine[] = [...prepared.skipped];
  const added: AddedLine[] = [];
  let warning: string | null = null;
  let refreshed = false;

  const current = async (force: boolean): Promise<KrogerTokenRow | null> => {
    if (!account) return null;
    if (!force && account.expiresAt > now + 60_000) return account;
    const next = await requestToken(creds, fetchImpl, now, {
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
    }, account.refreshToken);
    if (!next.ok) {
      await deps.store.deleteAccount(userId);
      account = null;
      return null;
    }
    account = next.row;
    await deps.store.saveAccount(userId, next.row);
    refreshed = true;
    return account;
  };

  let token = await current(false);
  if (!token) {
    return json(401, { error: 'The Kroger sign-in expired. Sign in to Kroger again, then send the cart.' });
  }

  for (let index = 0; index < prepared.groups.length; index += 1) {
    const group = prepared.groups[index];
    if (!group) continue;
    if (group.quantity > 99) {
      pushGroup(group, skipped, 'Enter a quantity of 99 or less.');
      continue;
    }
    const attempts = [group.upc, ...group.alternates];
    let result = await putCart(creds.apiBase, token.accessToken, { upc: attempts[0] ?? group.upc, quantity: group.quantity }, fetchImpl);
    let usedUpc = attempts[0] ?? group.upc;
    for (let attempt = 0; attempt < attempts.length; attempt += 1) {
      usedUpc = attempts[attempt] ?? group.upc;
      if (attempt > 0) {
        result = await putCart(creds.apiBase, token.accessToken, { upc: usedUpc, quantity: group.quantity }, fetchImpl);
      }
      if (result.status === 401 && !refreshed) {
        token = await current(true);
        if (!token) {
          warning = 'The Kroger sign-in expired. Items already listed as added are in the Kroger cart. Sign in again before sending the rest.';
          pushRemaining(prepared.groups, index, skipped, 'Not sent because the Kroger sign-in expired.');
          result = { status: 401, body: null, unconfirmed: false };
          break;
        }
        result = await putCart(creds.apiBase, token.accessToken, { upc: usedUpc, quantity: group.quantity }, fetchImpl);
      }
      const productMiss = result.status === 400 || result.status === 404;
      if (productMiss && attempt < attempts.length - 1) continue;
      break;
    }
    if (!token) break;
    if (result.unconfirmed || result.status >= 500) {
      pushGroup(group, skipped, 'Kroger did not confirm this item. Check the cart on kroger.com before sending it again, or it may be added twice.');
      continue;
    }
    if (result.status >= 200 && result.status < 300) {
      group.upc = usedUpc;
      for (const line of group.lines) added.push(addedLine(group, line));
      continue;
    }
    if (result.status === 401 || result.status === 403) {
      const reason = krogerFailureReason(result.body, result.status);
      warning = reason;
      pushGroup(group, skipped, reason);
      pushRemaining(prepared.groups, index + 1, skipped, 'Not sent because Kroger rejected cart access.');
      if (result.status === 401) await deps.store.deleteAccount(userId);
      break;
    }
    pushGroup(group, skipped, krogerFailureReason(result.body, result.status));
  }

  return json(200, { cartUrl: KROGER_CART_URL, added, skipped, warning });
}

function pushGroup(group: { lines: { name: string }[] }, skipped: SkippedLine[], reason: string): void {
  for (const line of group.lines) skipped.push({ name: line.name, reason });
}

function pushRemaining(
  groups: { lines: { name: string }[] }[],
  from: number,
  skipped: SkippedLine[],
  reason: string,
): void {
  for (const group of groups.slice(from)) pushGroup(group, skipped, reason);
}

async function takeOwnedState(
  store: KrogerAccountStore,
  state: string,
  userId: string,
  redirectUri: string | null,
  now: number,
): Promise<OAuthStateRow | null> {
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(state) || !redirectUri) return null;
  const row = await store.takeState(await sha256Hex(state));
  if (!row || row.userId !== userId || row.redirectUri !== redirectUri || row.expiresAt <= now) return null;
  return row;
}

function acceptableCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim();
  if (code.length < 1 || code.length > 2048) return null;
  if (/[\s\u0000-\u001f]/.test(code)) return null;
  return code;
}

function parseItems(value: unknown): CartInputLine[] | null {
  if (!Array.isArray(value) || value.length > 80) return null;
  return value.map((item) => {
    if (!item || typeof item !== 'object') return { name: 'Untitled item', barcode: null, quantity: Number.NaN };
    const record = item as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : 'Untitled item';
    const barcode = typeof record.barcode === 'string' ? record.barcode : null;
    const quantity = typeof record.quantity === 'number'
      ? record.quantity
      : typeof record.quantity === 'string'
        ? Number(record.quantity)
        : Number.NaN;
    return { name, barcode, quantity };
  });
}

type TokenOk = { ok: true; row: KrogerTokenRow };
type TokenFail = { ok: false; message: string };

async function requestToken(
  creds: ReadyCreds,
  fetchImpl: typeof fetch,
  now: number,
  fields: Record<string, string>,
  previousRefresh: string | null,
): Promise<TokenOk | TokenFail> {
  // Customer cart calls use authorization_code or refresh_token. Never client_credentials.
  if (fields.grant_type === 'client_credentials') {
    return { ok: false, message: 'The price key cannot create a Kroger cart.' };
  }
  let response: Response;
  try {
    response = await krogerFetch(`${creds.apiBase}/connect/oauth2/token`, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        authorization: basicAuth(creds.clientId, creds.clientSecret),
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(fields).toString(),
    }, fetchImpl);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'AbortError';
    return { ok: false, message: timedOut ? 'Kroger took too long to answer.' : 'Kroger could not be reached.' };
  }
  const body = await readJson(response);
  if (!response.ok) {
    const description = safeKrogerText(extractErrorDescription(body));
    return { ok: false, message: oauthErrorMessage(errorCode(body), description) };
  }
  const row = tokenRow(body, now, previousRefresh);
  if (!row) return { ok: false, message: 'Kroger did not return a usable sign-in. Try again.' };
  return { ok: true, row };
}

function tokenRow(body: unknown, now: number, previousRefresh: string | null): KrogerTokenRow | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const accessToken = typeof record.access_token === 'string' ? record.access_token : '';
  const refreshToken = typeof record.refresh_token === 'string' && record.refresh_token
    ? record.refresh_token
    : previousRefresh ?? '';
  if (!accessToken || !refreshToken) return null;
  const expiresIn = Number(record.expires_in);
  const lifetime = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 1800;
  const scope = typeof record.scope === 'string' ? record.scope : null;
  return { accessToken, refreshToken, expiresAt: now + lifetime * 1000, scope };
}

async function putCart(
  apiBase: string,
  accessToken: string,
  group: { upc: string; quantity: number },
  fetchImpl: typeof fetch,
): Promise<{ status: number; body: unknown; unconfirmed: boolean }> {
  try {
    const response = await krogerFetch(`${apiBase}/cart/add`, {
      method: 'PUT',
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        items: [{ upc: group.upc, quantity: group.quantity, modality: 'PICKUP' }],
      }),
    }, fetchImpl);
    const body = response.status === 204 ? null : await readJson(response);
    return { status: response.status, body, unconfirmed: false };
  } catch {
    // A timeout can mean Kroger stored the add. Do not send that UPC again here.
    return { status: 0, body: null, unconfirmed: true };
  }
}

function errorCode(body: unknown): string | null {
  if (!body || typeof body !== 'object' || !('error' in body)) return null;
  const value = (body as { error?: unknown }).error;
  return typeof value === 'string' ? value : null;
}

function extractErrorDescription(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (typeof record.error_description === 'string') return record.error_description;
  return null;
}

async function krogerFetch(url: string, init: RequestInit, fetchImpl: typeof fetch): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function basicAuth(clientId: string, clientSecret: string): string {
  const bytes = new TextEncoder().encode(`${clientId}:${clientSecret}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
  });
}
