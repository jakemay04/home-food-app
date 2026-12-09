import { useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import {
  formatPriceLabel,
  formatRegularLabel,
  lowerPriceRetailer,
  productTitle,
  retailerName,
  savingsLabel,
  summaryPart,
} from '../../../shared/prices/format';
import type { CatalogProduct, RetailerOffer } from '../../../shared/prices/types';
import type { PriceLookupState } from '../priceClient';
import { useBarcodeLookup } from '../useBarcodeLookup';

export function ProductMatch({ product }: { product: CatalogProduct | null }) {
  if (!product) return null;
  if (!product.found) {
    return product.message ? <Text style={styles.muted}>{product.message}</Text> : null;
  }

  return (
    <View accessibilityLiveRegion="polite" style={styles.match}>
      {product.imageUrl ? <Image source={{ uri: product.imageUrl }} style={styles.thumb} /> : null}
      <View style={styles.matchBody}>
        <Text style={styles.eyebrow}>OPEN FOOD FACTS</Text>
        <Text style={styles.matchName}>{productTitle(product)}</Text>
        {product.quantityLabel ? <Text style={styles.muted}>Package size {product.quantityLabel}</Text> : null}
      </View>
    </View>
  );
}

export function PriceSummary({ state }: { state: PriceLookupState }) {
  if (state.status === 'idle' || state.status === 'loading') {
    return <Text style={styles.muted}>Checking prices…</Text>;
  }
  if (state.status === 'error') return <Text style={styles.error}>{state.message}</Text>;

  const sample = state.result.retailers.some((offer) => offer.mode === 'sample');
  return (
    <View>
      {sample ? <Text style={styles.sampleNote}>Sample prices, not live store prices.</Text> : null}
      <Text style={styles.summary}>{state.result.retailers.map((offer) => summaryPart(offer)).join('   ·   ')}</Text>
    </View>
  );
}

export function PriceCompare({
  state,
  onRetry,
}: {
  state: PriceLookupState;
  onRetry?: () => void;
}) {
  if (state.status === 'idle') return null;
  if (state.status === 'loading') {
    return (
      <View style={styles.loadingRow}>
        <ActivityIndicator color="#2f6b4f" />
        <Text style={styles.muted}>Comparing Kroger and Walmart…</Text>
      </View>
    );
  }
  if (state.status === 'error') {
    return (
      <View style={styles.errorBox}>
        <Text accessibilityRole="alert" style={styles.error}>
          {state.message}
        </Text>
        {onRetry ? (
          <Pressable accessibilityRole="button" onPress={onRetry}>
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  const { result } = state;
  const sample = result.retailers.some((offer) => offer.mode === 'sample');
  const lower = lowerPriceRetailer(result.retailers);

  return (
    <View style={styles.stack}>
      {sample ? (
        <Text accessibilityRole="alert" style={styles.banner}>
          {result.notice ?? 'Sample prices. These are not live Kroger or Walmart prices.'}
        </Text>
      ) : null}
      {result.retailers.map((offer) => (
        <OfferCard key={offer.retailer} lower={lower === offer.retailer} offer={offer} />
      ))}
      <Text style={styles.footnote}>
        Prices checked {new Date(result.fetchedAt).toLocaleString()}
        {result.cached ? ' · saved lookup' : ''}
      </Text>
    </View>
  );
}

function OfferCard({ offer, lower }: { offer: RetailerOffer; lower: boolean }) {
  const price = formatPriceLabel(offer);
  const regular = formatRegularLabel(offer);
  const savings = savingsLabel(offer);
  const modeLabel = offer.mode === 'sample' ? 'Sample' : offer.mode === 'live' ? 'Live' : 'Unavailable';
  const productUrl = offer.mode === 'live' ? offer.productUrl : null;

  return (
    <View
      accessibilityLabel={price ? `${retailerName(offer.retailer)} ${modeLabel} ${price}` : `${retailerName(offer.retailer)} ${modeLabel}`}
      style={[styles.card, modeStyle(offer.mode), lower && styles.lowerCard]}
    >
      <View style={styles.cardTop}>
        <Text style={styles.retailer}>{retailerName(offer.retailer)}</Text>
        <Text style={[styles.badge, offer.mode === 'sample' && styles.sampleBadge]}>{modeLabel}</Text>
      </View>
      {offer.storeLabel ? <Text style={styles.store}>{offer.storeLabel}</Text> : null}
      {price ? (
        <View style={styles.priceRow}>
          <Text style={styles.price}>{price}</Text>
          {regular ? <Text style={styles.was}>{regular}</Text> : null}
        </View>
      ) : (
        <Text style={styles.message}>{offer.message ?? 'No price returned.'}</Text>
      )}
      {offer.dealLabel ? <Text style={styles.deal}>{offer.dealLabel}</Text> : null}
      {savings ? <Text style={styles.savings}>{savings}</Text> : null}
      {price && offer.message ? <Text style={styles.message}>{offer.message}</Text> : null}
      {offer.mode === 'live' && offer.productName ? (
        <Text style={styles.store}>
          {offer.productName}
          {offer.size ? ` · ${offer.size}` : ''}
        </Text>
      ) : null}
      {offer.mode === 'live' && offer.availability ? <Text style={styles.store}>{offer.availability}</Text> : null}
      {offer.mode === 'live' && offer.retailer === 'kroger' ? (
        <Text style={styles.footnote}>Price for this store. Kroger does not confirm it is on the shelf.</Text>
      ) : null}
      {lower ? (
        <Text style={styles.lowerLabel}>{offer.mode === 'sample' ? 'Lower sample price' : 'Lower price'}</Text>
      ) : null}
      {productUrl ? (
        <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(productUrl)}>
          <Text style={styles.link}>View at {retailerName(offer.retailer)}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function modeStyle(mode: RetailerOffer['mode']) {
  if (mode === 'sample') return styles.sampleCard;
  if (mode === 'live') return styles.liveCard;
  return styles.unavailableCard;
}

export function ItemPrices({ barcode, zip }: { barcode: string; zip: string }) {
  const [open, setOpen] = useState(false);
  const { state, lookupCode } = useBarcodeLookup(barcode, zip, undefined, {
    immediate: true,
    previewProduct: false,
  });

  return (
    <View style={styles.itemPrices}>
      <PriceSummary state={state} />
      {state.status === 'ready' || state.status === 'error' ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setOpen((value) => !value)}>
          <Text style={styles.link}>{open ? 'Hide price details' : 'Price details'}</Text>
        </Pressable>
      ) : null}
      {open ? <PriceCompare onRetry={() => lookupCode(barcode)} state={state} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10, marginBottom: 12 },
  loadingRow: { alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 12 },
  banner: {
    backgroundColor: '#fff4e5',
    borderColor: '#e2c08a',
    borderRadius: 12,
    borderWidth: 1,
    color: '#7a4e12',
    fontSize: 14,
    fontWeight: '700',
    lineHeight: 20,
    padding: 12,
  },
  card: { borderRadius: 14, borderWidth: 1, padding: 12 },
  sampleCard: { backgroundColor: '#fff8ee', borderColor: '#e2c08a' },
  liveCard: { backgroundColor: '#e7f3ec', borderColor: '#b7d7c4' },
  unavailableCard: { backgroundColor: '#f3f4f1', borderColor: '#d5dbd4' },
  lowerCard: { borderColor: '#2f6b4f', borderWidth: 2 },
  cardTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  retailer: { color: '#183b2c', fontSize: 16, fontWeight: '700' },
  badge: {
    backgroundColor: '#d9ebe1',
    borderRadius: 999,
    color: '#183b2c',
    fontSize: 12,
    fontWeight: '700',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sampleBadge: { backgroundColor: '#f3d7a1', color: '#7a4e12' },
  store: { color: '#5f6d64', fontSize: 13, marginTop: 4 },
  priceRow: { alignItems: 'baseline', flexDirection: 'row', gap: 8, marginTop: 8 },
  price: { color: '#183b2c', fontSize: 22, fontWeight: '700' },
  was: { color: '#7d857e', fontSize: 15, textDecorationLine: 'line-through' },
  deal: { color: '#a3483d', fontSize: 14, fontWeight: '700', marginTop: 4 },
  savings: { color: '#2f6b4f', fontSize: 14, fontWeight: '600', marginTop: 2 },
  message: { color: '#5f4b32', fontSize: 13, lineHeight: 18, marginTop: 6 },
  footnote: { color: '#68746c', fontSize: 12, lineHeight: 17, marginTop: 6 },
  lowerLabel: { color: '#2f6b4f', fontSize: 13, fontWeight: '700', marginTop: 8 },
  link: { color: '#2f6b4f', fontSize: 14, fontWeight: '700', marginTop: 8 },
  error: { color: '#a3483d', fontSize: 14, lineHeight: 20 },
  errorBox: { marginBottom: 12 },
  muted: { color: '#68746c', fontSize: 14, lineHeight: 20, marginBottom: 8 },
  summary: { color: '#183b2c', fontSize: 14, lineHeight: 20, marginTop: 4 },
  sampleNote: { color: '#7a4e12', fontSize: 13, fontWeight: '700', marginTop: 4 },
  match: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
    padding: 10,
  },
  matchBody: { flex: 1 },
  thumb: { borderRadius: 8, height: 56, width: 56 },
  eyebrow: { color: '#52735e', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  matchName: { color: '#183b2c', fontSize: 16, fontWeight: '700', marginTop: 2 },
  itemPrices: { marginTop: 8 },
});
