import type { CatalogProduct, RetailerId, RetailerOffer } from './types.ts';

function positive(value: number | null): number | null {
  if (value == null || !Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100) / 100;
}

/** The price a shopper would pay: the sale price when it is actually lower. */
export function currentPrice(offer: RetailerOffer): number | null {
  if (offer.mode !== 'live' && offer.mode !== 'sample') return null;
  const regular = positive(offer.regularPrice);
  const sale = positive(offer.salePrice);
  if (sale != null && regular != null && sale < regular) return sale;
  if (sale != null && regular == null) return sale;
  return regular;
}

export function formatUsd(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

/**
 * Dollar text for a card. Sample prices always include the word "Sample".
 * Unavailable cards return null so a stray number cannot be shown as a price.
 */
export function formatPriceLabel(offer: RetailerOffer): string | null {
  const current = currentPrice(offer);
  if (current == null) return null;
  const amount = formatUsd(current);
  return offer.mode === 'sample' ? `Sample ${amount}` : amount;
}

/** Struck-through regular price, or null when there is no discount. */
export function formatRegularLabel(offer: RetailerOffer): string | null {
  if (offer.mode !== 'live' && offer.mode !== 'sample') return null;
  const regular = positive(offer.regularPrice);
  const current = currentPrice(offer);
  if (regular == null || current == null || regular <= current) return null;
  const amount = formatUsd(regular);
  return offer.mode === 'sample' ? `Sample ${amount}` : amount;
}

export function savingsLabel(offer: RetailerOffer): string | null {
  const regular = positive(offer.regularPrice);
  const current = currentPrice(offer);
  if (regular == null || current == null || current >= regular) return null;
  const saved = formatUsd(Math.round((regular - current) * 100) / 100);
  return offer.mode === 'sample' ? `Sample savings ${saved}` : `Save ${saved}`;
}

/** Compare two offers only when they are the same kind of data. */
export function lowerPriceRetailer(offers: RetailerOffer[]): RetailerId | null {
  const priced = offers.filter((offer) => currentPrice(offer) != null);
  if (priced.length < 2) return null;
  const mode = priced[0]?.mode;
  if (!mode || priced.some((offer) => offer.mode !== mode)) return null;
  let winner = priced[0];
  let best = currentPrice(winner);
  if (best == null) return null;
  for (const offer of priced.slice(1)) {
    const price = currentPrice(offer);
    if (price == null) continue;
    if (price < best) {
      winner = offer;
      best = price;
    } else if (price === best) {
      return null;
    }
  }
  return winner?.retailer ?? null;
}

export function retailerName(retailer: RetailerId): string {
  return retailer === 'kroger' ? 'Kroger' : 'Walmart';
}

export function productTitle(product: CatalogProduct): string {
  const name = product.name?.trim() ?? '';
  const brand = product.brand?.trim() ?? '';
  if (!name) return brand;
  if (!brand) return name;
  if (name.toLowerCase().includes(brand.toLowerCase())) return name;
  return `${brand} ${name}`;
}

export function summaryPart(offer: RetailerOffer): string {
  const name = retailerName(offer.retailer);
  const price = formatPriceLabel(offer);
  if (!price) return `${name} unavailable`;
  const deal = offer.dealLabel ? ` (${offer.dealLabel})` : '';
  return `${name} ${price}${deal}`;
}
