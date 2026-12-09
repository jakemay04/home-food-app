import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { parseSharePayload, unpricedLabel, type SharePayload } from '../restock';
import { supabase } from '../lib/supabase';
import { colors, radius, space, type as textType } from '../theme';

const SHARE_STORAGE_PREFIX = 'smart-pantry-share:';

export function SharedRestockList({ token, onClose }: { token: string; onClose: () => void }) {
  const [payload, setPayload] = useState<SharePayload | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError('');
      const cached = readCachedShare(token);
      if (cached) {
        if (!cancelled) {
          setPayload(cached);
          setLoading(false);
        }
        return;
      }

      const { data, error: rpcError } = await supabase.rpc('get_restock_share', { share_token: token });
      if (cancelled) return;
      if (rpcError) {
        setError(rpcError.message || 'This list link could not be loaded.');
        setLoading(false);
        return;
      }
      const parsed = parseSharePayload(data);
      if (!parsed) {
        setError('This list link is not available.');
        setLoading(false);
        return;
      }
      setPayload(parsed);
      setLoading(false);
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <ScrollView contentContainerStyle={styles.content} style={styles.page}>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.back}>
        <Text style={styles.backLabel}>Back</Text>
      </Pressable>
      {loading ? <ActivityIndicator color={colors.primary} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {payload ? <ShareBody payload={payload} /> : null}
    </ScrollView>
  );
}

function ShareBody({ payload }: { payload: SharePayload }) {
  const missed = unpricedLabel(payload.unpricedCount);
  return (
    <View>
      <Text style={styles.eyebrow}>RESTOCK LIST</Text>
      <Text style={styles.title}>{payload.title}</Text>
      <Text style={styles.note}>{payload.note}</Text>
      <Text style={styles.note}>{payload.requirements}</Text>
      <View style={styles.total} testID="shared-list-total">
        <Text style={styles.totalLabel}>List total</Text>
        <Text style={styles.totalValue}>{payload.totalLabel}</Text>
        {missed ? <Text style={styles.muted}>{missed}</Text> : null}
      </View>
      {payload.items.map((item) => {
        const amount = item.unit ? `${item.quantity} ${item.unit}` : String(item.quantity);
        return (
          <View key={`${item.name}-${item.href}`} style={styles.item}>
            <Text style={styles.itemName}>{item.name}</Text>
            <Text style={styles.muted}>{amount}</Text>
            <Text style={styles.price}>{item.priceLabel ?? 'No price'}</Text>
            {item.dealLabel ? <Text style={styles.deal}>{item.dealLabel}</Text> : null}
            <Pressable accessibilityRole="link" onPress={() => openExternal(item.href)}>
              <Text style={styles.link}>{item.linkLabel}</Text>
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

function readCachedShare(token: string): SharePayload | null {
  if (process.env.EXPO_PUBLIC_RESTOCK_PREVIEW !== '1' || typeof sessionStorage === 'undefined') return null;
  const raw = sessionStorage.getItem(`${SHARE_STORAGE_PREFIX}${token}`);
  if (!raw) return null;
  try {
    return parseSharePayload(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function rememberShare(token: string, payload: SharePayload): void {
  if (process.env.EXPO_PUBLIC_RESTOCK_PREVIEW !== '1' || typeof sessionStorage === 'undefined') return;
  sessionStorage.setItem(`${SHARE_STORAGE_PREFIX}${token}`, JSON.stringify(payload));
}

function openExternal(url: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  void Linking.openURL(url);
}

const styles = StyleSheet.create({
  page: { flex: 1, width: '100%' },
  content: { padding: space.page, paddingBottom: space.section },
  back: { alignSelf: 'flex-start', justifyContent: 'center', marginBottom: space.md, minHeight: 44 },
  backLabel: { ...textType.labelLg, color: colors.primary },
  eyebrow: { ...textType.labelMd, color: colors.onSurfaceVariant },
  title: { ...textType.displayLgMobile, color: colors.onSurface, marginTop: 6 },
  note: { ...textType.bodyMd, color: colors.onSurfaceVariant, marginTop: 10 },
  total: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: space.lg,
    padding: space.lg,
  },
  totalLabel: { ...textType.labelMd, color: colors.onSurfaceVariant },
  totalValue: { ...textType.displayLgMobile, color: colors.onSurface, marginTop: 4 },
  muted: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 4 },
  item: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginTop: space.sm,
    padding: space.lg,
  },
  itemName: { ...textType.titleMd, color: colors.onSurface },
  price: { ...textType.monoMd, color: colors.primary, marginTop: 6 },
  deal: { ...textType.bodySm, color: colors.secondary, marginTop: 4 },
  link: { ...textType.labelMd, color: colors.primary, marginTop: 8 },
  error: { ...textType.bodyLg, color: colors.error, marginTop: 12 },
});
