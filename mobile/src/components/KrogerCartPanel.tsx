import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { isKrogerCartUrl } from '../../../shared/prices/krogerCart.ts';
import {
  beginKrogerSignIn,
  disconnectKroger,
  krogerStatus,
  sendKrogerCart,
  type KrogerAddResult,
  type KrogerCartLine,
  type KrogerNotice,
  type KrogerStatus,
} from '../krogerClient';

export function KrogerCartPanel({
  items,
  invalid,
  refreshKey,
  notice,
}: {
  items: KrogerCartLine[];
  invalid: boolean;
  refreshKey: number;
  notice: KrogerNotice;
}) {
  const [status, setStatus] = useState<KrogerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<KrogerAddResult | null>(null);

  useEffect(() => {
    let cancelled = false;
    krogerStatus().then((next) => {
      if (!cancelled) setStatus(next);
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  async function connect() {
    setBusy(true);
    setError('');
    const message = await beginKrogerSignIn();
    if (message) {
      setError(message);
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError('');
    try {
      setResult(await sendKrogerCart(items));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'The cart could not be sent.';
      setError(message);
      if (/sign in to kroger/i.test(message)) setStatus(await krogerStatus());
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    setError('');
    setResult(null);
    try {
      await disconnectKroger();
      setStatus(await krogerStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kroger could not be disconnected.');
    } finally {
      setBusy(false);
    }
  }

  const connected = Boolean(status?.connected && status.configured);
  const setup = status && !status.configured ? status.message : null;

  return (
    <View style={styles.card} testID="kroger-cart-panel">
      <Text style={styles.sectionTitle}>Kroger cart</Text>
      <Text style={styles.hint}>
        Sign in with your Kroger account to add these items to your cart on kroger.com for pickup. Kroger counts whole packages: 1.5 is sent as 2, and any amount under 1 is sent as 1. The list link below still works if you do not sign in.
      </Text>
      {notice ? (
        <Text accessibilityRole="alert" style={notice.ok ? styles.hint : styles.error}>
          {notice.text}
        </Text>
      ) : null}
      {setup ? (
        <Text accessibilityRole="alert" style={styles.error} testID="kroger-setup">
          {setup}
        </Text>
      ) : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {status == null ? <ActivityIndicator color="#2f6b4f" /> : null}
      {connected ? (
        <>
          <Text style={styles.connected}>Kroger account connected.</Text>
          <PrimaryButton
            disabled={busy || invalid || items.length === 0}
            label={busy ? 'Sending…' : 'Send to my Kroger cart'}
            onPress={() => void send()}
            testID="kroger-send-button"
          />
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void disconnect()} style={styles.textButton}>
            <Text style={styles.textButtonLabel}>Disconnect Kroger</Text>
          </Pressable>
        </>
      ) : status == null ? null : (
        <PrimaryButton
          disabled={busy || !status.configured}
          label={busy ? 'Opening Kroger…' : 'Sign in to Kroger'}
          onPress={() => void connect()}
          testID="kroger-connect-button"
        />
      )}
      {result ? <CartResult result={result} /> : null}
    </View>
  );
}

function CartResult({ result }: { result: KrogerAddResult }) {
  return (
    <View style={styles.result} testID="kroger-result">
      {result.warning ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {result.warning}
        </Text>
      ) : null}
      <Text style={styles.resultTitle}>Added to your Kroger cart</Text>
      {result.added.length === 0 ? <Text style={styles.hint}>Nothing was added.</Text> : null}
      {result.added.map((item, index) => (
        <View key={`${item.upc}-${item.name}-${index}`} style={styles.resultRow}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.hint}>
            {item.quantity === 1 ? '1 package' : `${item.quantity} packages`}
            {item.upc ? ` · UPC ${item.upc}` : ''}
          </Text>
          {item.note ? <Text style={styles.hint}>{item.note}</Text> : null}
        </View>
      ))}
      <Text style={styles.resultTitle}>Not added</Text>
      {result.skipped.length === 0 ? <Text style={styles.hint}>Every item was added.</Text> : null}
      {result.skipped.map((item, index) => (
        <View key={`${item.name}-${index}`} style={styles.resultRow}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.error}>{item.reason}</Text>
        </View>
      ))}
      <PrimaryButton
        disabled={!isKrogerCartUrl(result.cartUrl)}
        label="Open Kroger cart"
        onPress={() => openCart(result.cartUrl)}
        testID="kroger-open-cart"
      />
      <Text style={styles.hint}>
        Review and check out on kroger.com. This app cannot read the Kroger cart. Sending this list again adds the same items again.
      </Text>
    </View>
  );
}

function openCart(url: string) {
  if (!isKrogerCartUrl(url)) return;
  if (typeof document !== 'undefined') {
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.target = '_blank';
    anchor.rel = 'noopener noreferrer';
    anchor.click();
    return;
  }
  void Linking.openURL(url);
}

function PrimaryButton({
  disabled,
  label,
  onPress,
  testID,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, disabled && styles.disabled]}
      testID={testID}
    >
      <Text style={styles.primaryButtonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: '#e9eee4', borderRadius: 18, marginBottom: 16, padding: 16 },
  sectionTitle: { color: '#183b2c', fontSize: 20, fontWeight: '700', marginBottom: 8 },
  hint: { color: '#5f6d64', fontSize: 14, lineHeight: 20, marginBottom: 8 },
  error: { color: '#a3483d', fontSize: 14, lineHeight: 20, marginBottom: 8 },
  connected: { color: '#183b2c', fontSize: 15, fontWeight: '700', marginBottom: 10 },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#2f6b4f',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 18,
  },
  primaryButtonLabel: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
  textButton: { alignItems: 'center', justifyContent: 'center', marginTop: 12, minHeight: 44 },
  textButtonLabel: { color: '#2f6b4f', fontSize: 15, fontWeight: '700' },
  result: { marginTop: 14 },
  resultTitle: { color: '#183b2c', fontSize: 16, fontWeight: '700', marginBottom: 6, marginTop: 8 },
  resultRow: { marginBottom: 8 },
  itemName: { color: '#183b2c', fontSize: 16, fontWeight: '700' },
});
