import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { gtinCheckDigit, isValidGtin, krogerProductIds } from './barcode.ts';
import { formatPriceLabel, productTitle } from './format.ts';
import { handleLookupRequest } from './handler.ts';
import { clearKrogerTokenCache, matchNamedProduct } from './kroger.ts';
import { lookupBarcode, type LookupResponse } from './lookup.ts';
import { cleanQuantityLabel } from './openFoodFacts.ts';
import { samplePrices } from './sample.ts';
import type { PriceCache, RetailerEnv, RetailerOffer } from './types.ts';

const BARCODE = '3017620422003';
const NOW = new Date('2026-12-08T15:00:00.000Z');

function assertHonest(result: LookupResponse): void {
  assert.equal(result.retailers.length, 1);
  assert.equal(result.retailers[0]?.retailer, 'kroger');
  assert.equal(JSON.stringify(result).toLowerCase().includes('walmart'), false);
  for (const offer of result.retailers) {
    const label = formatPriceLabel(offer);
    if (offer.mode === 'sample') {
      assert.ok(label?.startsWith('Sample '), `${offer.retailer} sample price must say Sample`);
      assert.match(result.notice ?? '', /not a live/i);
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
    assert.equal(result.configured.kroger, false);
    assert.equal(result.retailers[0]?.mode, 'sample');
    const kroger = result.retailers[0];
    assert.ok(kroger);
    assert.deepEqual(
      { regular: kroger.regularPrice, sale: kroger.salePrice },
      samplePrices(BARCODE),
    );
    assert.equal(kroger.storeLabel, 'Sample Kroger price');
    assert.match(kroger.message ?? '', /not a live Kroger price/i);
    assert.match(result.notice ?? '', /Kroger/);
  });

  it('does not turn a failed live call into a sample price', async () => {
    const result = await lookupBarcode(
      { barcode: '0001111042315', zipCode: '45039' },
      {
        env: krogerEnv(),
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
    assert.equal(kroger?.mode, 'unavailable');
    assert.match(kroger?.message ?? '', /token request failed/i);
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
    assert.equal(result.retailers.length, 1);
    assert.ok(calls.some((url) => url.includes('/locations')));
  });

  it('prefers the nearest Smiths grocery store over nearby non-grocery locations', async () => {
    const product = {
      productId: '0001111041700',
      upc: '0001111041700',
      brand: 'Kroger',
      description: 'Kroger Product',
      items: [{ itemId: '0001111041700', price: { regular: 3.49, promo: 0 }, size: '1 each' }],
    };
    const productRequests: string[] = [];
    const result = await lookupBarcode(
      { barcode: '011110417008', zipCode: '84606' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) {
            assert.match(url, /filter\.radiusInMiles=25/);
            assert.match(url, /filter\.limit=(?:[9-9]|[1-9][0-9]+)/);
            return jsonResponse({
              data: [
                {
                  locationId: '70600136F',
                  chain: 'SMITHS',
                  name: "Smith's Fuel Center",
                  departments: [{ name: 'Fuel' }],
                  address: { city: 'Provo', state: 'UT' },
                },
                {
                  locationId: '70600137',
                  chain: 'SMITHS',
                  name: "Smith's Pharmacy",
                  departments: [{ name: 'Pharmacy' }],
                  address: { city: 'Provo', state: 'UT' },
                },
                {
                  locationId: '01400390',
                  chain: 'KROGER',
                  name: 'Kroger',
                  departments: [{ name: 'Grocery' }],
                  address: { city: 'Provo', state: 'UT' },
                },
                {
                  locationId: '70600136',
                  chain: 'SMITHS',
                  name: "Smith's",
                  departments: [{ name: 'Grocery' }, { name: 'Pharmacy' }, { name: 'Fuel' }],
                  address: { city: 'Provo', state: 'UT' },
                },
              ],
            });
          }
          productRequests.push(url);
          assert.match(url, /filter\.locationId=70600136(?:&|$)/);
          return jsonResponse({ data: [product] });
        }),
      },
    );

    const kroger = result.retailers.find((offer) => offer.retailer === 'kroger');
    assert.equal(kroger?.mode, 'live');
    assert.equal(kroger?.regularPrice, 3.49);
    assert.equal(kroger?.storeLabel, "Smith's · Provo, UT");
    assert.equal(productRequests.length, 1);
    assert.equal(productRequests.some((url) => url.includes('70600136F')), false);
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

  it('treats a half-set Kroger secret as unavailable', async () => {
    const result = await lookupBarcode(
      { barcode: BARCODE, zipCode: '84602' },
      {
        env: { krogerClientId: 'only-the-id' },
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          throw new Error(`unexpected ${url}`);
        }),
      },
    );
    assertHonest(result);
    const kroger = result.retailers[0];
    assert.equal(kroger?.mode, 'unavailable');
    assert.equal(kroger?.regularPrice, null);
    assert.match(kroger?.message ?? '', /KROGER_CLIENT_SECRET/);
    assert.equal(result.notice, null);
  });

  it('caches a live Kroger lookup for six hours', async () => {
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

  it('builds Kroger product ids for scanned codes and for stored ids', () => {
    assert.equal(isValidGtin('011110417008'), true);
    assert.equal(isValidGtin('0011110417008'), true);
    assert.equal(isValidGtin('3017620422003'), true);
    assert.equal(isValidGtin('00011110417008'), true);
    assert.equal(isValidGtin('0001111041700'), false);
    assert.equal(isValidGtin('0001111012883'), true);

    assert.deepEqual(krogerProductIds('011110417008'), ['0001111041700']);
    assert.deepEqual(krogerProductIds('011110609038'), ['0001111060903']);
    assert.deepEqual(krogerProductIds('0011110417008'), ['0011110417008', '0001111041700']);
    assert.deepEqual(krogerProductIds('0001111041700'), ['0001111041700']);
    assert.deepEqual(krogerProductIds('1111041700'), ['0001111041700']);
    assert.deepEqual(krogerProductIds('0001111012883'), ['0001111012883', '0000111101288']);
    assert.deepEqual(krogerProductIds('3017620422003'), ['3017620422003', '0301762042200']);
    assert.deepEqual(krogerProductIds('00011110417008'), ['0001111041700']);
    assert.deepEqual(krogerProductIds('01234565'), ['0001234500006', '0000000123456']);

    const ean8 = `5512345${gtinCheckDigit('5512345')}`;
    assert.equal(isValidGtin(ean8), true);
    assert.deepEqual(krogerProductIds(ean8), ['0000005512345']);
  });

  it('prices a scanned UPC-A from the product id, including a sale', async () => {
    const calls: string[] = [];
    const result = await lookupBarcode(
      { barcode: '011110417008', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          calls.push(url);
          if (url.includes('filter.term') || url.includes('filter.productId')) {
            throw new Error(`barcode lookup must not search by term or productId: ${url}`);
          }
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) {
            return jsonResponse({
              data: [{ locationId: '01400390', name: 'Kroger', address: { city: 'Cincinnati', state: 'OH' } }],
            });
          }
          assert.match(url, /\/products\/0001111041700\?/);
          assert.match(url, /filter\.locationId=01400390/);
          return jsonResponse({
            data: {
              productId: '0001111041700',
              upc: '0001111041700',
              brand: 'Kroger',
              description: 'Kroger 2% Reduced Fat Milk',
              productPageURI: '/p/kroger-2-reduced-fat-milk/0001111041700',
              items: [{ itemId: '0001111041700', price: { regular: 3.49, promo: 2.5 }, size: '1 gal' }],
            },
          });
        }),
      },
    );

    assertHonest(result);
    const kroger = result.retailers[0];
    assert.equal(kroger?.mode, 'live');
    assert.equal(kroger?.productName, 'Kroger 2% Reduced Fat Milk');
    assert.equal(kroger?.regularPrice, 3.49);
    assert.equal(kroger?.salePrice, 2.5);
    assert.equal(kroger?.dealLabel, 'Sale');
    assert.equal(formatPriceLabel(kroger as RetailerOffer), '$2.50');
    assert.equal(kroger?.storeLabel, 'Kroger · Cincinnati, OH');
    assert.equal(calls.filter((url) => url.includes('/products/')).length, 1);
  });

  it('prices an EAN-13 scan after the check-digit form is not a product id', async () => {
    const productUrls: string[] = [];
    const result = await lookupBarcode(
      { barcode: '0011110417008', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          productUrls.push(url);
          if (url.includes('/products/0011110417008')) {
            return jsonResponse({
              data: {
                productId: '0009999999999',
                description: 'Wrong item',
                items: [{ itemId: '0009999999999', price: { regular: 99, promo: 0 } }],
              },
            });
          }
          assert.match(url, /\/products\/0001111041700\?/);
          return jsonResponse({
            data: {
              ...milk,
              productId: '0001111041700',
              upc: '0001111041700',
              items: [{ ...milk.items[0], itemId: '0001111041700' }],
            },
          });
        }),
      },
    );

    assert.equal(result.retailers[0]?.mode, 'live');
    assert.equal(result.retailers[0]?.regularPrice, 2.79);
    assert.equal(result.retailers[0]?.productName, 'Kroger Fat Free Skim Milk');
    assert.equal(productUrls.length, 2);
  });

  it('keeps a stored Kroger product id, including one that passes a GTIN check', async () => {
    const calls: string[] = [];
    const broccoli = {
      ...milk,
      productId: '0001111012883',
      upc: '0001111012883',
      description: 'Kroger Frozen Broccoli Florets',
      items: [{ itemId: '0001111012883', price: { regular: 1.99, promo: 0 }, size: '12 oz' }],
    };
    const result = await lookupBarcode(
      { barcode: '0001111012883', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          calls.push(url);
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          assert.match(url, /\/products\/0001111012883\?/);
          assert.equal(url.includes('0000111101288'), false);
          return jsonResponse({ data: broccoli });
        }),
      },
    );

    assert.equal(result.retailers[0]?.mode, 'live');
    assert.equal(result.retailers[0]?.productName, 'Kroger Frozen Broccoli Florets');
    assert.equal(result.retailers[0]?.regularPrice, 1.99);
    assert.equal(calls.filter((url) => url.includes('/products/')).length, 1);
  });

  it('prices a national-brand EAN-13 from the check digit removed', async () => {
    const nutella = {
      productId: '0301762042200',
      upc: '0301762042200',
      brand: 'Nutella',
      description: 'Nutella Hazelnut Spread',
      productPageURI: '/p/nutella-hazelnut-spread/0301762042200',
      items: [{ itemId: '0301762042200', price: { regular: 5.49, promo: 0 }, size: '13 oz' }],
    };
    const result = await lookupBarcode(
      { barcode: '3017620422003', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse(offBody());
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          if (url.includes('/products/3017620422003')) return jsonResponse({}, 404);
          assert.match(url, /\/products\/0301762042200\?/);
          assert.match(url, /filter\.locationId=01400390/);
          return jsonResponse({ data: nutella });
        }),
      },
    );

    assertHonest(result);
    const kroger = result.retailers[0];
    assert.equal(kroger?.mode, 'live');
    assert.equal(kroger?.brand, 'Nutella');
    assert.equal(kroger?.productName, 'Nutella Hazelnut Spread');
    assert.equal(kroger?.regularPrice, 5.49);
    assert.equal(kroger?.salePrice, null);
    assert.equal(result.product.name, 'Nutella');
  });

  it('does not cache a barcode Kroger does not list', async () => {
    let writes = 0;
    const cache: PriceCache = {
      async get() {
        return null;
      },
      async set() {
        writes += 1;
      },
    };
    const result = await lookupBarcode(
      { barcode: '011110417008', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        cache,
        fetch: routes((url) => {
          if (url.includes('openfoodfacts')) return jsonResponse({ status: 0 });
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          return jsonResponse({}, 404);
        }),
      },
    );
    assert.equal(result.retailers[0]?.errorKind, 'not_listed');
    assert.equal(result.retailers[0]?.regularPrice, null);
    assert.equal(writes, 0);
  });

  it('prices one named product and refuses a different or ambiguous name', async () => {
    const butter = {
      productId: '0001111089301',
      upc: '0001111089301',
      brand: 'Kroger',
      description: 'Salted Butter',
      productPageURI: '/p/kroger-salted-butter/0001111089301',
      items: [{ itemId: '0001111089301', price: { regular: 4.29, promo: 3.5 }, size: '1 lb' }],
    };
    const sharp = {
      productId: '0001111000001',
      brand: 'Kroger',
      description: 'Shredded Sharp Cheddar Cheese',
      items: [{ itemId: '0001111000001', price: { regular: 2.99, promo: 0 } }],
    };
    const chickenA = {
      productId: '0001111000002',
      brand: 'Kroger',
      description: 'Chicken Breasts',
      items: [{ itemId: '0001111000002', price: { regular: 8, promo: 0 } }],
    };
    const chickenB = {
      productId: '0001111000003',
      brand: 'Tyson',
      description: 'Chicken Breasts',
      items: [{ itemId: '0001111000003', price: { regular: 9, promo: 0 } }],
    };
    assert.equal(matchNamedProduct('Kroger Salted Butter', [butter])?.productId, '0001111089301');
    assert.equal(matchNamedProduct('Shredded cheddar', [sharp]), null);
    assert.equal(matchNamedProduct('Chicken breasts', [chickenA, chickenB]), null);
    assert.equal(matchNamedProduct('rice', [butter]), null);

    const calls: string[] = [];
    const priced = await lookupBarcode(
      { name: 'Kroger Salted Butter', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        fetch: routes((url) => {
          calls.push(url);
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          assert.match(url, /filter\.term=kroger\+salted\+butter/);
          assert.match(url, /filter\.locationId=01400390/);
          assert.equal(url.includes('filter.productId'), false);
          return jsonResponse({ data: [butter] });
        }),
      },
    );
    assert.equal(priced.barcode, '');
    assert.equal(priced.retailers[0]?.mode, 'live');
    assert.equal(priced.retailers[0]?.regularPrice, 4.29);
    assert.equal(priced.retailers[0]?.salePrice, 3.5);
    assert.equal(priced.retailers[0]?.productName, 'Salted Butter');
    assert.equal(calls.some((url) => url.includes('openfoodfacts')), false);

    let writes = 0;
    const ambiguous = await lookupBarcode(
      { name: 'Chicken breasts', zipCode: '45202' },
      {
        env: krogerEnv(),
        now: () => NOW,
        cache: {
          async get() {
            return null;
          },
          async set() {
            writes += 1;
          },
        },
        fetch: routes((url) => {
          if (url.includes('/token')) return jsonResponse({ access_token: 'token-1', expires_in: 1800 });
          if (url.includes('/locations')) return jsonResponse({ data: [{ locationId: '01400390', name: 'Kroger' }] });
          return jsonResponse({ data: [chickenA, chickenB] });
        }),
      },
    );
    assert.equal(ambiguous.retailers[0]?.mode, 'unavailable');
    assert.equal(ambiguous.retailers[0]?.regularPrice, null);
    assert.match(ambiguous.retailers[0]?.message ?? '', /no single Kroger product/i);
    assert.equal(writes, 0);

    const unconfigured = await lookupBarcode(
      { name: 'Chicken breasts', zipCode: '45202' },
      {
        env: {},
        now: () => NOW,
        fetch: routes(() => {
          throw new Error('name lookup without credentials must not call Kroger');
        }),
      },
    );
    assert.equal(unconfigured.retailers[0]?.mode, 'unavailable');
    assert.equal(unconfigured.retailers[0]?.regularPrice, null);
    assert.match(unconfigured.retailers[0]?.message ?? '', /No barcode/);
    assert.equal(unconfigured.notice, null);
  });
});
