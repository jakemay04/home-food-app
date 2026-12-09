import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { beforeEach, describe, it } from 'node:test';
import { formatPriceLabel, lowerPriceRetailer, productTitle } from './format.ts';
import { handleLookupRequest } from './handler.ts';
import { clearKrogerTokenCache } from './kroger.ts';
import { lookupBarcode, type LookupResponse } from './lookup.ts';
import { cleanQuantityLabel } from './openFoodFacts.ts';
import { samplePrices } from './sample.ts';
import type { PriceCache, RetailerEnv, RetailerOffer } from './types.ts';
import { walmartAuthHeaders } from './walmart.ts';

const BARCODE = '3017620422003';
const NOW = new Date('2026-12-08T15:00:00.000Z');

function assertHonest(result: LookupResponse): void {
  for (const offer of result.retailers) {
    const label = formatPriceLabel(offer);
    if (offer.mode === 'sample') {
      assert.ok(label?.startsWith('Sample '), `${offer.retailer} sample price must say Sample`);
      assert.match(result.notice ?? '', /not live/i);
      assert.equal(offer.productName, null);
    }
    if (offer.mode === 'unavailable') {
      assert.equal(label, null);
      assert.equal(offer.regularPrice, null);
      assert.equal(offer.salePrice, null);
    }
    if (offer.mode === 'live') {
      assert.ok(label);
      assert.equal(label?.includes('Sample'), false);
      assert.equal(result.configured[offer.retailer], true);
    }
    if (!result.configured[offer.retailer] && offer.mode !== 'unavailable') {
      assert.equal(offer.mode, 'sample');
    }
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function offBody() {
  return {
    status: 1,
    product: {
      product_name: 'Nutella',
      brands: 'Ferrero, Nutella',
      quantity: '400 g e',
      image_front_small_url: 'https://images.openfoodfacts.org/nutella.jpg',
    },
  };
}

const milk = {
  productId: '0001111042315',
  upc: '0001111042315',
  brand: 'Kroger',
  description: 'Kroger Fat Free Skim Milk',
  productPageURI: '/p/kroger-fat-free-skim-milk/0001111042315',
  items: [
    {
      itemId: '0001111042315',
      price: { regular: 2.79, promo: 0 },
      size: '1 gal',
    },
  ],
};

function krogerEnv(): RetailerEnv {
  return { krogerClientId: 'client', krogerClientSecret: 'secret' };
}

function routes(handler: (url: string, init?: RequestInit) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return handler(url, init);
  }) as typeof fetch;
}

