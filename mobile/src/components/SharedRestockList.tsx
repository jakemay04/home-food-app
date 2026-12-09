import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { parseSharePayload, unpricedLabel, type SharePayload } from '../restock';
import { supabase } from '../lib/supabase';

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
      {loading ? <ActivityIndicator color="#2f6b4f" /> : null}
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
  page: { alignSelf: 'center', flex: 1, maxWidth: 560, width: '100%' },
  content: { padding: 20, paddingBottom: 40 },
  back: { alignSelf: 'flex-start', marginBottom: 12, minHeight: 44, justifyContent: 'center' },
  backLabel: { color: '#2f6b4f', fontSize: 16, fontWeight: '700' },
  eyebrow: { color: '#52735e', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 },
  title: { color: '#183b2c', fontSize: 28, fontWeight: '700', marginTop: 6 },
  note: { color: '#5f6d64', fontSize: 14, lineHeight: 20, marginTop: 10 },
  total: { backgroundColor: '#fff', borderRadius: 14, marginTop: 16, padding: 14 },
  totalLabel: { color: '#52735e', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  totalValue: { color: '#183b2c', fontSize: 26, fontWeight: '700', marginTop: 4 },
  muted: { color: '#68746c', fontSize: 14, lineHeight: 20, marginTop: 4 },
  item: { backgroundColor: '#fff', borderRadius: 14, marginTop: 10, padding: 14 },
  itemName: { color: '#183b2c', fontSize: 16, fontWeight: '700' },
  price: { color: '#183b2c', fontSize: 16, fontWeight: '700', marginTop: 6 },
  deal: { color: '#a3483d', fontSize: 14, fontWeight: '700', marginTop: 4 },
  link: { color: '#2f6b4f', fontSize: 14, fontWeight: '700', marginTop: 8 },
  error: { color: '#a3483d', fontSize: 15, lineHeight: 21, marginTop: 12 },
});
