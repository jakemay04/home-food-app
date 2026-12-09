import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePantryItemInput } from '../../mobile/src/pantryItem.ts';
import {
  BUDGET_RULE,
  CART_LINK_EXPLANATION,
  buildSharePayload,
  describeBudget,
  extensionLabel,
  krogerDestination,
  lowStockThreshold,
  monthSpending,
  parseBudgetAmount,
  parseSharePayload,
  quoteForLine,
  quoteFromSnapshot,
  restockShareUrl,
  rollupCart,
  shareListText,
  shareTokenFromHash,
  snapshotCart,
  stockLevel,
  suggestedRestockQuantity,
  totalLabel,
  unpricedLabel,
  type PriceQuote,
} from '../../mobile/src/restock.ts';
import { sampleOffer } from './sample.ts';
import type { RetailerOffer } from './types.ts';

const base = {
  name: 'Milk',
  quantity: '1',
  unit: 'gal',
  location: 'fridge',
  expiresOn: '',
  barcode: '',
};

function quote(partial: Partial<PriceQuote> & Pick<PriceQuote, 'mode' | 'unitPrice'>): PriceQuote {
  return {
    pending: false,
    regularPrice: partial.unitPrice,
    dealLabel: null,
    productUrl: null,
    storeLabel: null,
    message: null,
    ...partial,
  };
}

const live = (unitPrice: number, regularPrice = unitPrice, dealLabel: string | null = null): PriceQuote =>
  quote({
    mode: 'live',
    unitPrice,
    regularPrice,
    dealLabel,
    productUrl: 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315',
  });

describe('low stock', () => {
  it('treats zero as out and the default threshold of 1 as low', () => {
    assert.equal(lowStockThreshold(null), 1);
    assert.equal(lowStockThreshold(''), 1);
    assert.equal(lowStockThreshold(0), 0);
    assert.equal(stockLevel(0, null), 'out');
    assert.equal(stockLevel(1, null), 'low');
    assert.equal(stockLevel(2, null), 'ok');
    assert.equal(stockLevel('0.50', 1), 'low');
    assert.equal(stockLevel(3, 2), 'ok');
  });

  it('suggests enough to land one above the low-stock line', () => {
    assert.equal(suggestedRestockQuantity(0, 1), 2);
    assert.equal(suggestedRestockQuantity(1, 1), 1);
    assert.equal(suggestedRestockQuantity(0, 2), 3);
    assert.equal(suggestedRestockQuantity(0.5, 1), 1.5);
    assert.equal(suggestedRestockQuantity(0, 0), 1);
  });

  it('stores a zero quantity and a low-stock number', () => {
    const out = parsePantryItemInput({ ...base, quantity: '0', lowStockAt: '2' });
    assert.equal(out.ok, true);
    if (out.ok) {
      assert.equal(out.value.quantity, 0);
      assert.equal(out.value.low_stock_at, 2);
    }

    const blank = parsePantryItemInput({ ...base, quantity: '1', lowStockAt: '  ' });
    assert.equal(blank.ok, true);
    if (blank.ok) assert.equal(blank.value.low_stock_at, null);

    const missing = parsePantryItemInput(base);
    assert.equal(missing.ok, true);
    if (missing.ok) assert.equal(missing.value.low_stock_at, null);

    assert.equal(parsePantryItemInput({ ...base, quantity: '' }).ok, false);
    const negative = parsePantryItemInput({ ...base, lowStockAt: '-1' });
    assert.equal(negative.ok, false);
    if (!negative.ok) assert.match(negative.message, /low-stock/i);
  });
});

