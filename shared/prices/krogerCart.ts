import { krogerProductIds, normalizeBarcode } from './barcode.ts';

/**
 * Kroger's public Cart API adds UPCs to the signed-in shopper's cart.
 * It requires the authorization-code grant and the cart.basic:write scope.
 * client_credentials cannot request that scope, so the product.compact price
 * key cannot create a customer cart.
 * https://developer.kroger.com/support/faq
 * PUT {api}/cart/add  →  204 No Content
 */

export const KROGER_CART_SCOPE = 'cart.basic:write';
export const KROGER_CART_URL = 'https://www.kroger.com/cart';
export const DEFAULT_KROGER_API = 'https://api.kroger.com/v1';
export const PRODUCTION_APP_HOST = 'home-food-app.pmjdmay.workers.dev';

export const KROGER_SETUP_MESSAGE =
  'Kroger sign-in is not set up yet. Set the KROGER_CLIENT_ID and KROGER_CLIENT_SECRET secrets, add the cart.basic:write scope on the Kroger app, and register this site as a redirect URL.';

export const KROGER_CERTIFICATION_MESSAGE =
  'Kroger cart sign-in only works on the production API. The certification environment has no shopper accounts. Unset KROGER_API_BASE so sign-in uses https://api.kroger.com/v1.';

export const KROGER_STATE_MESSAGE =
  'This Kroger sign-in did not match the one that was started. Use Sign in to Kroger again from the cart.';

export type CartInputLine = {
  name: string;
  barcode: string | null;
  quantity: number;
};

export type SkippedLine = {
  name: string;
  reason: string;
};

export type SendGroup = {
  upc: string;
  /** Tried only after Kroger says the first id is not a product. */
  alternates: string[];
  quantity: number;
  lines: { name: string; quantity: number; entered: number }[];
};

export type AddedLine = {
  name: string;
  upc: string;
  quantity: number;
  note: string | null;
};

export function krogerApiBase(value: string | undefined): string {
  const trimmed = value?.trim();
  return (trimmed || DEFAULT_KROGER_API).replace(/\/$/, '');
}

export function certificationBase(apiBase: string): boolean {
  try {
    return new URL(apiBase).hostname.toLowerCase() === 'api-ce.kroger.com';
  } catch {
    return false;
  }
}

/** Whole packages. 1.5 becomes 2. Any positive amount under 1 becomes 1. */
export function krogerPackageQuantity(quantity: number): number | null {
  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity <= 0 || quantity > 99) return null;
  return Math.max(1, Math.round(quantity));
}

/**
 * 13-digit id the Cart API accepts. A scanned UPC loses its check digit.
 * A saved Kroger product id is padded and sent as-is.
 */
export function krogerUpc(barcode: string | null | undefined): string | null {
  if (!barcode) return null;
  const normalized = normalizeBarcode(barcode);
  if (!normalized) return null;
  return krogerProductIds(normalized)[0] ?? null;
}

export function clipItemName(value: string): string {
  const trimmed = value.trim().replace(/\s+/g, ' ');
  if (!trimmed) return 'Untitled item';
  return trimmed.length > 80 ? `${trimmed.slice(0, 77)}...` : trimmed;
}

export function groupForKroger(lines: readonly CartInputLine[]): { groups: SendGroup[]; skipped: SkippedLine[] } {
  const skipped: SkippedLine[] = [];
  const groups: SendGroup[] = [];

  for (const raw of lines) {
    const name = clipItemName(typeof raw.name === 'string' ? raw.name : '');
    const entered = typeof raw.quantity === 'number' ? raw.quantity : Number.NaN;
    if (typeof raw.quantity === 'number' && raw.quantity > 99) {
      skipped.push({ name, reason: 'Enter a quantity of 99 or less.' });
      continue;
    }
    const packages = krogerPackageQuantity(entered);
    if (packages == null) {
      skipped.push({ name, reason: 'Enter a quantity greater than zero.' });
      continue;
    }
    const barcode = typeof raw.barcode === 'string' ? raw.barcode : null;
    if (!barcode || !barcode.trim()) {
      skipped.push({ name, reason: 'No barcode, so Kroger cannot match it.' });
      continue;
    }
    const ids = krogerProductIds(typeof barcode === 'string' ? barcode : '');
    const upc = ids[0] ?? null;
    if (!upc) {
      skipped.push({ name, reason: 'This barcode is not a UPC Kroger can take, so it was not sent.' });
      continue;
    }
    const line = { name, quantity: packages, entered };
    const existing = groups.findIndex((group) => [group.upc, ...group.alternates].some((id) => ids.includes(id)));
    if (existing < 0) {
      groups.push({ upc, alternates: ids.slice(1), quantity: packages, lines: [line] });
    } else {
      const group = groups[existing];
      if (!group) continue;
      const current = [group.upc, ...group.alternates];
      const agreed = current.filter((id) => ids.includes(id));
      const merged = [...new Set([...agreed, ...current, ...ids])];
      group.upc = merged[0] ?? upc;
      group.alternates = merged.slice(1);
      group.quantity += packages;
      group.lines.push(line);
    }
  }

  return { groups, skipped };
}

