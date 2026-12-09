import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, radius, type as textType } from '../theme';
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
import { PrimaryButton, QuietButton } from './ui';

export function KrogerCartPanel({
  items,
  invalid,
  refreshKey,
  notice,
  totalText,
  onAdded,
}: {
  items: KrogerCartLine[];
  invalid: boolean;
  refreshKey: number;
  notice: KrogerNotice;
  totalText?: string | null;
  onAdded?: () => Promise<void> | void;
}) {
  const [status, setStatus] = useState<KrogerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<KrogerAddResult | null>(null);
  const [readyOpen, setReadyOpen] = useState(false);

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
      const next = await sendKrogerCart(items);
      setResult(next);
      if (next.added.length > 0) {
        await onAdded?.();
        setReadyOpen(true);
      }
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
    <View testID="kroger-cart-panel">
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
      {status == null ? <ActivityIndicator color={colors.primary} /> : null}
      {connected ? (
        <>
          <Text style={styles.connected}>Kroger account connected.</Text>
          <PrimaryButton
            disabled={busy || invalid || items.length === 0}
            label={busy ? 'Sending…' : totalText ? `Create Kroger cart · ${totalText}` : 'Create Kroger cart'}
            onPress={() => void send()}
            testID="kroger-send-button"
          />
          <QuietButton disabled={busy} label="Disconnect Kroger" onPress={() => void disconnect()} tone="error" />
        </>
      ) : status == null ? null : (
        <PrimaryButton
          disabled={busy || !status.configured}
          label={busy ? 'Opening Kroger…' : 'Sign in to Kroger'}
          onPress={() => void connect()}
          testID="kroger-connect-button"
        />
      )}
      {result && result.added.length === 0 ? <CartResult result={result} /> : null}
      {result && result.skipped.length > 0 && result.added.length > 0 ? (
        <View style={styles.result}>
          <Text style={styles.resultTitle}>Not added</Text>
          {result.skipped.map((item, index) => (
            <Text key={`${item.name}-${index}`} style={styles.error}>
              {item.name}: {item.reason}
            </Text>
          ))}
        </View>
      ) : null}
      <Modal animationType="fade" onRequestClose={() => setReadyOpen(false)} transparent visible={readyOpen && result != null}>
        <View style={styles.backdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Kroger cart ready</Text>
            <Text style={styles.hint}>Added for pickup. Review it on kroger.com.</Text>
            <View style={styles.summary}>
              <View style={styles.summaryRow}>
                <Text style={styles.hint}>Items added</Text>
                <Text style={styles.mono}>{result?.added.length ?? 0}</Text>
              </View>
              {totalText ? (
                <View style={styles.summaryRow}>
                  <Text style={styles.hint}>Estimated total</Text>
                  <Text style={styles.mono}>{totalText}</Text>
                </View>
              ) : null}
            </View>
            {result ? (
              <PrimaryButton
                disabled={!isKrogerCartUrl(result.cartUrl)}
                label="Open Kroger cart"
                onPress={() => openCart(result.cartUrl)}
                testID="kroger-open-cart"
              />
            ) : null}
            <Pressable accessibilityRole="button" onPress={() => setReadyOpen(false)} style={styles.done}>
              <Text style={styles.doneLabel}>Done</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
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

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: 16,
    padding: 16,
  },
  sectionTitle: { ...textType.titleLg, color: colors.onSurface, marginBottom: 8 },
  hint: { ...textType.bodyMd, color: colors.onSurfaceVariant, marginBottom: 8 },
  error: { ...textType.bodyMd, color: colors.error, marginBottom: 8 },
  connected: { ...textType.titleMd, color: colors.onSurface, marginBottom: 10 },
  result: { marginTop: 14 },
  resultTitle: { ...textType.titleMd, color: colors.onSurface, marginBottom: 6, marginTop: 8 },
  resultRow: { marginBottom: 8 },
  itemName: { ...textType.titleMd, color: colors.onSurface },
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(49, 48, 45, 0.5)',
    flex: 1,
    justifyContent: 'center',
    padding: 16,
  },
  dialog: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.lg,
    borderWidth: 1,
    maxWidth: 360,
    padding: 16,
    width: '100%',
  },
  dialogTitle: { ...textType.titleLg, color: colors.onSurface, marginBottom: 4 },
  summary: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: 12,
    padding: 12,
  },
  summaryRow: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  mono: { ...textType.monoMd, color: colors.primary },
  done: { alignItems: 'center', marginTop: 8, minHeight: 44, justifyContent: 'center' },
  doneLabel: { ...textType.labelLg, color: colors.primary },
});
