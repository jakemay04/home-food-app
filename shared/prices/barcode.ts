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

type ScanKind = 'ean13' | 'ean8' | 'upca' | 'upce' | 'unknown' | 'reject';

/** BarcodeDetector names, expo-camera names, and Apple's AVMetadata identifiers. */
function scanKind(format: string | null | undefined): ScanKind {
  if (typeof format !== 'string' || !format.trim() || format.trim().toLowerCase() === 'unknown') return 'unknown';
  const key = format.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (key === 'ean13' || key.endsWith('ean13')) return 'ean13';
  if (key === 'ean8' || key.endsWith('ean8')) return 'ean8';
  if (key === 'upca' || key.endsWith('upca')) return 'upca';
  if (key === 'upce' || key.endsWith('upce')) return 'upce';
  return 'reject';
}

/** The symbol itself, or the same symbol with a 2- or 5-digit add-on dropped. */
function symbolBody(digits: string, length: number): string | null {
  if (digits.length === length) return digits;
  const extra = digits.length - length;
  if (extra === 2 || extra === 5) return digits.slice(0, length);
  return null;
}

/**
 * UPC-E compressed from a 12-digit UPC-A. Null when this UPC-A has no UPC-E
 * form. The result expands back to the same UPC-A.
 */
function compressUpcA(upc12: string): string | null {
  if (!isValidGtin(upc12) || upc12.length !== 12) return null;
  const numberSystem = upc12[0] ?? '';
  if (numberSystem !== '0' && numberSystem !== '1') return null;
  const manufacturer = upc12.slice(1, 6);
  const product = upc12.slice(6, 11);
  const check = upc12[11] ?? '';
  const m3 = manufacturer[2] ?? '';
  const m4 = manufacturer[3] ?? '';
  const m5 = manufacturer[4] ?? '';
  let compressed = '';
  if ((m3 === '0' || m3 === '1' || m3 === '2') && m4 === '0' && m5 === '0' && product.startsWith('00')) {
    compressed = `${manufacturer.slice(0, 2)}${product.slice(2)}${m3}`;
  } else if (
    m3 !== '0' &&
    m3 !== '1' &&
    m3 !== '2' &&
    m4 === '0' &&
    m5 === '0' &&
    product.startsWith('000')
  ) {
    compressed = `${manufacturer.slice(0, 3)}${product.slice(3)}3`;
  } else if (m4 !== '0' && m5 === '0' && product.startsWith('0000')) {
    compressed = `${manufacturer.slice(0, 4)}${product.slice(4)}4`;
  } else if (m5 !== '0' && product.startsWith('0000') && '56789'.includes(product[4] ?? '')) {
    compressed = `${manufacturer}${product[4] ?? ''}`;
  } else {
    return null;
  }
  const upcE = `${numberSystem}${compressed}${check}`;
  return expandUpcE(upcE) === upc12 ? upcE : null;
}

function upcAFromZeroPadded(digits: string): string | null {
  if (!digits.startsWith('0') || !isValidGtin(digits)) return null;
  const upc = digits.slice(1);
  return isValidGtin(upc) ? upc : null;
}

function asUpcA(digits: string): string | null {
  const twelve = symbolBody(digits, 12);
  if (twelve && isValidGtin(twelve)) return twelve;
  const thirteen = symbolBody(digits, 13);
  return thirteen ? upcAFromZeroPadded(thirteen) : null;
}

function asEan13(digits: string): string | null {
  const thirteen = symbolBody(digits, 13);
  if (thirteen && isValidGtin(thirteen)) {
    if (!thirteen.startsWith('0')) return thirteen;
    return upcAFromZeroPadded(thirteen);
  }
  const twelve = symbolBody(digits, 12);
  return twelve && isValidGtin(twelve) ? twelve : null;
}

function asEan8(digits: string): string | null {
  const eight = symbolBody(digits, 8);
  return eight && isValidGtin(eight) ? eight : null;
}

/** Printed 8-digit UPC-E, including when the camera expanded it to 12 or 13 digits. */
function asUpcE(digits: string): string | null {
  const thirteen = symbolBody(digits, 13);
  if (thirteen && isValidGtin(thirteen)) {
    const compressed = thirteen.startsWith('0') ? compressUpcA(thirteen.slice(1)) : null;
    return compressed;
  }
  const twelve = symbolBody(digits, 12);
  if (twelve && isValidGtin(twelve)) return compressUpcA(twelve);
  const eight = symbolBody(digits, 8);
  return eight && expandUpcE(eight) ? eight : null;
}

function asUnknownScan(digits: string): string | null {
  if (digits.length === 13 && isValidGtin(digits)) {
    return digits.startsWith('0') ? upcAFromZeroPadded(digits) : digits;
  }
  if (digits.length === 12 && isValidGtin(digits)) return digits;
  if (digits.length === 8 && (expandUpcE(digits) || isValidGtin(digits))) return digits;
  if (digits.length === 14 && isValidGtin(digits)) return digits;
  return null;
}

/**
 * Digits printed under a barcode a camera just read, or null for a partial
 * read, a failed check digit, or a symbology that is not a retail UPC/EAN.
 *
 * UPC-A is often reported as EAN-13 with an extra leading 0: the package
 * prints `011110417008` and the camera returns `0011110417008`. UPC-E is
 * often expanded to 13 digits. Code 128 and Code 39 are rejected because
 * those numbers are not the UPC under the bars.
 *
 * Typed barcodes and saved Kroger product ids do not go through this. A
 * stored id such as `0001111012883` can pass a GTIN check and must be kept
 * as-is for the cart.
 */
export function normalizeScannedBarcode(raw: string, format?: string | null): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 18) return null;
  const kind = scanKind(format);
  if (kind === 'reject') return null;
  if (kind === 'upca') return asUpcA(digits);
  if (kind === 'ean13') return asEan13(digits);
  if (kind === 'ean8') return asEan8(digits);
  if (kind === 'upce') return asUpcE(digits);
  return asUnknownScan(digits);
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
