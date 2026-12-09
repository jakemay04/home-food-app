import { productTitle } from '../../shared/prices/format.ts';
import type { CatalogProduct } from '../../shared/prices/types.ts';

export type PantryItemWrite = {
  name: string;
  quantity: number;
  unit: string | null;
  location: string | null;
  barcode: string | null;
  expires_on: string | null;
  /** Null uses the app default of 1. Zero is allowed and means only an empty shelf is low. */
  low_stock_at: number | null;
};

export type PantryItemFormInput = {
  name: string;
  quantity: string;
  unit: string;
  location: string;
  expiresOn: string;
  barcode: string;
  /** Blank stores null, which the app treats as 1. */
  lowStockAt?: string;
};

/** Places already used for pantry storage. The column comment names these three. */
export const STORAGE_LOCATIONS = [
  { value: 'fridge', label: 'Fridge' },
  { value: 'freezer', label: 'Freezer' },
  { value: 'pantry', label: 'Pantry' },
] as const;

export type StorageLocation = (typeof STORAGE_LOCATIONS)[number]['value'];

/** Shortcuts that set the expiration to this many days after today. */
export const EXPIRATION_DAY_CHOICES = [7, 14, 30] as const;

export type ExpirationDayChoice = (typeof EXPIRATION_DAY_CHOICES)[number];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_UNIT_LENGTH = 24;

/** True for a real calendar date written as YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) {
    return false;
  }

  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

/**
 * Shared checks for adding and editing a pantry item.
 * Quantity must be zero or more, so an item can be marked out of stock.
 * A blank expiration date is allowed; any other value must be a real YYYY-MM-DD date.
 * A blank low-stock number stores null and the app uses 1.
 */
export function parsePantryItemInput(
  input: PantryItemFormInput,
): { ok: true; value: PantryItemWrite } | { ok: false; message: string } {
  const quantityText = input.quantity.trim();
  const amount = Number(quantityText);
  const problems: string[] = [];

  if (!input.name.trim() || !quantityText || !Number.isFinite(amount) || amount < 0) {
    problems.push('Enter a name and a quantity of zero or more.');
  }

  const expiresOn = input.expiresOn.trim();
  if (expiresOn && !isIsoDate(expiresOn)) {
    problems.push('Enter the expiration date as YYYY-MM-DD, or leave it blank.');
  }

  const location = normalizeStorageLocation(input.location);

  const barcode = input.barcode.trim();
  if (barcode && !/^\d{8,14}$/.test(barcode)) {
    problems.push('Enter a barcode of 8 to 14 digits, or leave it blank.');
  }

  const lowText = (input.lowStockAt ?? '').trim();
  let lowStockAt: number | null = null;
  if (lowText) {
    const lowStock = Number(lowText);
    if (!Number.isFinite(lowStock) || lowStock < 0) {
      problems.push('Enter a low-stock number of zero or more, or leave it blank to use 1.');
    } else {
      lowStockAt = lowStock;
    }
  }

  if (problems.length > 0) {
    return { ok: false, message: problems.join('\n') };
  }

  return {
    ok: true,
    value: {
      name: input.name.trim(),
      quantity: amount,
      unit: input.unit.trim() || null,
      location: location || null,
      barcode: barcode || null,
      expires_on: expiresOn || null,
      low_stock_at: lowStockAt,
    },
  };
}

/** Show a stored quantity in a text field without trailing zeros from numeric(10, 2). */
export function quantityToInput(quantity: number | string): string {
  const amount = Number(quantity);
  return Number.isFinite(amount) ? String(amount) : '';
}

/** Known places are stored lowercase. Any other location is kept as typed. */
export function normalizeStorageLocation(location: string): string {
  const trimmed = location.trim();
  const known = STORAGE_LOCATIONS.find((item) => item.value === trimmed.toLowerCase());
  return known ? known.value : trimmed;
}

/** Label for a stored location. Known places use Fridge, Freezer, or Pantry. */
export function storageLocationLabel(location: string): string {
  const normalized = normalizeStorageLocation(location);
  const known = STORAGE_LOCATIONS.find((item) => item.value === normalized);
  return known ? known.label : normalized;
}

/**
 * YYYY-MM-DD for today plus `days`, on the local calendar.
 * Date parts come from the local timezone, so a phone near midnight does not
 * land on the UTC day. Adding whole days through the calendar also stays on
 * the right date when daylight saving changes.
 */
export function localDatePlusDays(days: number, now: Date = new Date()): string {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** Which shortcut matches this date, or null when the date was typed or left blank. */
export function expirationChoiceFor(expiresOn: string, now: Date = new Date()): ExpirationDayChoice | null {
  const trimmed = expiresOn.trim();
  if (!trimmed) return null;
  for (const days of EXPIRATION_DAY_CHOICES) {
    if (trimmed === localDatePlusDays(days, now)) return days;
  }
  return null;
}

export function isExpirationDayChoice(days: number): days is ExpirationDayChoice {
  return (EXPIRATION_DAY_CHOICES as readonly number[]).includes(days);
}

type BarcodeNameSource = {
  mode?: string | null;
  productName?: string | null;
  brand?: string | null;
  size?: string | null;
};

function shortUnit(value: string | null | undefined): string {
  const unit = value?.trim() ?? '';
  if (!unit || unit.length > MAX_UNIT_LENGTH) return '';
  return unit;
}

function titleFromParts(name: string | null | undefined, brand: string | null | undefined): string {
  return productTitle({
    found: true,
    name: name ?? null,
    brand: brand ?? null,
    quantityLabel: null,
    imageUrl: null,
    source: 'none',
    message: null,
  }).trim();
}

/**
 * Name and unit a barcode lookup can fill in.
 * Open Food Facts wins when it has a name. A live or unavailable Kroger
 * listing is the fallback. Sample prices never become the food name.
 */
export function suggestPantryFields(
  product: CatalogProduct,
  offers: readonly BarcodeNameSource[] = [],
): { name: string; unit: string } {
  const usable = offers.filter((offer) => offer.mode !== 'sample');
  const named = usable.find((offer) => offer.productName?.trim() || offer.brand?.trim());
  const catalogName = product.found ? titleFromParts(product.name, product.brand) : '';
  const offerName = named ? titleFromParts(named.productName, named.brand) : '';
  const catalogUnit = product.found ? shortUnit(product.quantityLabel) : '';
  const offerUnit = usable.map((offer) => shortUnit(offer.size)).find((unit) => unit) ?? '';

  return {
    name: catalogName || offerName,
    unit: catalogUnit || offerUnit,
  };
}
