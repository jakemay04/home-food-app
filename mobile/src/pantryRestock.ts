export type RestockLine = {
  pantryItemId: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  barcode: string | null;
};

export type PantryStock = {
  id: string;
  name: string;
  quantity: number;
  barcode: string | null;
};

export type InventoryUpdate = { id: string; quantity: number };

export type InventoryInsert = {
  name: string;
  quantity: number;
  unit: string | null;
  barcode: string | null;
};

export type InventoryPlan = {
  updates: InventoryUpdate[];
  inserts: InventoryInsert[];
};

function roundQuantity(value: number): number {
  return Math.round(value * 100) / 100;
}

function nameKey(name: string): string {
  return name.trim().toLowerCase();
}

/**
 * Adds each cart line onto the pantry once.
 * Match a pantry row by id, then barcode, then name.
 * A line with no match becomes a new pantry item.
 * Two lines that match the same row add together.
 */
export function planInventoryUpdate(lines: readonly RestockLine[], pantry: readonly PantryStock[]): InventoryPlan {
  const stock = new Map(pantry.map((item) => [item.id, { ...item }]));
  const updates = new Map<string, number>();
  const inserts: InventoryInsert[] = [];

  function claim(id: string, add: number) {
    const row = stock.get(id);
    if (!row) return;
    const next = roundQuantity(row.quantity + add);
    row.quantity = next;
    updates.set(id, next);
  }

  for (const line of lines) {
    if (!Number.isFinite(line.quantity) || line.quantity <= 0 || !line.name.trim()) continue;
    const byId = line.pantryItemId ? stock.get(line.pantryItemId) : undefined;
    if (byId) {
      claim(byId.id, line.quantity);
      continue;
    }
    const barcode = line.barcode?.trim() ?? '';
    const byBarcode = barcode
      ? [...stock.values()].find((item) => item.barcode?.trim() === barcode)
      : undefined;
    if (byBarcode) {
      claim(byBarcode.id, line.quantity);
      continue;
    }
    const key = nameKey(line.name);
    const byName = [...stock.values()].find((item) => nameKey(item.name) === key);
    if (byName) {
      claim(byName.id, line.quantity);
      continue;
    }
    const pending = inserts.find((item) => nameKey(item.name) === key || (barcode && item.barcode === barcode));
    if (pending) {
      pending.quantity = roundQuantity(pending.quantity + line.quantity);
      continue;
    }
    inserts.push({
      name: line.name.trim(),
      quantity: roundQuantity(line.quantity),
      unit: line.unit?.trim() || null,
      barcode: barcode || null,
    });
  }

  return {
    updates: [...updates.entries()].map(([id, quantity]) => ({ id, quantity })),
    inserts,
  };
}
