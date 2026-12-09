import { useState } from 'react';
import { ActivityIndicator, Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, type as textType } from '../theme';
import {
  formatPriceLabel,
  formatRegularLabel,
  productTitle,
  retailerName,
  savingsLabel,
  summaryPart,
} from '../../../shared/prices/format';
import type { CatalogProduct, RetailerOffer } from '../../../shared/prices/types';
import type { PriceLookupState } from '../priceClient';
import { useBarcodeLookup, useNamePriceLookup } from '../useBarcodeLookup';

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
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.muted}>Checking the Kroger price…</Text>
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

  return (
    <View style={styles.stack}>
      {sample ? (
        <Text accessibilityRole="alert" style={styles.banner}>
          {result.notice ?? 'Sample price. This is not a live Kroger price.'}
        </Text>
      ) : null}
      {result.retailers.map((offer) => (
        <OfferCard key={offer.retailer} offer={offer} />
      ))}
      <Text style={styles.footnote}>
        Prices checked {new Date(result.fetchedAt).toLocaleString()}
        {result.cached ? ' · saved lookup' : ''}
      </Text>
    </View>
  );
}

function OfferCard({ offer }: { offer: RetailerOffer }) {
  const price = formatPriceLabel(offer);
  const regular = formatRegularLabel(offer);
  const savings = savingsLabel(offer);
  const modeLabel = offer.mode === 'sample' ? 'Sample' : offer.mode === 'live' ? 'Live' : 'Unavailable';
  const productUrl = offer.mode === 'live' ? offer.productUrl : null;

  return (
    <View
      accessibilityLabel={price ? `${retailerName(offer.retailer)} ${modeLabel} ${price}` : `${retailerName(offer.retailer)} ${modeLabel}`}
      style={[styles.card, modeStyle(offer.mode)]}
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
      {offer.mode === 'live' ? (
        <Text style={styles.footnote}>Price for this store. Kroger does not confirm it is on the shelf.</Text>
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

export function ItemPrices({
  barcode,
  name,
  zip,
}: {
  barcode?: string | null;
  name?: string | null;
  zip: string;
}) {
  const coded = barcode && /^\d{8,14}$/.test(barcode) ? barcode : '';
  if (coded) return <BarcodePrices barcode={coded} zip={zip} />;
  if (name && name.trim().length >= 3) return <NamePrices name={name} zip={zip} />;
  return null;
}

function BarcodePrices({ barcode, zip }: { barcode: string; zip: string }) {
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

function NamePrices({ name, zip }: { name: string; zip: string }) {
  const [open, setOpen] = useState(false);
  const { state, lookup } = useNamePriceLookup(name, zip);
  const offer = state.status === 'ready' ? state.result.retailers[0] : null;
  const priced = offer?.mode === 'live' || offer?.mode === 'sample';
  if (state.status === 'idle' || state.status === 'error') return null;
  if (state.status === 'ready' && !priced) return null;

  return (
    <View style={styles.itemPrices}>
      <PriceSummary state={state} />
      {priced ? (
        <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setOpen((value) => !value)}>
          <Text style={styles.link}>{open ? 'Hide price details' : 'Price details'}</Text>
        </Pressable>
      ) : null}
      {open ? <PriceCompare onRetry={lookup} state={state} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 10, marginBottom: 12 },
  loadingRow: { alignItems: 'center', flexDirection: 'row', gap: 10, marginBottom: 12 },
  banner: {
    ...textType.bodySm,
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.accent,
    borderRadius: radius.card,
    borderWidth: 1,
    color: colors.onSecondaryContainer,
    padding: 12,
  },
  card: { borderRadius: radius.card, borderWidth: 1, padding: 12 },
  sampleCard: { backgroundColor: colors.surfaceContainerLow, borderColor: colors.accent },
  liveCard: { backgroundColor: colors.surfaceVariant, borderColor: colors.outlineVariant },
  unavailableCard: { backgroundColor: colors.surfaceContainer, borderColor: colors.outlineVariant },
  cardTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  retailer: { ...textType.titleMd, color: colors.onSurface },
  badge: {
    ...textType.labelSm,
    backgroundColor: colors.surfaceContainerLowest,
    borderRadius: radius.full,
    color: colors.onSurface,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sampleBadge: { backgroundColor: colors.secondaryContainer, color: colors.onSecondaryContainer },
  store: { ...textType.monoSm, color: colors.primary, marginTop: 4 },
  priceRow: { alignItems: 'baseline', flexDirection: 'row', gap: 8, marginTop: 8 },
  price: { ...textType.monoMd, color: colors.primary, fontSize: 18, lineHeight: 24 },
  was: { ...textType.monoSm, color: colors.outline, textDecorationLine: 'line-through' },
  deal: { ...textType.bodySm, color: colors.secondary, marginTop: 4 },
  savings: { ...textType.bodySm, color: colors.primary, marginTop: 2 },
  message: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 6 },
  footnote: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 6 },
  link: { ...textType.labelMd, color: colors.primary, marginTop: 8 },
  error: { ...textType.bodyMd, color: colors.error },
  errorBox: { marginBottom: 12 },
  muted: { ...textType.bodyMd, color: colors.onSurfaceVariant, marginBottom: 8 },
  summary: { ...textType.monoSm, color: colors.primary, marginTop: 4 },
  sampleNote: { ...textType.bodySm, color: colors.onSecondaryContainer, marginTop: 4 },
  match: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 12,
    marginBottom: 12,
    padding: 10,
  },
  matchBody: { flex: 1 },
  thumb: { borderRadius: radius.sm, height: 56, width: 56 },
  eyebrow: { ...textType.labelSm, color: colors.primary },
  matchName: { ...textType.titleMd, color: colors.onSurface, marginTop: 2 },
  itemPrices: { marginTop: 4 },
});
