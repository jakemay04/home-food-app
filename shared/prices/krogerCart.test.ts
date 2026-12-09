import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  KROGER_CERTIFICATION_MESSAGE,
  KROGER_SETUP_MESSAGE,
  acceptedRedirectUri,
  groupForKroger,
  isKrogerAuthorizeUrl,
  krogerPackageQuantity,
  krogerUpc,
} from './krogerCart.ts';
import { normalizeScannedBarcode } from './barcode.ts';
import { handleKrogerConnectRequest, memoryKrogerStore, type KrogerAccountStore } from './krogerConnect.ts';

const SECRET = 'client-secret-example';
const CLIENT = 'client-id-example';
const REDIRECT = 'https://home-food-app.pmjdmay.workers.dev/';
const ENV = {
  KROGER_CLIENT_ID: CLIENT,
  KROGER_CLIENT_SECRET: SECRET,
  KROGER_API_BASE: 'https://api.kroger.com/v1',
};

type Call = { url: string; method: string; authorization: string; body: string };

function jsonResponse(status: number, body: unknown): Response {
  if (status === 204) return new Response(null, { status: 204 });
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function mockFetch(handler: (call: Call) => Response): { fetch: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    const call = {
      url: String(input),
      method: init?.method ?? 'GET',
      authorization: headers.get('authorization') ?? '',
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return handler(call);
  };
  return { fetch: fetchImpl, calls };
}

async function post(
  body: unknown,
  extra: {
    userId?: string | null;
    store?: KrogerAccountStore;
    fetch?: typeof fetch;
    now?: () => number;
    source?: Record<string, string | undefined>;
  } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  const response = await handleKrogerConnectRequest(
    new Request('https://example.test/kroger-connect', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    extra.source ?? ENV,
    {
      store: extra.store ?? memoryKrogerStore(),
      userId: extra.userId === undefined ? 'user-1' : extra.userId,
      fetch: extra.fetch,
      now: extra.now,
    },
  );
  const text = await response.text();
  assert.equal(text.includes(SECRET), false, text);
  return { status: response.status, json: text ? JSON.parse(text) as Record<string, unknown> : {} };
}

function tokenFetch(options?: { cartStatus?: (upc: string) => number; refresh?: 'ok' | 'fail' }): { fetch: typeof fetch; calls: Call[] } {
  return mockFetch((call) => {
    assert.equal(call.body.includes('client_credentials'), false);
    assert.equal(call.url.includes(SECRET), false);
    assert.equal(call.body.includes(SECRET), false);
    if (call.url.endsWith('/connect/oauth2/token')) {
      const params = new URLSearchParams(call.body);
      const decoded = atob(call.authorization.replace(/^Basic\s+/i, ''));
      assert.equal(decoded, `${CLIENT}:${SECRET}`);
      if (params.get('grant_type') === 'refresh_token') {
        if (options?.refresh === 'fail') {
          return jsonResponse(400, { error: 'invalid_grant', error_description: 'refresh rejected' });
        }
        return jsonResponse(200, {
          access_token: 'access-2',
          refresh_token: 'refresh-2',
          expires_in: 1800,
          token_type: 'bearer',
        });
      }
      assert.equal(params.get('grant_type'), 'authorization_code');
      assert.equal(params.get('redirect_uri'), REDIRECT);
      return jsonResponse(200, {
        access_token: 'access-1',
        refresh_token: 'refresh-1',
        expires_in: 1800,
        token_type: 'bearer',
        scope: 'cart.basic:write',
      });
    }
    if (call.url.endsWith('/cart/add')) {
      assert.match(call.authorization, /^Bearer\s+\S+/);
      assert.equal(call.method, 'PUT');
      const payload = JSON.parse(call.body) as { items: { upc: string; quantity: number; modality: string }[] };
      assert.equal(payload.items.length, 1);
      assert.equal(payload.items[0]?.modality, 'PICKUP');
      assert.match(payload.items[0]?.upc ?? '', /^\d{13}$/);
      const status = options?.cartStatus?.(payload.items[0]?.upc ?? '') ?? 204;
      if (status === 204) return jsonResponse(204, null);
      if (status === 400) return jsonResponse(400, { errors: { reason: 'Product not found' } });
      if (status === 403) return jsonResponse(403, { errors: { reason: 'missing required scopes' } });
      if (status === 401) return jsonResponse(401, { error: 'invalid_token' });
      if (status === 500) return jsonResponse(500, { errors: { reason: 'unavailable' } });
      return jsonResponse(status, {});
    }
    throw new Error(`Unexpected Kroger call ${call.method} ${call.url}`);
  });
}

async function connect(store: KrogerAccountStore, fetchImpl: typeof fetch, now = () => 1_700_000_000_000): Promise<void> {
  const started = await post({ action: 'start', redirectUri: REDIRECT }, { store, fetch: fetchImpl, now });
  assert.equal(started.status, 200);
  const authorize = String(started.json.authorizeUrl);
  assert.equal(authorize.includes(SECRET), false);
  assert.equal(authorize.includes('client_secret'), false);
  assert.equal(isKrogerAuthorizeUrl(authorize), true);
  const state = new URL(authorize).searchParams.get('state');
  const finished = await post(
    { action: 'finish', code: 'auth-code-1', state, redirectUri: REDIRECT },
    { store, fetch: fetchImpl, now },
  );
  assert.equal(finished.status, 200);
  assert.equal(finished.json.connected, true);
  assert.equal(JSON.stringify(finished.json).includes('refresh-1'), false);
  assert.equal(JSON.stringify(finished.json).includes('access-1'), false);
}

describe('Kroger cart quantities and redirects', () => {
  it('maps package counts and skips items Kroger cannot match', () => {
    assert.equal(krogerPackageQuantity(1.5), 2);
    assert.equal(krogerPackageQuantity(0.4), 1);
    assert.equal(krogerPackageQuantity(2), 2);
    assert.equal(krogerPackageQuantity(0), null);
    assert.equal(krogerPackageQuantity(100), null);
    assert.equal(krogerUpc('1111041700'), '0001111041700');
    assert.equal(krogerUpc('011110417008'), '0001111041700');
    assert.equal(krogerUpc('0001111041700'), '0001111041700');
    assert.equal(krogerUpc(normalizeScannedBarcode('0011110417008', 'ean_13')), '0001111041700');
    assert.equal(krogerUpc(normalizeScannedBarcode('3017620422003', 'ean_13')), '3017620422003');
    assert.equal(krogerUpc(normalizeScannedBarcode('0012345000065', 'upc_e')), krogerUpc('01234565'));
    assert.equal(krogerUpc('0001111012883'), '0001111012883');
    assert.equal(krogerUpc(''), null);
    assert.equal(krogerUpc('abc'), null);

    const scanned = groupForKroger([
      { name: 'Milk scan', barcode: '011110417008', quantity: 1 },
      { name: 'Milk id', barcode: '0001111041700', quantity: 1 },
    ]);
    assert.equal(scanned.groups.length, 1);
    assert.equal(scanned.groups[0]?.upc, '0001111041700');
    assert.equal(scanned.groups[0]?.quantity, 2);

    const ean = groupForKroger([{ name: 'Milk', barcode: '0011110417008', quantity: 1 }]);
    assert.equal(ean.groups[0]?.upc, '0011110417008');
    assert.deepEqual(ean.groups[0]?.alternates, ['0001111041700']);

    const prepared = groupForKroger([
      { name: 'Milk', barcode: '1111041700', quantity: 1.5 },
      { name: 'Milk again', barcode: '0001111041700', quantity: 1 },
      { name: 'Cheddar', barcode: null, quantity: 2 },
      { name: 'Mystery', barcode: '12', quantity: 1 },
      { name: 'Empty', barcode: '0001111060903', quantity: 0 },
    ]);
    assert.equal(prepared.groups.length, 1);
    assert.equal(prepared.groups[0]?.upc, '0001111041700');
    assert.equal(prepared.groups[0]?.quantity, 3);
    assert.deepEqual(prepared.skipped.map((line) => line.reason), [
      'No barcode, so Kroger cannot match it.',
      'This barcode is not a UPC Kroger can take, so it was not sent.',
      'Enter a quantity greater than zero.',
    ]);
  });

  it('sends a scanned UPC like the typed digits and keeps a stored product id', () => {
    const scanned = normalizeScannedBarcode('0011110417008', 'ean_13');
    const prepared = groupForKroger([
      { name: 'Milk scanned', barcode: scanned, quantity: 1 },
      { name: 'Milk typed', barcode: '011110417008', quantity: 1 },
      { name: 'Broccoli', barcode: '0001111012883', quantity: 1 },
      { name: 'Nutella', barcode: normalizeScannedBarcode('3017620422003', 'ean_13'), quantity: 1 },
    ]);
    assert.equal(prepared.skipped.length, 0);
    assert.deepEqual(
      prepared.groups.map((group) => [group.upc, group.quantity]),
      [
        ['0001111041700', 2],
        ['0001111012883', 1],
        ['3017620422003', 1],
      ],
    );
  });

  it('accepts the deployed site, local web, and this app’s preview hosts', () => {
    assert.equal(acceptedRedirectUri('https://home-food-app.pmjdmay.workers.dev'), REDIRECT);
    assert.equal(acceptedRedirectUri('https://home-food-app.pmjdmay.workers.dev/'), REDIRECT);
    assert.equal(acceptedRedirectUri('http://localhost:8081/'), 'http://localhost:8081/');
    assert.equal(acceptedRedirectUri('http://127.0.0.1:19006/'), 'http://127.0.0.1:19006/');
    assert.equal(
      acceptedRedirectUri('https://feature-home-food-app.pmjdmay.workers.dev/'),
      'https://feature-home-food-app.pmjdmay.workers.dev/',
    );
    assert.equal(acceptedRedirectUri('https://evil.example/'), null);
    assert.equal(acceptedRedirectUri('http://home-food-app.pmjdmay.workers.dev/'), null);
    assert.equal(acceptedRedirectUri('https://home-food-app.pmjdmay.workers.dev/callback'), null);
    assert.equal(acceptedRedirectUri('https://home-food-app.pmjdmay.workers.dev/?next=1'), null);
    assert.equal(acceptedRedirectUri('https://not-our-app.workers.dev/'), null);
  });
});

describe('Kroger sign-in and cart handler', () => {
  it('requires a Smart Pantry sign-in and reports a missing Kroger setup', async () => {
    const unsigned = await post({ action: 'status' }, { userId: null, source: ENV });
    assert.equal(unsigned.status, 401);

    const setup = await post({ action: 'status' }, { source: { KROGER_CLIENT_ID: '', KROGER_CLIENT_SECRET: '' } });
    assert.equal(setup.status, 200);
    assert.equal(setup.json.configured, false);
    assert.equal(setup.json.connected, false);
    assert.equal(setup.json.message, KROGER_SETUP_MESSAGE);

    const certification = await post({ action: 'start', redirectUri: REDIRECT }, {
      source: { ...ENV, KROGER_API_BASE: 'https://api-ce.kroger.com/v1' },
    });
    assert.equal(certification.status, 503);
    assert.equal(certification.json.error, KROGER_CERTIFICATION_MESSAGE);
  });

  it('exchanges the code once for the shopper who started sign-in', async () => {
    const store = memoryKrogerStore();
    const kroger = tokenFetch();
    const now = 1_700_000_000_000;
    await connect(store, kroger.fetch, () => now);
    const status = await post({ action: 'status' }, { store, now: () => now });
    assert.equal(status.json.connected, true);

    const again = await post(
      { action: 'finish', code: 'auth-code-1', state: 'a'.repeat(43), redirectUri: REDIRECT },
      { store, fetch: kroger.fetch, now: () => now },
    );
    assert.equal(again.status, 400);
    assert.match(String(again.json.error), /did not match/i);

    const started = await post({ action: 'start', redirectUri: REDIRECT }, { store, now: () => now });
    const state = new URL(String(started.json.authorizeUrl)).searchParams.get('state');
    const callsBefore = kroger.calls.length;
    const otherUser = await post(
      { action: 'finish', code: 'stolen-code', state, redirectUri: REDIRECT },
      { store, fetch: kroger.fetch, userId: 'user-2', now: () => now },
    );
    assert.equal(otherUser.status, 400);
    assert.equal(kroger.calls.length, callsBefore);
    const account = await store.getAccount('user-2');
    assert.equal(account, null);
  });

  it('rejects a reused, expired, or mismatched redirect', async () => {
    const store = memoryKrogerStore();
    let clock = 1_700_000_000_000;
    const kroger = tokenFetch();
    const started = await post({ action: 'start', redirectUri: 'http://localhost:8081/' }, { store, now: () => clock });
    const state = new URL(String(started.json.authorizeUrl)).searchParams.get('state');
    clock += 11 * 60 * 1000;
    const expired = await post(
      { action: 'finish', code: 'auth-code-1', state, redirectUri: 'http://localhost:8081/' },
      { store, fetch: kroger.fetch, now: () => clock },
    );
    assert.equal(expired.status, 400);
    assert.equal(kroger.calls.length, 0);

    const restarted = await post({ action: 'start', redirectUri: REDIRECT }, { store, now: () => clock });
    const nextState = new URL(String(restarted.json.authorizeUrl)).searchParams.get('state');
    const mismatched = await post(
      { action: 'finish', code: 'auth-code-1', state: nextState, redirectUri: 'http://localhost:8081/' },
      { store, fetch: kroger.fetch, now: () => clock },
    );
    assert.equal(mismatched.status, 400);
    assert.equal(kroger.calls.some((call) => call.url.endsWith('/token')), false);
  });

  it('turns Kroger’s deny and redirect errors into shopper-facing messages', async () => {
    const store = memoryKrogerStore();
    const now = () => 1_700_000_000_000;
    const started = await post({ action: 'start', redirectUri: REDIRECT }, { store, now });
    const state = new URL(String(started.json.authorizeUrl)).searchParams.get('state');
    const denied = await post(
      { action: 'finish', state, error: 'access_denied', redirectUri: REDIRECT },
      { store, now },
    );
    assert.equal(denied.status, 400);
    assert.match(String(denied.json.error), /canceled/i);

    const restarted = await post({ action: 'start', redirectUri: REDIRECT }, { store, now });
    const nextState = new URL(String(restarted.json.authorizeUrl)).searchParams.get('state');
    const redirect = await post(
      {
        action: 'finish',
        state: nextState,
        error: 'invalid_request',
        errorDescription: 'The redirect_uri did not match the registered redirect_uri for this application',
        redirectUri: REDIRECT,
      },
      { store, now },
    );
    assert.match(String(redirect.json.error), /redirect URL/i);
  });

  it('adds matched UPCs, reports the rest, and refreshes an expired sign-in', async () => {
    const store = memoryKrogerStore();
    const kroger = tokenFetch({
      cartStatus: (upc) => (upc === '0001111085107' ? 400 : 204),
    });
    const now = 1_700_000_000_000;
    await connect(store, kroger.fetch, () => now);
    const saved = await store.getAccount('user-1');
    assert.ok(saved);
    await store.saveAccount('user-1', { ...saved, expiresAt: now - 1000 });

    const sent = await post({
      action: 'add',
      items: [
        { name: 'Milk', barcode: '1111041700', quantity: 1.5 },
        { name: 'Spaghetti', barcode: '0001111085107', quantity: 3 },
        { name: 'Cheddar', barcode: null, quantity: 1 },
      ],
    }, { store, fetch: kroger.fetch, now: () => now });

    assert.equal(sent.status, 200);
    assert.equal(sent.json.cartUrl, 'https://www.kroger.com/cart');
    const added = sent.json.added as { name: string; quantity: number; note: string | null }[];
    const skipped = sent.json.skipped as { name: string; reason: string }[];
    assert.equal(added.length, 1);
    assert.equal(added[0]?.name, 'Milk');
    assert.equal(added[0]?.quantity, 2);
    assert.match(added[0]?.note ?? '', /Entered 1\.5 and sent as 2 packages/);
    assert.equal(skipped.length, 2);
    const byName = Object.fromEntries(skipped.map((line) => [line.name, line.reason]));
    assert.match(byName.Spaghetti ?? '', /could not match/);
    assert.match(byName.Cheddar ?? '', /No barcode/);
    assert.equal(JSON.stringify(sent.json).includes('access-2'), false);
    assert.equal(JSON.stringify(sent.json).includes('refresh-2'), false);

    const cartCalls = kroger.calls.filter((call) => call.url.endsWith('/cart/add'));
    assert.equal(cartCalls.length, 2);
    assert.match(cartCalls[0]?.authorization ?? '', /^Bearer access-2$/);
    const milk = JSON.parse(cartCalls[0]?.body ?? '{}') as { items: { upc: string; quantity: number }[] };
    assert.equal(milk.items[0]?.upc, '0001111041700');
    assert.equal(milk.items[0]?.quantity, 2);
    const refreshed = await store.getAccount('user-1');
    assert.equal(refreshed?.refreshToken, 'refresh-2');
  });

  it('stops when Kroger rejects cart scope and does not retry an unconfirmed add', async () => {
    const store = memoryKrogerStore();
    const forbidden = tokenFetch({ cartStatus: () => 403 });
    await connect(store, forbidden.fetch);
    const blocked = await post({
      action: 'add',
      items: [
        { name: 'Milk', barcode: '0001111041700', quantity: 1 },
        { name: 'Eggs', barcode: '0001111060903', quantity: 1 },
      ],
    }, { store, fetch: forbidden.fetch });
    assert.equal(blocked.status, 200);
    assert.match(String(blocked.json.warning), /cart\.basic:write/);
    const skipped = blocked.json.skipped as { name: string }[];
    assert.deepEqual(skipped.map((line) => line.name), ['Milk', 'Eggs']);
    assert.equal(forbidden.calls.filter((call) => call.url.endsWith('/cart/add')).length, 1);

    const flaky = tokenFetch({ cartStatus: () => 500 });
    const store2 = memoryKrogerStore();
    await connect(store2, flaky.fetch);
    const unconfirmed = await post({
      action: 'add',
      items: [{ name: 'Milk', barcode: '0001111041700', quantity: 1 }],
    }, { store: store2, fetch: flaky.fetch });
    const reasons = unconfirmed.json.skipped as { reason: string }[];
    assert.match(reasons[0]?.reason ?? '', /did not confirm/);
    assert.equal(flaky.calls.filter((call) => call.url.endsWith('/cart/add')).length, 1);
  });

  it('asks the shopper to sign in again when refresh fails, and disconnects', async () => {
    const store = memoryKrogerStore();
    const kroger = tokenFetch({ refresh: 'fail' });
    const now = 1_700_000_000_000;
    await connect(store, kroger.fetch, () => now);
    const saved = await store.getAccount('user-1');
    assert.ok(saved);
    await store.saveAccount('user-1', { ...saved, expiresAt: now - 1000 });
    const expired = await post({
      action: 'add',
      items: [{ name: 'Milk', barcode: '0001111041700', quantity: 1 }],
    }, { store, fetch: kroger.fetch, now: () => now });
    assert.equal(expired.status, 401);
    assert.match(String(expired.json.error), /Sign in to Kroger again/);
    assert.equal(await store.getAccount('user-1'), null);
    assert.equal(kroger.calls.some((call) => call.url.endsWith('/cart/add')), false);

    await connect(store, kroger.fetch, () => now);
    const disconnected = await post({ action: 'disconnect' }, { store, now: () => now });
    assert.equal(disconnected.json.connected, false);
    const after = await post({ action: 'status' }, { store, now: () => now });
    assert.equal(after.json.connected, false);
    const blocked = await post({
      action: 'add',
      items: [{ name: 'Milk', barcode: '0001111041700', quantity: 1 }],
    }, { store, now: () => now });
    assert.equal(blocked.status, 409);
  });

  it('retries a scanned EAN-13 with the check digit removed when Kroger rejects the first id', async () => {
    const store = memoryKrogerStore();
    const kroger = tokenFetch({
      cartStatus: (upc) => (upc === '0001111041700' ? 204 : 400),
    });
    await connect(store, kroger.fetch);
    const sent = await post({
      action: 'add',
      items: [{ name: 'Milk', barcode: '0011110417008', quantity: 1 }],
    }, { store, fetch: kroger.fetch });
    assert.equal(sent.status, 200);
    const added = sent.json.added as { name: string; upc: string }[];
    assert.equal(added.length, 1);
    assert.equal(added[0]?.upc, '0001111041700');
    const cartCalls = kroger.calls.filter((call) => call.url.endsWith('/cart/add'));
    assert.equal(cartCalls.length, 2);
    const second = JSON.parse(cartCalls[1]?.body ?? '{}') as { items: { upc: string }[] };
    assert.equal(second.items[0]?.upc, '0001111041700');
  });
});
