import { currentPrice, formatRegularLabel, formatUsd, savingsLabel } from '../../shared/prices/format.ts';
import type { RetailerOffer } from '../../shared/prices/types.ts';

/**
 * Low stock means the quantity is at or below this number.
 * An empty threshold uses 1, so a single item on the shelf is already low.
 * Quantity 0 is out of stock.
 */
export const DEFAULT_LOW_STOCK_AT = 1;

export const BUDGET_RULE =
  "Spending this month is the live Kroger total of carts you mark as bought, using this phone's calendar month. Sample prices and items with no price are left out. Marking a cart bought does not change pantry quantities.";

export const CART_LINK_EXPLANATION =
  'This link opens a shareable restock list. It does not add these items to a Kroger cart. Add them with Send to my Kroger cart after the shopper signs in and approves cart.basic:write. Keep this link when that sign-in is unavailable.';

export const CART_LINK_REQUIREMENTS =
  'The price key uses client credentials and the product.compact scope. Kroger rejects cart.basic:write for that grant, so it cannot create a customer cart. Items without a barcode stay on this list and are named if you send the cart to Kroger.';

const KROGER_HTTPS = /^https:\/\/www\.kroger\.com\//i;

function optionalText(value: unknown): string | null | undefined {
  if (value == null) return null;
  return typeof value === 'string' ? value : undefined;
}

export type StockLevel = 'ok' | 'low' | 'out';

export type PriceMode = 'live' | 'sample' | 'unavailable' | 'none';

export type PriceQuote = {
  mode: PriceMode;
  pending: boolean;
  unitPrice: number | null;
  regularPrice: number | null;
  dealLabel: string | null;
  productUrl: string | null;
  storeLabel: string | null;
  message: string | null;
};

export type CartRollup = {
  liveTotal: number;
  sampleTotal: number;
  unpricedCount: number;
  pendingCount: number;
  hasLive: boolean;
  hasSample: boolean;
};

export type ShareItem = {
  name: string;
  quantity: number;
  unit: string | null;
  priceLabel: string | null;
  dealLabel: string | null;
  href: string;
  linkKind: 'product' | 'search';
  linkLabel: string;
};

export type SharePayload = {
  version: 1;
  title: string;
  note: string;
  requirements: string;
  items: ShareItem[];
  totalLabel: string;
  unpricedCount: number;
  createdAt: string;
};

export type BudgetCart = {
  boughtAt: string | null;
  countedTotal: number | string | null;
};

export type ActiveBudgetCart = {
  boughtAt: string | null;
  liveTotal: number;
  sampleTotal: number;
  hasSample: boolean;
  pending: boolean;
};

export function roundCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const sign = amount < 0 ? -1 : 1;
  return (sign * Math.round(Math.abs(amount) * 100)) / 100;
}

export function asQuantity(value: number | string | null | undefined): number {
  if (value == null || value === '') return 0;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : 0;
}

/** Blank or invalid thresholds use the default of 1. Zero is a real choice. */
export function lowStockThreshold(value: number | string | null | undefined): number {
  if (value == null || value === '') return DEFAULT_LOW_STOCK_AT;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return DEFAULT_LOW_STOCK_AT;
  return amount;
}

export function stockLevel(
  quantity: number | string | null | undefined,
  lowStockAt: number | string | null | undefined,
): StockLevel {
  const qty = asQuantity(quantity);
  if (qty <= 0) return 'out';
  if (qty <= lowStockThreshold(lowStockAt)) return 'low';
  return 'ok';
}

/**
 * Buy enough to land one above the low-stock line.
 * Having 0 with a threshold of 1 suggests 2. Having exactly the threshold suggests 1.
 */
export function suggestedRestockQuantity(
  quantity: number | string | null | undefined,
  lowStockAt: number | string | null | undefined,
): number {
  const qty = asQuantity(quantity);
  const threshold = lowStockThreshold(lowStockAt);
  const rounded = roundCents(threshold - qty + 1);
  return rounded > 0 ? rounded : 1;
}

export function parseBudgetAmount(value: string): number | null {
  const raw = value.trim().replace(/^\$/, '');
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return roundCents(amount);
}

export function parseCartQuantity(value: string): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return roundCents(amount);
}

