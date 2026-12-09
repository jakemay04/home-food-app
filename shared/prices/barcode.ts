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

/** Kroger product ids are 13-digit GTINs. Shorter UPCs are padded. */
export function gtin13(barcode: string): string {
  const digits = barcodeDigits(barcode);
  if (digits.length >= 13) return digits.slice(0, 13);
  return digits.padStart(13, '0');
}

/**
 * Walmart's UPC lookup expects UPC-A (12 digits) for US products.
 * An EAN-13 with a leading zero is that UPC-A.
 */
export function walmartUpc(barcode: string): string {
  const digits = barcodeDigits(barcode);
  if ((digits.length === 13 || digits.length === 14) && digits.startsWith('0')) {
    return digits.replace(/^0+/, '').padStart(12, '0');
  }
  return digits;
}

export function normalizeZip(value: string | null | undefined): string | null {
  const digits = (value ?? '').replace(/\D/g, '');
  return digits.length === 5 ? digits : null;
}
