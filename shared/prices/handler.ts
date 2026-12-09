import { lookupBarcode, LookupError, isLookupResponse } from './lookup.ts';
import type { LookupResponse, PriceCache, RetailerEnv } from './types.ts';

export { isLookupResponse };
export type { PriceCache, LookupResponse };

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};

export type EnvSource = Record<string, string | undefined>;

function clean(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

/** Reads retailer secrets from the function environment. Never log the return value. */
export function retailerEnvFrom(source: EnvSource): RetailerEnv {
  const privateKey = source.WALMART_PRIVATE_KEY?.includes('-----')
    ? source.WALMART_PRIVATE_KEY.replace(/\\n/g, '\n')
    : source.WALMART_PRIVATE_KEY;
  return {
    krogerClientId: clean(source.KROGER_CLIENT_ID),
    krogerClientSecret: clean(source.KROGER_CLIENT_SECRET),
    krogerApiBase: clean(source.KROGER_API_BASE),
    walmartConsumerId: clean(source.WALMART_CONSUMER_ID),
    walmartPrivateKey: clean(privateKey),
    walmartKeyVersion: clean(source.WALMART_KEY_VERSION),
    walmartPublisherId: clean(source.WALMART_PUBLISHER_ID),
    walmartApiBase: clean(source.WALMART_API_BASE),
  };
}

export type LookupHandlerDeps = {
  fetch?: typeof fetch;
  cache?: PriceCache;
  now?: () => Date;
  /** Required. The edge function checks the shopper's Supabase JWT. */
  authorize?: (request: Request) => Promise<boolean>;
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'content-type': 'application/json' },
  });
}

export async function handleLookupRequest(
  request: Request,
  source: EnvSource,
  deps: LookupHandlerDeps = {},
): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (request.method !== 'POST') return json(405, { error: 'Use POST.' });

  let allowed = false;
  try {
    allowed = deps.authorize ? await deps.authorize(request) : false;
  } catch {
    allowed = false;
  }
  if (!allowed) return json(401, { error: 'Sign in to look up prices.' });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'Send a JSON body with a barcode.' });
  }

  const record = body && typeof body === 'object' ? (body as { barcode?: unknown; zipCode?: unknown }) : {};
  const barcode = typeof record.barcode === 'string' ? record.barcode : '';
  const zipCode = typeof record.zipCode === 'string' ? record.zipCode : null;

  try {
    const result = await lookupBarcode(
      { barcode, zipCode },
      { env: retailerEnvFrom(source), fetch: deps.fetch, now: deps.now, cache: deps.cache },
    );
    return json(200, result);
  } catch (error) {
    if (error instanceof LookupError) return json(400, { error: error.message });
    return json(500, { error: 'The price lookup failed.' });
  }
}