describe('cart prices', () => {
  it('prices a live sale, keeps a sample price labeled, and keeps an item with no barcode', () => {
    const offer: RetailerOffer = {
      ...sampleOffer('0001111041700', '45202'),
      mode: 'live',
      message: null,
      errorKind: null,
      regularPrice: 3.49,
      salePrice: 2.49,
      dealLabel: 'Sale',
      productUrl: 'https://www.kroger.com/p/butternut-large-white-bread/0002412601267',
      storeLabel: 'Kroger · Cincinnati, OH',
    };
    const sale = quoteForLine({ hasBarcode: true, status: 'ready', offer });
    assert.equal(sale.mode, 'live');
    assert.equal(sale.unitPrice, 2.49);
    assert.equal(sale.dealLabel, 'Sale');
    assert.equal(extensionLabel(2, sale), '$4.98');

    const sample = quoteForLine({
      hasBarcode: true,
      status: 'ready',
      offer: sampleOffer('0001111041700', '45202'),
    });
    assert.equal(sample.mode, 'sample');
    assert.equal(sample.productUrl, null);
    assert.match(extensionLabel(1, sample) ?? '', /^Sample \$/);

    const missing = quoteForLine({ hasBarcode: false, status: 'missing', offer: null });
    assert.equal(missing.mode, 'none');
    assert.match(missing.message ?? '', /No barcode/);

    const named = quoteForLine({
      hasBarcode: false,
      status: 'ready',
      offer: {
        ...sampleOffer('0001111089301', '45202'),
        mode: 'live',
        message: null,
        errorKind: null,
        productName: 'Salted Butter',
        regularPrice: 4.29,
        salePrice: null,
        dealLabel: null,
        productUrl: 'https://www.kroger.com/p/kroger-salted-butter/0001111089301',
        storeLabel: 'Kroger',
      },
    });
    assert.equal(named.mode, 'live');
    assert.equal(named.unitPrice, 4.29);
    assert.equal(named.productUrl, 'https://www.kroger.com/p/kroger-salted-butter/0001111089301');

    const rollup = rollupCart([
      { quantity: 2, quote: sale },
      { quantity: 1, quote: sample },
      { quantity: 1, quote: missing },
    ]);
    assert.equal(rollup.liveTotal, 4.98);
    assert.ok(rollup.sampleTotal > 0);
    assert.equal(rollup.unpricedCount, 1);
    assert.equal(unpricedLabel(rollup.unpricedCount), '1 item has no price');
    assert.match(totalLabel(rollup), /\$4\.98 live/);
    assert.match(totalLabel(rollup), /Sample \$/);
  });

  it('does not count sample dollars when a cart is marked bought', () => {
    const sample = quoteForLine({
      hasBarcode: true,
      status: 'ready',
      offer: sampleOffer('0001111001618', '45202'),
    });
    const pending = quoteForLine({ hasBarcode: true, status: 'loading', offer: null });
    assert.equal(snapshotCart([{ id: 'a', quantity: 1, quote: pending }]).ok, false);

    const shot = snapshotCart([
      { id: 'a', quantity: 2, quote: live(4, 5, 'Sale') },
      { id: 'b', quantity: 1, quote: sample },
      { id: 'c', quantity: 1, quote: quote({ mode: 'none', unitPrice: null, message: 'No barcode' }) },
    ]);
    assert.equal(shot.ok, true);
    if (!shot.ok) return;
    assert.equal(shot.countedTotal, 8);
    assert.ok(shot.sampleTotal > 0);
    assert.equal(shot.unpricedCount, 1);
    assert.equal(shot.lines[0]?.productUrl, 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315');
    assert.equal(shot.lines[1]?.priceMode, 'sample');
    assert.equal(shot.lines[1]?.productUrl, null);

    const saved = quoteFromSnapshot({
      unitPrice: 4,
      regularPrice: 5,
      priceMode: 'live',
      dealLabel: 'Sale',
      productUrl: 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315',
    });
    assert.equal(saved?.unitPrice, 4);
    assert.equal(saved?.dealLabel, 'Sale');
  });
});

describe('monthly budget', () => {
  const now = new Date(2026, 11, 9, 12, 0, 0);

  it('counts only bought carts in this calendar month', () => {
    const bought = [
      { boughtAt: new Date(2026, 11, 1, 0, 30).toISOString(), countedTotal: 12.5 },
      { boughtAt: new Date(2026, 11, 31, 23, 0).toISOString(), countedTotal: '7.25' },
      { boughtAt: new Date(2026, 10, 30, 23, 0).toISOString(), countedTotal: 40 },
      { boughtAt: new Date(2027, 0, 1, 0, 5).toISOString(), countedTotal: 9 },
      { boughtAt: null, countedTotal: 99 },
    ];
    assert.equal(monthSpending(bought, now), 19.75);
    assert.match(BUDGET_RULE, /mark as bought/i);
    assert.match(BUDGET_RULE, /Sample prices/);
  });

  it('shows remaining budget and when a cart would go over', () => {
    const under = describeBudget({
      monthlyBudget: 100,
      bought: [{ boughtAt: new Date(2026, 11, 2, 8).toISOString(), countedTotal: 40 }],
      active: { boughtAt: null, liveTotal: 25, sampleTotal: 3, hasSample: true, pending: false },
      now,
    });
    assert.equal(under.spent, 40);
    assert.equal(under.remaining, 60);
    assert.equal(under.over, false);
    assert.match(under.lines.join(' '), /Spent this month: \$40\.00 of \$100\.00/);
    assert.match(under.lines.join(' '), /After buying it, \$35\.00 would be left/);
    assert.match(under.lines.join(' '), /Sample prices add \$3\.00/);

    const projectedOver = describeBudget({
      monthlyBudget: 50,
      bought: [{ boughtAt: new Date(2026, 11, 2, 8).toISOString(), countedTotal: 40 }],
      active: { boughtAt: null, liveTotal: 25, sampleTotal: 0, hasSample: false, pending: false },
      now,
    });
    assert.equal(projectedOver.over, false);
    assert.equal(projectedOver.remaining, 10);
    assert.match(projectedOver.lines.join(' '), /would put you \$15\.00 over budget/);

    const alreadyOver = describeBudget({
      monthlyBudget: 50,
      bought: [{ boughtAt: new Date(2026, 11, 2, 8).toISOString(), countedTotal: 60 }],
      active: { boughtAt: null, liveTotal: 10, sampleTotal: 0, hasSample: false, pending: false },
      now,
    });
    assert.equal(alreadyOver.over, true);
    assert.match(alreadyOver.lines.join(' '), /Over budget by \$10\.00/);
    assert.match(alreadyOver.lines.join(' '), /would put you \$20\.00 over budget/);

    const boughtAlready = describeBudget({
      monthlyBudget: 50,
      bought: [{ boughtAt: new Date(2026, 11, 8, 8).toISOString(), countedTotal: 0 }],
      active: {
        boughtAt: new Date(2026, 11, 8, 8).toISOString(),
        liveTotal: 0,
        sampleTotal: 12,
        hasSample: true,
        pending: false,
      },
      now,
    });
    assert.match(boughtAlready.lines.join(' '), /already included/);
    assert.match(boughtAlready.lines.join(' '), /sample prices were not added/i);
    assert.equal(parseBudgetAmount('$80.5'), 80.5);
    assert.equal(parseBudgetAmount('-1'), null);
  });
});

describe('restock list link', () => {
  it('links to a Kroger product or a search and does not pretend to be a cart', () => {
    const product = krogerDestination({
      productUrl: 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315',
      barcode: '0001111042315',
      name: 'Skim milk',
    });
    assert.equal(product.kind, 'product');
    assert.equal(product.href, 'https://www.kroger.com/p/kroger-fat-free-skim-milk/0001111042315');

    const search = krogerDestination({
      productUrl: 'https://example.com/not-kroger',
      barcode: '0001111041700',
      name: 'Milk',
    });
    assert.equal(search.kind, 'search');
    assert.match(search.href, /^https:\/\/www\.kroger\.com\/search\?query=0001111041700/);

    const named = krogerDestination({ productUrl: null, barcode: null, name: 'Canned tomatoes' });
    assert.match(named.href, /query=Canned%20tomatoes/);
    assert.match(CART_LINK_EXPLANATION, /does not add these items to a Kroger cart/i);
    assert.match(CART_LINK_EXPLANATION, /cart\.basic:write/);
  });

  it('builds a shareable list that keeps items without a price', () => {
    const payload = buildSharePayload({
      title: 'Weeknight restock',
      now: new Date('2026-12-09T15:00:00.000Z'),
      lines: [
        {
          name: 'Kroger 2% Reduced Fat Milk',
          quantity: 2,
          unit: 'gal',
          barcode: '0001111041700',
          quote: live(4),
        },
        {
          name: 'Canned diced tomatoes',
          quantity: 3,
          unit: 'can',
          barcode: null,
          quote: quote({ mode: 'none', unitPrice: null, message: 'No barcode' }),
        },
      ],
    });
    assert.equal(payload.items.length, 2);
    assert.equal(payload.items[1]?.priceLabel, null);
    assert.equal(payload.unpricedCount, 1);
    assert.equal(payload.items[0]?.linkKind, 'product');
    const text = shareListText(payload, 'https://pantry.example/#restock/abc');
    assert.match(text, /Weeknight restock/);
    assert.match(text, /Canned diced tomatoes/);
    assert.match(text, /No price/);
    assert.match(text, /does not add these items to a Kroger cart/);
    assert.equal(parseSharePayload(payload)?.title, 'Weeknight restock');
    assert.equal(parseSharePayload({ ...payload, items: [{ ...payload.items[0], href: 'javascript:alert(1)' }] }), null);
    assert.equal(shareTokenFromHash('#restock/abc'), null);
    assert.equal(shareTokenFromHash(`#restock/${'a'.repeat(32)}`), 'a'.repeat(32));
    assert.equal(restockShareUrl('https://pantry.example/app?x=1#old', 'a'.repeat(32)), `https://pantry.example/app?x=1#restock/${'a'.repeat(32)}`);
  });
});