export function stepQuantity(current: number, delta: number): number {
  const next = roundCents(current + delta);
  return next > 0 ? next : current;
}

export function lineTotal(quantity: number, unitPrice: number | null): number | null {
  if (unitPrice == null || !Number.isFinite(quantity) || quantity <= 0) return null;
  return roundCents(quantity * unitPrice);
}

export function defaultCartName(now: Date = new Date()): string {
  const month = now.toLocaleString(undefined, { month: 'short' });
  return `Restock ${month} ${now.getDate()}`;
}

export function quoteForLine(input: {
  hasBarcode: boolean;
  status: 'missing' | 'loading' | 'error' | 'ready';
  offer: RetailerOffer | null;
  errorMessage?: string | null;
}): PriceQuote {
  if (input.status === 'loading') {
    return {
      mode: 'unavailable',
      pending: true,
      unitPrice: null,
      regularPrice: null,
      dealLabel: null,
      productUrl: null,
      storeLabel: null,
      message: 'Checking the Kroger price…',
    };
  }
  if (input.status === 'error') {
    return {
      mode: 'unavailable',
      pending: false,
      unitPrice: null,
      regularPrice: null,
      dealLabel: null,
      productUrl: null,
      storeLabel: null,
      message: input.errorMessage?.trim() || 'The Kroger price could not be loaded.',
    };
  }

  const offer = input.offer;
  const unit = offer ? currentPrice(offer) : null;
  if (input.status === 'ready' && offer && (offer.mode === 'live' || offer.mode === 'sample') && unit != null) {
    return {
      mode: offer.mode,
      pending: false,
      unitPrice: unit,
      regularPrice: offer.regularPrice,
      dealLabel: offer.dealLabel,
      productUrl: offer.mode === 'live' ? krogerProductUrl(offer.productUrl) : null,
      storeLabel: offer.storeLabel,
      message: null,
    };
  }
  if (!input.hasBarcode) {
    return {
      mode: 'none',
      pending: false,
      unitPrice: null,
      regularPrice: null,
      dealLabel: null,
      productUrl: null,
      storeLabel: null,
      message:
        input.status === 'ready'
          ? offer?.message ?? 'No single Kroger product matches this name.'
          : 'No barcode, so Kroger has no price for this item.',
    };
  }
  return {
    mode: 'unavailable',
    pending: false,
    unitPrice: null,
    regularPrice: null,
    dealLabel: null,
    productUrl: null,
    storeLabel: offer?.storeLabel ?? null,
    message: offer?.message ?? 'Kroger has no price for this item.',
  };
}

export function quoteFromSnapshot(line: {
  unitPrice: number | string | null;
  regularPrice: number | string | null;
  priceMode: string | null;
  dealLabel: string | null;
  productUrl: string | null;
}): PriceQuote | null {
  if (line.priceMode == null) return null;
  const mode: PriceMode =
    line.priceMode === 'live' || line.priceMode === 'sample' || line.priceMode === 'none' || line.priceMode === 'unavailable'
      ? line.priceMode
      : 'unavailable';
  const unit = mode === 'live' || mode === 'sample' ? finiteOrNull(line.unitPrice) : null;
  const regular = mode === 'live' || mode === 'sample' ? finiteOrNull(line.regularPrice) : null;
  const message =
    mode === 'sample'
      ? 'Sample price saved when this cart was marked bought. Not a live Kroger price.'
      : mode === 'none'
        ? 'No barcode, so this item has no Kroger price.'
        : mode === 'unavailable'
          ? 'Kroger had no price when this cart was marked bought.'
          : null;
  return {
    mode,
    pending: false,
    unitPrice: unit,
    regularPrice: regular,
    dealLabel: mode === 'live' || mode === 'sample' ? line.dealLabel : null,
    productUrl: mode === 'live' ? krogerProductUrl(line.productUrl) : null,
    storeLabel: null,
    message,
  };
}

