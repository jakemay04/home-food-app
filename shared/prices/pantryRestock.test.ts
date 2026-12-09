import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { planInventoryUpdate } from '../../mobile/src/pantryRestock.ts';

describe('planInventoryUpdate', () => {
  const pantry = [
    { id: 'milk', name: 'Milk', quantity: 1, barcode: '111' },
    { id: 'oats', name: 'Rolled oats', quantity: 0, barcode: null },
  ];

  it('adds onto the pantry row with the same id', () => {
    const plan = planInventoryUpdate(
      [{ pantryItemId: 'milk', name: 'Ignored', quantity: 2, unit: 'gal', barcode: '999' }],
      pantry,
    );
    assert.deepEqual(plan.updates, [{ id: 'milk', quantity: 3 }]);
    assert.deepEqual(plan.inserts, []);
  });

  it('falls back to barcode, then name, and inserts the rest', () => {
    const plan = planInventoryUpdate(
      [
        { pantryItemId: 'missing', name: 'Other milk', quantity: 1, unit: 'gal', barcode: '111' },
        { pantryItemId: null, name: ' rolled oats ', quantity: 2, unit: 'canister', barcode: null },
        { pantryItemId: null, name: 'Olive oil', quantity: 1, unit: 'bottle', barcode: '222' },
      ],
      pantry,
    );
    assert.deepEqual(plan.updates, [
      { id: 'milk', quantity: 2 },
      { id: 'oats', quantity: 2 },
    ]);
    assert.deepEqual(plan.inserts, [{ name: 'Olive oil', quantity: 1, unit: 'bottle', barcode: '222' }]);
  });

  it('sums two lines that match the same pantry row and does not insert a duplicate name', () => {
    const plan = planInventoryUpdate(
      [
        { pantryItemId: null, name: 'Olive oil', quantity: 1, unit: 'bottle', barcode: null },
        { pantryItemId: null, name: 'olive oil', quantity: 1.5, unit: 'bottle', barcode: null },
      ],
      [],
    );
    assert.deepEqual(plan.updates, []);
    assert.deepEqual(plan.inserts, [{ name: 'Olive oil', quantity: 2.5, unit: 'bottle', barcode: null }]);
  });
});
