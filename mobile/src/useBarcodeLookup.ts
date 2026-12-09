import { useCallback, useEffect, useRef, useState } from 'react';
import { normalizeBarcode, normalizeZip } from '../../shared/prices/barcode';
import { fetchOpenFoodFacts } from '../../shared/prices/openFoodFacts';
import type { CatalogProduct, RetailerOffer } from '../../shared/prices/types';
import { fetchPriceLookup, peekPriceLookup, type PriceLookupState } from './priceClient';

type StoredLookup = {
  barcode: string;
  state: PriceLookupState;
  product: CatalogProduct | null;
};

export function useBarcodeLookup(
  barcode: string,
  zip: string,
  onProduct?: (product: CatalogProduct, barcode: string, offers?: RetailerOffer[]) => void,
  options?: { immediate?: boolean; previewProduct?: boolean },
) {
  const code = normalizeBarcode(barcode);
  const normalizedZip = normalizeZip(zip) ?? '';
  const immediate = options?.immediate ?? false;
  const previewProduct = options?.previewProduct ?? !immediate;
  const [stored, setStored] = useState<StoredLookup | null>(null);
  const [manualError, setManualError] = useState<{ barcode: string; message: string } | null>(null);
  const onProductRef = useRef(onProduct);
  const request = useRef(0);

  useEffect(() => {
    onProductRef.current = onProduct;
  }, [onProduct]);

  const run = useCallback(
    async (nextCode: string) => {
      const id = ++request.current;
      setStored((current) =>
        current?.barcode === nextCode && current.state.status === 'ready'
          ? current
          : { barcode: nextCode, state: { status: 'loading' }, product: current?.barcode === nextCode ? current.product : null },
      );
      if (previewProduct) {
        void fetchOpenFoodFacts(nextCode)
          .then((found) => {
            if (id !== request.current || !found.found) return;
            setStored((current) =>
              current?.barcode === nextCode ? { ...current, product: found } : { barcode: nextCode, state: { status: 'loading' }, product: found },
            );
            onProductRef.current?.(found, nextCode);
          })
          .catch(() => undefined);
      }
      const next = await fetchPriceLookup(nextCode, normalizedZip);
      if (id !== request.current) return;
      setStored({
        barcode: nextCode,
        state: next,
        product: next.status === 'ready' ? next.result.product : null,
      });
      if (next.status === 'ready') {
        onProductRef.current?.(next.result.product, nextCode, next.result.retailers);
      }
    },
    [normalizedZip, previewProduct],
  );

  useEffect(() => {
    if (!code) return undefined;
    const timer = setTimeout(() => {
      void run(code);
    }, immediate ? 0 : 400);
    return () => clearTimeout(timer);
  }, [code, immediate, run]);

  const lookupCode = useCallback(
    (nextCode: string) => {
      const normalized = normalizeBarcode(nextCode);
      if (!normalized) {
        setManualError({ barcode: nextCode, message: 'Enter an 8 to 14 digit barcode.' });
        return;
      }
      setManualError(null);
      void run(normalized);
    },
    [run],
  );

  const peeked = code ? peekPriceLookup(code, normalizedZip) : null;
  const matches = Boolean(code && stored?.barcode === code);
  const state: PriceLookupState =
    manualError && manualError.barcode === barcode && !code
      ? { status: 'error', message: manualError.message }
      : !code
        ? { status: 'idle' }
        : matches && stored
          ? stored.state
          : peeked ?? { status: 'loading' };
  const product = !code ? null : matches && stored ? stored.product : peeked?.status === 'ready' ? peeked.result.product : null;

  return { state, product, lookupCode };
}
