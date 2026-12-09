export type PantryItemWrite = {
  name: string;
  quantity: number;
  unit: string | null;
  location: string | null;
  barcode: string | null;
  expires_on: string | null;
};

export type PantryItemFormInput = {
  name: string;
  quantity: string;
  unit: string;
  location: string;
  expiresOn: string;
  barcode: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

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
 * Quantity must be a number greater than zero. A blank expiration date is
 * allowed; any other value must be a real YYYY-MM-DD date.
 */
export function parsePantryItemInput(
  input: PantryItemFormInput,
): { ok: true; value: PantryItemWrite } | { ok: false; message: string } {
  const amount = Number(input.quantity);
  const problems: string[] = [];

  if (!input.name.trim() || !Number.isFinite(amount) || amount <= 0) {
    problems.push('Enter a name and a quantity greater than zero.');
  }

  const expiresOn = input.expiresOn.trim();
  if (expiresOn && !isIsoDate(expiresOn)) {
    problems.push('Enter the expiration date as YYYY-MM-DD, or leave it blank.');
  }

  const barcode = input.barcode.trim();
  if (barcode && !/^\d{8,14}$/.test(barcode)) {
    problems.push('Enter a barcode of 8 to 14 digits, or leave it blank.');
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
      location: input.location.trim() || null,
      barcode: barcode || null,
      expires_on: expiresOn || null,
    },
  };
}

/** Show a stored quantity in a text field without trailing zeros from numeric(10, 2). */
export function quantityToInput(quantity: number | string): string {
  const amount = Number(quantity);
  return Number.isFinite(amount) ? String(amount) : '';
}
