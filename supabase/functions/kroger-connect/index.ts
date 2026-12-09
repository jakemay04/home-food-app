import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.120.0';
import {
  handleKrogerConnectRequest,
  type KrogerAccountStore,
  type KrogerTokenRow,
  type OAuthStateRow,
} from '../../../shared/prices/krogerConnect.ts';

function readEnv(): Record<string, string | undefined> {
  return {
    KROGER_CLIENT_ID: Deno.env.get('KROGER_CLIENT_ID'),
    KROGER_CLIENT_SECRET: Deno.env.get('KROGER_CLIENT_SECRET'),
    KROGER_API_BASE: Deno.env.get('KROGER_API_BASE'),
  };
}

function serviceStore(): KrogerAccountStore | null {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return null;
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });

  return {
    async getAccount(userId) {
      const { data, error } = await db
        .from('kroger_accounts')
        .select('access_token, refresh_token, expires_at, scope')
        .eq('user_id', userId)
        .maybeSingle();
      if (error) throw new Error('Could not read the Kroger sign-in.');
      if (!data) return null;
      const expiresAt = Date.parse(String(data.expires_at));
      return {
        accessToken: String(data.access_token),
        refreshToken: String(data.refresh_token),
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
        scope: typeof data.scope === 'string' ? data.scope : null,
      };
    },
    async saveAccount(userId, row: KrogerTokenRow) {
      const { error } = await db.from('kroger_accounts').upsert(
        {
          user_id: userId,
          access_token: row.accessToken,
          refresh_token: row.refreshToken,
          expires_at: new Date(row.expiresAt).toISOString(),
          scope: row.scope,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'user_id' },
      );
      if (error) throw new Error('Could not save the Kroger sign-in.');
    },
    async deleteAccount(userId) {
      const { error } = await db.from('kroger_accounts').delete().eq('user_id', userId);
      if (error) throw new Error('Could not remove the Kroger sign-in.');
    },
    async saveState(stateHash, row: OAuthStateRow) {
      await db.from('kroger_oauth_states').delete().lt('expires_at', new Date().toISOString());
      const { error } = await db.from('kroger_oauth_states').insert({
        state_hash: stateHash,
        user_id: row.userId,
        redirect_uri: row.redirectUri,
        expires_at: new Date(row.expiresAt).toISOString(),
      });
      if (error) throw new Error('Could not start Kroger sign-in.');
    },
    async takeState(stateHash) {
      const { data, error } = await db
        .from('kroger_oauth_states')
        .delete()
        .eq('state_hash', stateHash)
        .select('user_id, redirect_uri, expires_at')
        .maybeSingle();
      if (error) throw new Error('Could not check Kroger sign-in.');
      if (!data) return null;
      const expiresAt = Date.parse(String(data.expires_at));
      return {
        userId: String(data.user_id),
        redirectUri: String(data.redirect_uri),
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
      };
    },
  };
}

async function userId(request: Request): Promise<string | null> {
  const header = request.headers.get('Authorization') ?? '';
  const jwt = header.replace(/^Bearer\s+/i, '').trim();
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  if (!jwt || !url || !anon) return null;

  const authClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data, error } = await authClient.auth.getUser(jwt);
  if (error || !data.user) return null;
  return data.user.id;
}

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
  'content-type': 'application/json',
};

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  const store = serviceStore();
  if (!store) {
    return new Response(JSON.stringify({ error: 'Kroger sign-in storage is not available.' }), {
      status: 503,
      headers: CORS_HEADERS,
    });
  }
  const id = await userId(request);
  return handleKrogerConnectRequest(request, readEnv(), { store, userId: id });
});