function finiteOrNull(value: number | string | null): number | null {
  if (value == null || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function krogerProductUrl(value: string | null): string | null {
  if (!value || !KROGER_HTTPS.test(value)) return null;
  return value;
}

export function priceDetails(quote: PriceQuote): {
  each: string | null;
  regular: string | null;
  savings: string | null;
  deal: string | null;
} {
  if (quote.unitPrice == null || (quote.mode !== 'live' && quote.mode !== 'sample')) {
    return { each: null, regular: null, savings: null, deal: null };
  }
  const offer: RetailerOffer = {
    retailer: 'kroger',
    mode: quote.mode,
    message: quote.message,
    errorKind: quote.mode === 'sample' ? 'not_configured' : null,
    productName: null,
    brand: null,
    size: null,
    regularPrice: quote.regularPrice,
    salePrice:
      quote.regularPrice != null && quote.unitPrice < quote.regularPrice ? quote.unitPrice : null,
    currency: 'USD',
    dealLabel: quote.dealLabel,
    storeLabel: quote.storeLabel,
    productUrl: quote.productUrl,
    availability: null,
  };
  const each = quote.mode === 'sample' ? `Sample ${formatUsd(quote.unitPrice)}` : formatUsd(quote.unitPrice);
  return {
    each,
    regular: formatRegularLabel(offer),
    savings: savingsLabel(offer),
    deal: quote.dealLabel,
  };
}

export function extensionLabel(quantity: number, quote: PriceQuote): string | null {
  const total = lineTotal(quantity, quote.unitPrice);
  if (total == null) return null;
  const amount = formatUsd(total);
  return quote.mode === 'sample' ? `Sample ${amount}` : amount;
}

export function rollupCart(lines: readonly { quantity: number; quote: PriceQuote }[]): CartRollup {
  let liveTotal = 0;
  let sampleTotal = 0;
  let unpricedCount = 0;
  let pendingCount = 0;
  for (const line of lines) {
    if (line.quote.pending) {
      pendingCount += 1;
      continue;
    }
    const total = lineTotal(line.quantity, line.quote.unitPrice);
    if (line.quote.mode === 'live' && total != null) {
      liveTotal += total;
    } else if (line.quote.mode === 'sample' && total != null) {
      sampleTotal += total;
    } else {
      unpricedCount += 1;
    }
  }
  return {
    liveTotal: roundCents(liveTotal),
    sampleTotal: roundCents(sampleTotal),
    unpricedCount,
    pendingCount,
    hasLive: liveTotal > 0,
    hasSample: sampleTotal > 0,
  };
}

export function totalLabel(rollup: CartRollup): string {
  if (rollup.pendingCount > 0 && !rollup.hasLive && !rollup.hasSample) return 'Prices loading';
  if (rollup.hasLive && rollup.hasSample) {
    return `${formatUsd(rollup.liveTotal)} live · Sample ${formatUsd(rollup.sampleTotal)}`;
  }
  if (rollup.hasLive) return formatUsd(rollup.liveTotal);
  if (rollup.hasSample) return `Sample ${formatUsd(rollup.sampleTotal)}`;
  return 'No priced items';
}

export function unpricedLabel(count: number): string | null {
  if (count <= 0) return null;
  return count === 1 ? '1 item has no price' : `${count} items have no price`;
}

export type KrogerLink = {
  href: string;
  kind: 'product' | 'search';
  label: string;
};

export function krogerDestination(input: {
  productUrl: string | null;
  barcode: string | null;
  name: string;
}): KrogerLink {
  const productUrl = krogerProductUrl(input.productUrl);
  if (productUrl) {
    return { href: productUrl, kind: 'product', label: 'View at Kroger' };
  }
  const barcode = input.barcode?.trim() ?? '';
  const query = /^\d{8,14}$/.test(barcode) ? barcode : input.name.trim() || 'groceries';
  return {
    href: `https://www.kroger.com/search?query=${encodeURIComponent(query)}&searchType=default_search`,
    kind: 'search',
    label: /^\d{8,14}$/.test(barcode) ? 'Search this barcode at Kroger' : 'Search Kroger for this item',
  };
}

export function isInLocalMonth(iso: string | null, now: Date = new Date()): boolean {
  if (!iso) return false;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  return date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth();
}

export function monthSpending(carts: readonly BudgetCart[], now: Date = new Date()): number {
  const spent = carts.reduce((sum, cart) => {
    if (!isInLocalMonth(cart.boughtAt, now)) return sum;
    const amount = Number(cart.countedTotal);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  return roundCents(spent);
}

export function describeBudget(input: {
  monthlyBudget: number | null;
  bought: readonly BudgetCart[];
  active: ActiveBudgetCart | null;
  now?: Date;
}): { spent: number; remaining: number | null; over: boolean; lines: string[] } {
  const now = input.now ?? new Date();
  const spent = monthSpending(input.bought, now);
  const lines: string[] = [];
  let remaining: number | null = null;
  let over = false;

  if (input.monthlyBudget == null) {
    lines.push('No monthly budget yet.');
  } else {
    const budget = roundCents(input.monthlyBudget);
    remaining = roundCents(budget - spent);
    over = remaining < 0;
    lines.push(`Spent this month: ${formatUsd(spent)} of ${formatUsd(budget)}.`);
    lines.push(over ? `Over budget by ${formatUsd(roundCents(-remaining))}.` : `Remaining: ${formatUsd(remaining)}.`);
  }

  const active = input.active;
  if (!active) return { spent, remaining, over, lines };

  if (active.boughtAt) {
    lines.push(
      isInLocalMonth(active.boughtAt, now)
        ? "This cart is already included in this month's spending."
        : "This cart was marked bought in a different month, so it is not part of this month's spending.",
    );
    if (active.hasSample && active.liveTotal <= 0) {
      lines.push('Its sample prices were not added to spending.');
    }
    return { spent, remaining, over, lines };
  }

  if (active.pending) {
    lines.push('Kroger prices are still loading for this cart.');
    return { spent, remaining, over, lines };
  }

  if (active.liveTotal > 0) {
    const amount = formatUsd(active.liveTotal);
    if (remaining == null) {
      lines.push(`This cart is ${amount} in live Kroger prices.`);
    } else {
      const projected = roundCents(remaining - active.liveTotal);
      lines.push(
        projected < 0
          ? `This cart is ${amount} in live Kroger prices. Buying it would put you ${formatUsd(roundCents(-projected))} over budget.`
          : `This cart is ${amount} in live Kroger prices. After buying it, ${formatUsd(projected)} would be left.`,
      );
    }
    if (active.hasSample) {
      lines.push(`Sample prices add ${formatUsd(active.sampleTotal)} and are not counted.`);
    }
    return { spent, remaining, over, lines };
  }

  if (active.hasSample) {
    lines.push(
      `This cart's prices are sample prices (${formatUsd(active.sampleTotal)}), so they are not counted against the budget.`,
    );
    return { spent, remaining, over, lines };
  }

  lines.push('This cart has no live Kroger prices, so it adds nothing to the budget.');
  return { spent, remaining, over, lines };
}

export type SnapshotLine = {
  id: string;
  unitPrice: number | null;
  regularPrice: number | null;
  priceMode: PriceMode;
  dealLabel: string | null;
  productUrl: string | null;
};

export function snapshotCart(lines: readonly { id: string; quantity: number; quote: PriceQuote }[]):
  | {
      ok: true;
      countedTotal: number;
      sampleTotal: number;
      unpricedCount: number;
      lines: SnapshotLine[];
    }
  | { ok: false; message: string } {
  if (lines.some((line) => line.quote.pending)) {
    return { ok: false, message: 'Wait until Kroger prices finish loading before marking this bought.' };
  }
  const rollup = rollupCart(lines);
  return {
    ok: true,
    countedTotal: rollup.liveTotal,
    sampleTotal: rollup.sampleTotal,
    unpricedCount: rollup.unpricedCount,
    lines: lines.map((line) => ({
      id: line.id,
      unitPrice: line.quote.mode === 'live' || line.quote.mode === 'sample' ? line.quote.unitPrice : null,
      regularPrice: line.quote.mode === 'live' || line.quote.mode === 'sample' ? line.quote.regularPrice : null,
      priceMode: line.quote.mode,
      dealLabel: line.quote.dealLabel,
      productUrl: line.quote.mode === 'live' ? line.quote.productUrl : null,
    })),
  };
}

export function newShareToken(): string {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj?.randomUUID) {
    return `${cryptoObj.randomUUID()}${cryptoObj.randomUUID()}`.replace(/-/g, '');
  }
  const bytes = new Uint8Array(32);
  cryptoObj.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function shareTokenFromHash(hash: string): string | null {
  const match = /^#restock\/([A-Za-z0-9_-]{32,128})$/.exec(hash);
  return match?.[1] ?? null;
}

export function restockShareUrl(pageUrl: string, token: string): string {
  const base = pageUrl.split('#')[0];
  return `${base}#restock/${token}`;
}

export function currentPageBase(): string {
  if (typeof window === 'undefined' || !window.location) return '';
  return `${window.location.origin}${window.location.pathname}${window.location.search}`;
}

export function buildSharePayload(input: {
  title: string;
  lines: readonly {
    name: string;
    quantity: number;
    unit: string | null;
    barcode: string | null;
    quote: PriceQuote;
  }[];
  now?: Date;
}): SharePayload {
  const rollup = rollupCart(input.lines);
  return {
    version: 1,
    title: input.title.trim() || 'Restock list',
    note: CART_LINK_EXPLANATION,
    requirements: CART_LINK_REQUIREMENTS,
    items: input.lines.map((line) => {
      const link = krogerDestination({
        productUrl: line.quote.productUrl,
        barcode: line.barcode,
        name: line.name,
      });
      return {
        name: line.name,
        quantity: line.quantity,
        unit: line.unit,
        priceLabel: extensionLabel(line.quantity, line.quote),
        dealLabel: line.quote.mode === 'live' || line.quote.mode === 'sample' ? line.quote.dealLabel : null,
        href: link.href,
        linkKind: link.kind,
        linkLabel: link.label,
      };
    }),
    totalLabel: totalLabel(rollup),
    unpricedCount: rollup.unpricedCount,
    createdAt: (input.now ?? new Date()).toISOString(),
  };
}

export function parseSharePayload(value: unknown): SharePayload | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record.version !== 1) return null;
  if (typeof record.title !== 'string' || !record.title.trim()) return null;
  if (typeof record.note !== 'string' || typeof record.requirements !== 'string') return null;
  if (typeof record.totalLabel !== 'string') return null;
  if (typeof record.unpricedCount !== 'number' || record.unpricedCount < 0) return null;
  if (typeof record.createdAt !== 'string') return null;
  if (!Array.isArray(record.items) || record.items.length > 80) return null;

  const items: ShareItem[] = [];
  for (const item of record.items) {
    if (!item || typeof item !== 'object') return null;
    const row = item as Record<string, unknown>;
    if (typeof row.name !== 'string' || !row.name.trim()) return null;
    if (typeof row.quantity !== 'number' || !Number.isFinite(row.quantity) || row.quantity <= 0) return null;
    const unit = optionalText(row.unit);
    const priceLabel = optionalText(row.priceLabel);
    const dealLabel = optionalText(row.dealLabel);
    if (unit === undefined || priceLabel === undefined || dealLabel === undefined) return null;
    if (row.linkKind !== 'product' && row.linkKind !== 'search') return null;
    if (typeof row.href !== 'string' || !KROGER_HTTPS.test(row.href)) return null;
    if (typeof row.linkLabel !== 'string' || !row.linkLabel.trim()) return null;
    items.push({
      name: row.name,
      quantity: row.quantity,
      unit,
      priceLabel,
      dealLabel,
      href: row.href,
      linkKind: row.linkKind,
      linkLabel: row.linkLabel,
    });
  }

  return {
    version: 1,
    title: record.title.trim(),
    note: record.note,
    requirements: record.requirements,
    items,
    totalLabel: record.totalLabel,
    unpricedCount: record.unpricedCount,
    createdAt: record.createdAt,
  };
}

export function shareListText(payload: SharePayload, url?: string): string {
  const lines = [
    url ? url : null,
    `Smart Pantry restock list: ${payload.title}`,
    payload.note,
    '',
    ...payload.items.map((item) => {
      const amount = item.unit ? `${item.quantity} ${item.unit}` : String(item.quantity);
      const price = item.priceLabel ?? 'No price';
      const deal = item.dealLabel ? ` (${item.dealLabel})` : '';
      return `- ${item.name} × ${amount} — ${price}${deal}\n  ${item.linkLabel}: ${item.href}`;
    }),
    '',
    `Total: ${payload.totalLabel}`,
    unpricedLabel(payload.unpricedCount),
  ];
  return lines.filter((line) => line != null).join('\n');
}