describe('barcode prices', () => {
  beforeEach(() => {
    clearKrogerTokenCache();
  });

  it('cleans an Open Food Facts quantity', () => {
    assert.equal(cleanQuantityLabel('400 g e'), '400 g');
  });

  it('returns labeled sample prices when no retailer credentials are set', async () => {
    const result = await lookupBarcode(
      { barcode: BARCODE, zipCode: '84602' },
      {
        env: {},
        now: () => NOW,
        fetch: routes((url) => {
          assert.match(url, /openfoodfacts\.org/);
          return jsonResponse(offBody());
        }),
      },
    );

    assertHonest(result);
    assert.equal(result.product.found, true);
    assert.equal(result.product.quantityLabel, '400 g');
    assert.equal(productTitle(result.product), 'Ferrero Nutella');
    assert.equal(lowerPriceRetailer(result.retailers), 'walmart');
    assert.equal(result.configured.kroger, false);
    assert.equal(result.configured.walmart, false);
    assert.deepEqual(
      result.retailers.map((offer) => offer.mode),
      ['sample', 'sample'],
    );
    const kroger = result.retailers[0];
    const walmart = result.retailers[1];
    assert.ok(kroger && walmart);
    assert.deepEqual(
      { regular: kroger.regularPrice, sale: kroger.salePrice },
      { regular: samplePrices(BARCODE, 'kroger').regular, sale: samplePrices(BARCODE, 'kroger').sale },
    );
    assert.equal(kroger.storeLabel, 'Sample Kroger price');
    assert.match(kroger.message ?? '', /not a live Kroger price/i);
    assert.equal(lowerPriceRetailer(result.retailers) === null || walmart.mode === 'sample', true);
  });

  it('does not turn a failed live call into a sample price', async () => {
    const result = await lookupBarcode(
      { barcode: '0001111042315', zipCode: '45039' },
      {
        env: { ...krogerEnv(), walmartConsumerId: 'only-one-field' },
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ error: 'invalid_client' }, 401);
          throw new Error(`unexpected ${url}`);
        }),
      },
    );

    assertHonest(result);
    const kroger = result.retailers.find((offer) => offer.retailer === 'kroger');
    const walmart = result.retailers.find((offer) => offer.retailer === 'walmart');
    assert.equal(kroger?.mode, 'unavailable');
    assert.match(kroger?.message ?? '', /token request failed/i);
    assert.equal(walmart?.mode, 'unavailable');
    assert.match(walmart?.message ?? '', /WALMART_PRIVATE_KEY/);
    assert.equal(result.notice, null);
  });

  it('maps a documented Kroger price and ignores a search hit with a different barcode', async () => {
    const calls: string[] = [];
    const result = await lookupBarcode(
      { barcode: '0001111042315', zipCode: '45039' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes(async (url, init) => {
          calls.push(url);
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) {
            assert.match(String(init?.headers && (init.headers as Record<string, string>).authorization), /^Basic /);
            return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          }
          if (url.includes('/locations')) {
            assert.match(url, /filter\.zipCode\.near=45039/);
            return jsonResponse({
              data: [
                {
                  locationId: '01400390',
                  chain: 'KROGER',
                  name: 'Kroger',
                  address: { city: 'Maineville', state: 'OH' },
                },
              ],
            });
          }
          assert.match(url, /filter\.locationId=01400390/);
          assert.match(String((init?.headers as Record<string, string>).authorization), /^Bearer token-1$/);
          return jsonResponse({
            data: [
              {
                productId: '0000000099999',
                upc: '0000000099999',
                description: 'Wrong item',
                items: [{ itemId: '0000000099999', price: { regular: 9.99, promo: 0 } }],
              },
              milk,
            ],
          });
        }),
      },
    );

    assertHonest(result);
    const kroger = result.retailers.find((offer) => offer.retailer === 'kroger');
    assert.equal(kroger?.mode, 'live');
    assert.equal(kroger?.productName, 'Kroger Fat Free Skim Milk');
    assert.equal(kroger?.regularPrice, 2.79);
    assert.equal(kroger?.salePrice, null);
    assert.equal(kroger?.dealLabel, null);
    assert.equal(formatPriceLabel(kroger as RetailerOffer), '$2.79');
    assert.equal(kroger?.storeLabel, 'Kroger · Maineville, OH');
    assert.equal(kroger?.size, '1 gal');
    assert.equal(kroger?.productUrl, 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315');
    assert.equal(result.retailers.find((offer) => offer.retailer === 'walmart')?.mode, 'sample');
    assert.ok(calls.some((url) => url.includes('/locations')));
  });

  it('maps a Kroger promo to a sale and asks for a ZIP before calling the API', async () => {
    let locationCalls = 0;
    const onSale = {
      ...milk,
      items: [{ ...milk.items[0], price: { regular: 2.79, promo: 2 } }],
    };
    const priced = await lookupBarcode(
      { barcode: '1111042315', zipCode: '45039' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) {
            locationCalls += 1;
            return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          }
          return jsonResponse({ data: [onSale] });
        }),
      },
    );
    const kroger = priced.retailers.find((offer) => offer.retailer === 'kroger');
    assert.equal(kroger?.salePrice, 2);
    assert.equal(kroger?.dealLabel, 'Sale');
    assert.equal(formatPriceLabel(kroger as RetailerOffer), '$2.00');

    const needsZip = await lookupBarcode(
      { barcode: '1111042315' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/locations')) locationCalls += 1;
          return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
        }),
      },
    );
    assert.equal(needsZip.retailers.find((offer) => offer.retailer === 'kroger')?.errorKind, 'needs_zip');
    assert.equal(locationCalls, 1);
    assertHonest(needsZip);
  });

  it('maps Walmart sale, rollback, clearance, and nested prices', async () => {
    const { privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const env: RetailerEnv = {
      walmartConsumerId: 'consumer',
      walmartPrivateKey: privateKey,
      walmartKeyVersion: '1',
      walmartPublisherId: 'publisher',
    };

    const rollback = await lookupBarcode(
      { barcode: BARCODE },
      {
        env,
        now: () => NOW,
        fetch: routes(async (url, init) => {
          if (url.includes('openfoodfacts')) return jsonResponse(offBody());
          assert.match(url, /upc=3017620422003/);
          assert.match(url, /publisherId=publisher/);
          const headers = init?.headers as Record<string, string>;
          assert.equal(headers['WM_CONSUMER.ID'], 'consumer');
          assert.ok(headers['WM_SEC.AUTH_SIGNATURE']);
          return jsonResponse({
            items: [
              {
                itemId: 12417832,
                name: 'Nutella Hazelnut Spread',
                msrp: 5.48,
                salePrice: 4.24,
                upc: BARCODE,
                brandName: 'Nutella',
                size: '13 oz',
                stock: 'Available',
                clearance: false,
                rollBack: true,
                productUrl: 'https://www.walmart.com/ip/12417832',
              },
            ],
          });
        }),
      },
    );
    assertHonest(rollback);
    const walmart = rollback.retailers.find((offer) => offer.retailer === 'walmart');
    assert.equal(walmart?.mode, 'live');
    assert.equal(walmart?.regularPrice, 5.48);
    assert.equal(walmart?.salePrice, 4.24);
    assert.equal(walmart?.dealLabel, 'Rollback');
    assert.equal(walmart?.availability, 'Available');
    assert.equal(formatPriceLabel(walmart as RetailerOffer), '$4.24');
    assert.equal(rollback.retailers.find((offer) => offer.retailer === 'kroger')?.mode, 'sample');
    assert.match(rollback.notice ?? '', /Kroger/);

    const clearance = await lookupBarcode(
      { barcode: BARCODE },
      {
        env,
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          return jsonResponse({
            items: [{ name: 'Milk', msrp: 4, salePrice: 4, clearance: true, stock: 'Not available' }],
          });
        }),
      },
    );
    const cleared = clearance.retailers.find((offer) => offer.retailer === 'walmart');
    assert.equal(cleared?.dealLabel, 'Clearance');
    assert.equal(cleared?.salePrice, null);
    assert.equal(cleared?.availability, 'Not available');
    assert.equal(formatPriceLabel(cleared as RetailerOffer), '$4.00');

    const nested = await lookupBarcode(
      { barcode: BARCODE },
      {
        env,
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          return jsonResponse({
            items: [
              {
                name: 'Milk',
                price: { amount: '3.48', currency: 'USD' },
                listPrice: { amount: 3.98 },
                availabilityStatus: 'IN_STOCK',
                canonicalUrl: '/ip/1',
              },
            ],
          });
        }),
      },
    );
    const modern = nested.retailers.find((offer) => offer.retailer === 'walmart');
    assert.equal(modern?.regularPrice, 3.98);
    assert.equal(modern?.salePrice, 3.48);
    assert.equal(modern?.dealLabel, 'Sale');
    assert.equal(modern?.productUrl, 'https://www.walmart.com/ip/1');
    assert.equal(modern?.availability, 'Available');
  });

  it('signs the Walmart payload with a PKCS#1 private key', async () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    const headers = await walmartAuthHeaders(
      { consumerId: 'consumer', privateKey, keyVersion: '2' },
      '1700000000000',
    );
    const ok = verify(
      'sha256',
      Buffer.from('consumer\n1700000000000\n2\n'),
      publicKey,
      Buffer.from(headers['WM_SEC.AUTH_SIGNATURE'] ?? '', 'base64'),
    );
    assert.equal(ok, true);
    assert.equal(headers['WM_SEC.KEY_VERSION'], '2');
  });

  it('caches a live lookup and will not compare a sample price with a live one', async () => {
    let fetches = 0;
    const cache = new Map<string, { payload: LookupResponse; fetchedAt: number }>();
    const priceCache: PriceCache = {
      async get(key) {
        return cache.get(key) ?? null;
      },
      async set(key, payload, fetchedAt) {
        cache.set(key, { payload, fetchedAt });
      },
    };
    const env = krogerEnv();
    const fetchImpl = routes((url) => {
      fetches += 1;
      if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
      if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
      if (url.includes('/locations')) {
        return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger', address: { city: 'Provo', state: 'UT' } }] });
      }
      return jsonResponse({ data: [milk] });
    });

    const first = await lookupBarcode(
      { barcode: '0001111042315', zipCode: '84604' },
      { env, fetch: fetchImpl, cache: priceCache, now: () => NOW },
    );
    const afterFirst = fetches;
    const second = await lookupBarcode(
      { barcode: '0001111042315', zipCode: '84604' },
      { env, fetch: fetchImpl, cache: priceCache, now: () => NOW },
    );
    assert.equal(second.cached, true);
    assert.equal(fetches, afterFirst);
    assert.equal(second.retailers.find((offer) => offer.retailer === 'kroger')?.regularPrice, first.retailers[0]?.regularPrice);
    assert.equal(lowerPriceRetailer(second.retailers), null);
  });

  it('rejects a signed-out request and a bad barcode', async () => {
    const denied = await handleLookupRequest(new Request('http://localhost/', { method: 'POST', body: '{}' }), {});
    assert.equal(denied.status, 401);

    const bad = await handleLookupRequest(
      new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ barcode: '12' }) }),
      {},
      { authorize: async () => true },
    );
    assert.equal(bad.status, 400);

    const ok = await handleLookupRequest(
      new Request('http://localhost/', {
        method: 'POST',
        body: JSON.stringify({ barcode: BARCODE, zipCode: '84602' }),
      }),
      {},
      {
        authorize: async () => true,
        now: () => NOW,
        fetch: routes((url) => (url.includes('openfoodfacts') ? jsonResponse(offBody()) : jsonResponse({}))),
      },
    );
    assert.equal(ok.status, 200);
    const body = (await ok.json()) as LookupResponse;
    assertHonest(body);
    assert.equal(body.product.name, 'Nutella');
  });
});
