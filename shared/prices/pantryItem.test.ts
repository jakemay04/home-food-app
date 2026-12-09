import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parsePantryItemInput } from '../../mobile/src/pantryItem.ts';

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
});
