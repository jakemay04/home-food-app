import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import { handleLookupRequest, isLookupResponse, type PriceCache } from '../../../shared/prices/handler.ts';

function readEnv(): Record<string, string | undefined> {
  return {
    KROGER_CLIENT_ID: Deno.env.get('KROGER_CLIENT_ID'),
    KROGER_CLIENT_SECRET: Deno.env.get('KROGER_CLIENT_SECRET'),
    KROGER_API_BASE: Deno.env.get('KROGER_API_BASE'),
    WALMART_CONSUMER_ID: Deno.env.get('WALMART_CONSUMER_ID'),
    WALMART_PRIVATE_KEY: Deno.env.get('WALMART_PRIVATE_KEY'),
    WALMART_KEY_VERSION: Deno.env.get('WALMART_KEY_VERSION'),
    WALMART_PUBLISHER_ID: Deno.env.get('WALMART_PUBLISHER_ID'),
    WALMART_API_BASE: Deno.env.get('WALMART_API_BASE'),
  };
}

function serviceCache(): PriceCache | undefined {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return undefined;

  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  return {
    async get(cacheKey) {
      const { data, error } = await db
        .from('price_cache')
        .select('payload, fetched_at')
        .eq('cache_key', cacheKey)
        .maybeSingle();
      if (error || !data || !isLookupResponse(data.payload)) return null;
      const fetchedAt = Date.parse(String(data.fetched_at));
      if (!Number.isFinite(fetchedAt)) return null;
      return { payload: data.payload, fetchedAt };
    },
    async set(cacheKey, payload, fetchedAt) {
      const { error } = await db.from('price_cache').upsert(
        {
          cache_key: cacheKey,
          payload,
          fetched_at: new Date(fetchedAt).toISOString(),
        },
        { onConflict: 'cache_key' },
      );
      if (error) throw new Error(error.message);
    },
  };
}

async function authorize(request: Request): Promise<boolean> {
  const header = request.headers.get('Authorization') ?? '';
  const jwt = header.replace(/^Bearer\s+/i, '').trim();
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!jwt || !url || !anon) return false;

  const authClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data, error } = await authClient.auth.getUser(jwt);
  return !error && Boolean(data.user);
}

Deno.serve((request) =>
  handleLookupRequest(request, readEnv(), {
    cache: serviceCache(),
    authorize,
  }),
);
