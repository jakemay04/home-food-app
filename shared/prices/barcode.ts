/** Digits only, or null when the value is not a food barcode we can look up. */
export function normalizeBarcode(value: string): string | null {
  const digits = value.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 14) return null;
  return digits;
}

export function barcodeDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** True when two codes are the same GTIN, ignoring leading zeros. */
export function sameBarcode(left: string, right: string): boolean {
  const a = barcodeDigits(left).replace(/^0+/, '');
  const b = barcodeDigits(right).replace(/^0+/, '');
  return a.length > 0 && a === b;
}

/** GS1 check digit for the digits that sit in front of it. */
export function gtinCheckDigit(data: string): number {
  let sum = 0;
  for (let index = 0; index < data.length; index += 1) {
    sum += Number(data[data.length - 1 - index]) * (index % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** True for UPC-A, EAN-8, EAN-13, and GTIN-14 whose check digit matches. */
export function isValidGtin(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  if (digits.length !== 8 && digits.length !== 12 && digits.length !== 13 && digits.length !== 14) return false;
  return gtinCheckDigit(digits.slice(0, -1)) === Number(digits[digits.length - 1]);
}

/**
 * Expand UPC-E (number system 0 or 1, six compressed digits, check digit)
 * to a 12-digit UPC-A. The check digit is the UPC-A check digit, so a code
 * that does not expand to that check digit is not UPC-E.
 */
export function expandUpcE(digits: string): string | null {
  if (!/^[01]\d{7}$/.test(digits)) return null;
  const numberSystem = digits[0] ?? '';
  const compressed = digits.slice(1, 7);
  const last = compressed[5] ?? '';
  let body: string;
  if (last === '0' || last === '1' || last === '2') {
    body = `${numberSystem}${compressed.slice(0, 2)}${last}0000${compressed.slice(2, 5)}`;
  } else if (last === '3') {
    body = `${numberSystem}${compressed.slice(0, 3)}00000${compressed.slice(3, 5)}`;
  } else if (last === '4') {
    body = `${numberSystem}${compressed.slice(0, 4)}00000${compressed.slice(4, 5)}`;
  } else {
    body = `${numberSystem}${compressed.slice(0, 5)}0000${last}`;
  }
  if (body.length !== 11) return null;
  const check = digits[7] ?? '';
  if (String(gtinCheckDigit(body)) !== check) return null;
  return `${body}${check}`;
}

function pushProductId(ids: string[], digits: string): void {
  if (!/^\d{1,13}$/.test(digits)) return;
  const id = digits.padStart(13, '0');
  if (!ids.includes(id)) ids.push(id);
}

/**
 * Kroger product ids are 13 digits: the GTIN with its check digit removed,
 * then left-padded. A saved pantry barcode may already be that id.
 * Printed UPC-A 011110417008 and EAN-13 0011110417008 both become 0001111041700.
 * The demo seed stores 0001111041700 itself. Frozen broccoli's id
 * (0001111012883) happens to be a valid GTIN, so a 13-digit code is tried
 * as a product id before the check digit is removed.
 */
export function krogerProductIds(barcode: string): string[] {
  const digits = barcodeDigits(barcode);
  if (digits.length < 8 || digits.length > 14) return [];
  const ids: string[] = [];

  if (digits.length === 8) {
    const upcA = expandUpcE(digits);
    if (upcA) pushProductId(ids, upcA.slice(0, 11));
    if (isValidGtin(digits)) pushProductId(ids, digits.slice(0, 7));
    if (ids.length === 0) pushProductId(ids, digits);
    return ids;
  }

  if (digits.length === 12 && isValidGtin(digits)) {
    pushProductId(ids, digits.slice(0, 11));
    return ids;
  }

  if (digits.length === 13) {
    pushProductId(ids, digits);
    if (isValidGtin(digits)) pushProductId(ids, digits.slice(0, 12));
    return ids;
  }

  if (digits.length === 14 && isValidGtin(digits)) {
    pushProductId(ids, digits.slice(0, 13));
    if (digits[0] !== '0') pushProductId(ids, digits.slice(1, 13));
    return ids;
  }

  if (digits.length === 11 && isValidGtin(`0${digits}`)) {
    pushProductId(ids, digits.slice(0, 10));
    return ids;
  }

  if (digits.length === 10 && isValidGtin(`00${digits}`)) {
    pushProductId(ids, `00${digits}`.slice(0, 11));
    return ids;
  }

  if (digits.length === 9 && isValidGtin(`000${digits}`)) {
    pushProductId(ids, `000${digits}`.slice(0, 11));
    return ids;
  }

  if (digits.length <= 13) pushProductId(ids, digits);
  return ids;
}

/** A typed item name that is long enough to try as a Kroger search. */
export function cleanProductName(value: string | null | undefined): string | null {
  if (!value) return null;
  const cleaned = value.trim().replace(/\s+/g, ' ');
  if (cleaned.length < 3 || cleaned.length > 80) return null;
  if (!/[a-z]/i.test(cleaned)) return null;
  return cleaned;
}

export function normalizeZip(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 5 ? digits : null;
}
