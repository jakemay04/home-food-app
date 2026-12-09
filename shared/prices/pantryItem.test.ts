import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expirationChoiceFor,
  localDatePlusDays,
  parsePantryItemInput,
  storageLocationLabel,
  suggestPantryFields,
} from '../../mobile/src/pantryItem.ts';
import type { CatalogProduct } from './types.ts';

const base = {
  name: 'Milk',
  quantity: '1',
  unit: 'gal',
  location: 'fridge',
  expiresOn: '',
  barcode: '',
};

describe('parsePantryItemInput', () => {
  it('keeps a blank barcode empty and stores a valid one', () => {
    const blank = parsePantryItemInput(base);
    assert.equal(blank.ok, true);
    if (blank.ok) assert.equal(blank.value.barcode, null);

    const coded = parsePantryItemInput({ ...base, barcode: '3017620422003' });
    assert.equal(coded.ok, true);
    if (coded.ok) assert.equal(coded.value.barcode, '3017620422003');
  });

  it('rejects a barcode that is not 8 to 14 digits and still checks the date', () => {
    const barcode = parsePantryItemInput({ ...base, barcode: '123' });
    assert.equal(barcode.ok, false);
    if (!barcode.ok) assert.match(barcode.message, /barcode/i);

    const date = parsePantryItemInput({ ...base, expiresOn: '2026-13-01' });
    assert.equal(date.ok, false);
    if (!date.ok) assert.match(date.message, /YYYY-MM-DD/);
  });

  it('stores fridge, freezer, and pantry in lowercase and keeps other places', () => {
    const freezer = parsePantryItemInput({ ...base, location: ' Freezer ' });
    assert.equal(freezer.ok, true);
    if (freezer.ok) assert.equal(freezer.value.location, 'freezer');

    const custom = parsePantryItemInput({ ...base, location: ' garage shelf ' });
    assert.equal(custom.ok, true);
    if (custom.ok) assert.equal(custom.value.location, 'garage shelf');

    const blank = parsePantryItemInput({ ...base, location: '   ' });
    assert.equal(blank.ok, true);
    if (blank.ok) assert.equal(blank.value.location, null);

    assert.equal(storageLocationLabel('PANTRY'), 'Pantry');
    assert.equal(storageLocationLabel('garage shelf'), 'garage shelf');
  });
});

describe('expiration shortcuts', () => {
  const now = new Date(2026, 11, 9, 23, 45);

  it('adds days on the local calendar, including across a month', () => {
    assert.equal(localDatePlusDays(7, now), '2026-12-16');
    assert.equal(localDatePlusDays(14, now), '2026-12-23');
    assert.equal(localDatePlusDays(30, now), '2027-01-08');
    assert.equal(localDatePlusDays(1, new Date(2026, 11, 31, 23, 30)), '2027-01-01');
  });

  it('selects a shortcut only when the date is today plus that many days', () => {
    assert.equal(expirationChoiceFor('', now), null);
    assert.equal(expirationChoiceFor('2026-12-16', now), 7);
    assert.equal(expirationChoiceFor(' 2026-12-23 ', now), 14);
    assert.equal(expirationChoiceFor('2027-01-08', now), 30);
    assert.equal(expirationChoiceFor('2026-12-17', now), null);
  });

  it('accepts a shortcut date and still allows a blank expiration', () => {
    const chosen = parsePantryItemInput({ ...base, expiresOn: localDatePlusDays(14, now) });
    assert.equal(chosen.ok, true);
    if (chosen.ok) assert.equal(chosen.value.expires_on, '2026-12-23');

    const blank = parsePantryItemInput({ ...base, expiresOn: '' });
    assert.equal(blank.ok, true);
    if (blank.ok) assert.equal(blank.value.expires_on, null);
  });
});

describe('suggestPantryFields', () => {
  const empty: CatalogProduct = {
    found: false,
    name: null,
    brand: null,
    quantityLabel: null,
    imageUrl: null,
    source: 'none',
    message: null,
  };

  it('uses the catalog name and a short package size', () => {
    const filled = suggestPantryFields(
      {
        ...empty,
        found: true,
        name: 'Nutella',
        brand: 'Ferrero',
        quantityLabel: '400 g',
        source: 'open-food-facts',
      },
      [{ mode: 'live', productName: 'Other spread', brand: 'Store', size: '13 oz' }],
    );
    assert.equal(filled.name, 'Ferrero Nutella');
    assert.equal(filled.unit, '400 g');
  });

  it('falls back to a Kroger listing when the catalog has no name', () => {
    const filled = suggestPantryFields(empty, [
      { mode: 'live', productName: '2% Milk', brand: 'Kroger', size: '1 gal' },
    ]);
    assert.equal(filled.name, 'Kroger 2% Milk');
    assert.equal(filled.unit, '1 gal');
  });

  it('does not invent a name or unit from a sample price', () => {
    const filled = suggestPantryFields(empty, [
      { mode: 'sample', productName: 'Sample milk', brand: 'Sample', size: '1 gal' },
    ]);
    assert.equal(filled.name, '');
    assert.equal(filled.unit, '');
  });

  it('skips a package size that is too long to be a unit', () => {
    const filled = suggestPantryFields(
      {
        ...empty,
        found: true,
        name: 'Crackers',
        quantityLabel: 'family size carton with extra sleeves',
        source: 'open-food-facts',
      },
      [{ mode: 'unavailable', productName: null, brand: null, size: '12 oz' }],
    );
    assert.equal(filled.name, 'Crackers');
    assert.equal(filled.unit, '12 oz');
  });
});