export function addedLine(group: SendGroup, line: SendGroup['lines'][number]): AddedLine {
  const notes: string[] = [];
  if (line.entered !== line.quantity) {
    const packages = line.quantity === 1 ? '1 package' : `${line.quantity} packages`;
    notes.push(`Entered ${trimNumber(line.entered)} and sent as ${packages}.`);
  }
  if (group.lines.length > 1) notes.push('Combined with another row that uses this barcode.');
  return { name: line.name, upc: group.upc, quantity: line.quantity, note: notes.length > 0 ? notes.join(' ') : null };
}

function trimNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}

/**
 * Redirect URI Kroger will call back. Exact match, including the trailing slash.
 * Production, this app's Cloudflare preview hosts, and local web dev only.
 */
export function acceptedRedirectUri(value: string): string | null {
  if (typeof value !== 'string' || value.length > 300) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.pathname !== '/' && url.pathname !== '') return null;
  const host = url.hostname.toLowerCase();
  const local = host === 'localhost' || host === '127.0.0.1';
  if (local) {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  } else if (url.protocol !== 'https:' || !allowedAppHost(host)) {
    return null;
  }
  return `${url.origin}/`;
}

function allowedAppHost(host: string): boolean {
  return (
    host === PRODUCTION_APP_HOST ||
    host.endsWith(`-${PRODUCTION_APP_HOST}`) ||
    host.endsWith(`.${PRODUCTION_APP_HOST}`)
  );
}

export function authorizeUrl(input: {
  apiBase: string;
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const params = new URLSearchParams({
    scope: KROGER_CART_SCOPE,
    response_type: 'code',
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    state: input.state,
  });
  return `${input.apiBase.replace(/\/$/, '')}/connect/oauth2/authorize?${params.toString()}`;
}

export function isKrogerAuthorizeUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (!url.pathname.endsWith('/connect/oauth2/authorize')) return false;
  if (url.searchParams.has('client_secret')) return false;
  if (url.searchParams.get('response_type') !== 'code') return false;
  if (url.searchParams.get('scope') !== KROGER_CART_SCOPE) return false;
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(url.searchParams.get('state') ?? '')) return false;
  if (!url.searchParams.get('client_id')) return false;
  const host = url.hostname.toLowerCase();
  if (host === 'api.kroger.com' || host === 'api-ce.kroger.com') return url.protocol === 'https:';
  if (host === 'localhost' || host === '127.0.0.1') return url.protocol === 'http:' || url.protocol === 'https:';
  return false;
}

export function isKrogerCartUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === 'www.kroger.com' && url.pathname === '/cart';
  } catch {
    return false;
  }
}

export function safeKrogerText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (/eyJ|client_secret|refresh_token|access_token|bearer\s/i.test(trimmed)) return null;
  return trimmed;
}

export function krogerFailureReason(body: unknown, status: number): string {
  const safe = safeKrogerText(extractReason(body));
  if (safe && /missing required scopes/i.test(safe)) {
    return 'Kroger refused this cart because the sign-in is missing cart.basic:write.';
  }
  if (safe && /client_credentials/i.test(safe)) {
    return 'Kroger will not take cart.basic:write with the client-credentials price key. Sign in with a Kroger account instead.';
  }
  if (status === 400 || status === 404) {
    return safe ? `Kroger could not match this barcode (${safe}).` : 'Kroger could not match this barcode.';
  }
  if (status === 401 || status === 403) return safe ?? 'Kroger rejected the cart sign-in.';
  return safe ?? `Kroger returned status ${status}.`;
}

function extractReason(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  if (typeof record.error_description === 'string') return record.error_description;
  if (typeof record.reason === 'string') return record.reason;
  const errors = record.errors;
  if (errors && typeof errors === 'object' && !Array.isArray(errors)) {
    const reason = (errors as { reason?: unknown }).reason;
    if (typeof reason === 'string') return reason;
  }
  if (Array.isArray(errors)) {
    const first = errors.find((entry) => entry && typeof entry === 'object');
    if (first && typeof (first as { reason?: unknown }).reason === 'string') {
      return (first as { reason: string }).reason;
    }
  }
  if (typeof record.error === 'string') return record.error;
  return null;
}

export function oauthErrorMessage(code: string | null, description: string | null): string {
  const key = (code ?? '').toLowerCase();
  if (key === 'access_denied') return 'Kroger sign-in was canceled before cart access was allowed.';
  if (key === 'invalid_scope') {
    return 'Kroger refused cart access. Add the cart.basic:write scope to this app in the Kroger developer portal. The product.compact key cannot create a cart.';
  }
  if (key === 'invalid_request' && /redirect_uri/i.test(description ?? '')) {
    return 'This site address is not registered as a Kroger redirect URL. Register the exact address, including https and the trailing slash.';
  }
  if (key === 'invalid_grant') return 'Kroger did not accept that sign-in. Start it again from the cart.';
  return 'Kroger did not finish signing you in. Try again.';
}
