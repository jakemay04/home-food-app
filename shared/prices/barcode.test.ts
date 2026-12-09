import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  expandUpcE,
  gtinCheckDigit,
  isValidGtin,
  krogerProductIds,
  normalizeBarcode,
  normalizeScannedBarcode,
} from './barcode.ts';

function upcWithCheck(body: string): string {
  return `${body}${gtinCheckDigit(body)}`;
}

describe('scanned barcodes use the digits printed under the bars', () => {
  it('turns a UPC-A reported with a leading 0 into the 12 printed digits', () => {
    assert.equal(isValidGtin('011110417008'), true);
    assert.equal(isValidGtin('0011110417008'), true);
    assert.equal(isValidGtin('011110609038'), true);
    assert.equal(isValidGtin('0011110609038'), true);

    for (const format of ['ean_13', 'ean13', 'org.gs1.EAN-13', 'upc_a', 'upc-a']) {
      assert.equal(normalizeScannedBarcode('0011110417008', format), '011110417008');
      assert.equal(normalizeScannedBarcode('0011110609038', format), '011110609038');
    }
    assert.equal(normalizeScannedBarcode('011110417008', 'upc_a'), '011110417008');
    assert.equal(normalizeScannedBarcode('0 11110 41700 8', 'ean_13'), '011110417008');
    assert.equal(normalizeScannedBarcode('01111041700805', 'upc_a'), '011110417008');

    const once = normalizeScannedBarcode('0011110417008', 'ean_13');
    assert.equal(normalizeScannedBarcode(once ?? ''), once);
    assert.equal(krogerProductIds(once ?? '')[0], '0001111041700');
    assert.equal(krogerProductIds('011110417008')[0], '0001111041700');
    assert.equal(krogerProductIds('0001111041700')[0], '0001111041700');
  });

  it('keeps a genuine EAN-13 that is not a UPC-A', () => {
    assert.equal(isValidGtin('3017620422003'), true);
    for (const format of ['ean_13', 'ean13', 'org.gs1.EAN-13', undefined]) {
      assert.equal(normalizeScannedBarcode('3017620422003', format), '3017620422003');
    }
    assert.equal(normalizeScannedBarcode('30176-20422-003', 'ean_13'), '3017620422003');
    assert.equal(normalizeScannedBarcode('301762042200312', 'ean_13'), '3017620422003');
    assert.equal(normalizeScannedBarcode('3017620422003', 'upc_a'), null);
    const once = normalizeScannedBarcode('3017620422003', 'ean_13');
    assert.equal(normalizeScannedBarcode(once ?? ''), once);
    assert.equal(krogerProductIds(once ?? '')[0], '3017620422003');
  });

  it('stores the 8 digits printed on a UPC-E, including an expanded camera value', () => {
    const cases: { body: string; compressed: string }[] = [
      { body: '01200000345', compressed: '123450' },
      { body: '01230000045', compressed: '123453' },
      { body: '01234000005', compressed: '123454' },
      { body: '01234500006', compressed: '123456' },
      { body: '11234500006', compressed: '123456' },
    ];
    for (const entry of cases) {
      const upc12 = upcWithCheck(entry.body);
      const printed = `${entry.body[0]}${entry.compressed}${upc12[11]}`;
      assert.equal(expandUpcE(printed), upc12);
      assert.equal(normalizeScannedBarcode(printed, 'upc_e'), printed);
      assert.equal(normalizeScannedBarcode(upc12, 'upc_e'), printed);
      assert.equal(normalizeScannedBarcode(`0${upc12}`, 'upc_e'), printed);
      assert.equal(normalizeScannedBarcode(`0${upc12}`, 'org.gs1.UPC-E'), printed);
      assert.equal(normalizeScannedBarcode(upc12, 'upc_a'), upc12);
      assert.equal(normalizeScannedBarcode(`0${upc12}`, 'ean_13'), upc12);
    }

    assert.equal(normalizeScannedBarcode('0012345000065', 'upc_e'), '01234565');
    const printed = normalizeScannedBarcode('0012345000065', 'upc_e');
    assert.equal(normalizeScannedBarcode(printed ?? ''), printed);
    assert.equal(krogerProductIds(printed ?? '')[0], krogerProductIds('01234565')[0]);
    assert.equal(krogerProductIds(printed ?? '')[0], '0001234500006');
  });

  it('keeps an EAN-8 and rejects a read that fails the check digit', () => {
    const ean8 = upcWithCheck('5512345');
    assert.equal(isValidGtin(ean8), true);
    assert.equal(normalizeScannedBarcode(ean8, 'ean_8'), ean8);
    assert.equal(normalizeScannedBarcode(ean8, 'ean8'), ean8);
    assert.equal(normalizeScannedBarcode(ean8), ean8);
    assert.equal(normalizeScannedBarcode(`${ean8}12`, 'ean_8'), ean8);

    assert.equal(normalizeScannedBarcode('0011110417009', 'ean_13'), null);
    assert.equal(normalizeScannedBarcode('011110417009', 'upc_a'), null);
    assert.equal(normalizeScannedBarcode('01111041700905', 'upc_a'), null);
    assert.equal(normalizeScannedBarcode('01111041700', 'upc_a'), null);
    assert.equal(normalizeScannedBarcode('1234567'), null);
    assert.equal(normalizeScannedBarcode('123456789012345'), null);
    assert.equal(normalizeScannedBarcode('01234567'), null);
    assert.equal(normalizeScannedBarcode('not-a-barcode'), null);
    assert.equal(normalizeScannedBarcode(''), null);
  });

  it('ignores Code 128 and Code 39, which are not the food UPC', () => {
    for (const format of ['code_128', 'code128', 'code_39', 'code39', 'org.iso.Code39', 'qr_code']) {
      assert.equal(normalizeScannedBarcode('011110417008', format), null);
      assert.equal(normalizeScannedBarcode('3017620422003', format), null);
    }
  });

  it('leaves typed barcodes and stored 13-digit Kroger ids alone', () => {
    assert.equal(normalizeBarcode('011110417008'), '011110417008');
    assert.equal(normalizeBarcode('0011110417008'), '0011110417008');
    assert.equal(normalizeBarcode('3017620422003'), '3017620422003');
    assert.equal(normalizeBarcode('0001111012883'), '0001111012883');
    assert.equal(normalizeBarcode('0001111041700'), '0001111041700');

    assert.equal(isValidGtin('0001111012883'), true);
    assert.equal(isValidGtin('0001111041700'), false);
    assert.deepEqual(krogerProductIds('0001111012883'), ['0001111012883', '0000111101288']);
    assert.equal(krogerProductIds('0001111012883')[0], '0001111012883');
    assert.deepEqual(krogerProductIds('0001111041700'), ['0001111041700']);
    assert.equal(krogerProductIds('01234565')[0], '0001234500006');
  });
});
