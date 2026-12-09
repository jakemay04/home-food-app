import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  beginKrogerSignIn,
  disconnectKroger,
  krogerStatus,
  type KrogerNotice,
  type KrogerStatus,
} from '../krogerClient';
import { normalizeLowStockDefault, writeDefaultLowStock } from '../preferences';
import { colors, radius, space, type } from '../theme';
import { Icon } from './Icon';
import { PrimaryButton, QuietButton, ui } from './ui';

export function SettingsScreen({
  email,
  zip,
  defaultLowStock,
  onZipChange,
  onDefaultLowStockChange,
  onOpenShopping,
  onSignOut,
  krogerNotice,
  refreshKey,
}: {
  email: string;
  zip: string;
  defaultLowStock: string;
  onZipChange: (value: string) => void;
  onDefaultLowStockChange: (value: string) => void;
  onOpenShopping: () => void;
  onSignOut: () => void;
  krogerNotice: KrogerNotice;
  refreshKey: number;
}) {
  const [status, setStatus] = useState<KrogerStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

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

  async function disconnect() {
    setBusy(true);
    setError('');
    setConfirmDisconnect(false);
    try {
      await disconnectKroger();
      setStatus(await krogerStatus());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kroger could not be disconnected.');
    } finally {
      setBusy(false);
    }
  }

  function stepLowStock(delta: number) {
    const current = Number(defaultLowStock);
    const base = Number.isFinite(current) ? current : 1;
    const next = Math.max(0, Math.round((base + delta) * 100) / 100);
    const text = String(next);
    if (!normalizeLowStockDefault(text)) return;
    onDefaultLowStockChange(text);
    void writeDefaultLowStock(text);
  }

  const connected = Boolean(status?.connected && status.configured);
  const initial = (email.trim().charAt(0) || 'S').toUpperCase();

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" style={styles.page}>
      {email ? null : (
        <Text style={styles.previewNote}>
          Sample preview, not your account. The ZIP here is only for this preview. Nothing is saved to a pantry.
        </Text>
      )}
      <View style={ui.card}>
        <View style={styles.identity}>
          <View style={styles.avatar}>
            <Text style={styles.avatarLabel}>{initial}</Text>
          </View>
          <View style={styles.identityText}>
            <Text numberOfLines={1} style={styles.email}>
              {email || 'Sample preview'}
            </Text>
            <Text style={styles.muted}>{email ? 'Signed in' : 'Not your account'}</Text>
          </View>
          <Text style={[styles.pill, connected ? styles.pillOk : styles.pillIdle]}>
            {status == null ? '…' : connected ? 'Connected' : status.configured ? 'Not connected' : 'Not set up'}
          </Text>
        </View>
        <Text style={ui.fieldLabel}>Prices near</Text>
        <Text style={styles.muted}>
          Kroger picks a nearby store from this ZIP. It is saved on this phone. Store names come back with a live price, not from a saved list.
        </Text>
        <TextInput
          accessibilityLabel="ZIP code for Kroger"
          keyboardType="number-pad"
          maxLength={5}
          onChangeText={onZipChange}
          placeholder="ZIP code"
          placeholderTextColor={colors.outline}
          style={ui.input}
          value={zip}
        />
      </View>

      <Text style={styles.section}>Kroger</Text>
      <View style={ui.card}>
        {krogerNotice ? (
          <Text accessibilityRole="alert" style={krogerNotice.ok ? styles.muted : ui.error}>
            {krogerNotice.text}
          </Text>
        ) : null}
        {status?.message && !status.configured ? (
          <Text accessibilityRole="alert" style={ui.error}>
            {status.message}
          </Text>
        ) : null}
        {error ? (
          <Text accessibilityRole="alert" style={ui.error}>
            {error}
          </Text>
        ) : null}
        {status == null ? <ActivityIndicator color={colors.primary} /> : null}
        <Text style={styles.rowTitle}>Carts are sent for pickup</Text>
        <Text style={styles.muted}>
          Sign in with your Kroger account to add a shopping list to your cart on kroger.com. Delivery is not offered. The shareable list still works without signing in.
        </Text>
        {connected ? (
          <Text style={styles.connected}>Kroger account connected.</Text>
        ) : status == null ? null : (
          <PrimaryButton
            disabled={busy || !status.configured}
            label={busy ? 'Opening Kroger…' : 'Sign in to Kroger'}
            onPress={() => void connect()}
          />
        )}
      </View>

      <Text style={styles.section}>Pantry defaults</Text>
      <View style={ui.card}>
        <View style={styles.split}>
          <View style={styles.splitText}>
            <Text style={styles.rowTitle}>Default low-stock alert</Text>
            <Text style={styles.muted}>New items start at this number. Blank on an item still means 1.</Text>
          </View>
          <View accessibilityLabel="Default low-stock threshold" style={styles.stepper}>
            <Pressable
              accessibilityLabel="Decrease default low-stock alert"
              accessibilityRole="button"
              onPress={() => stepLowStock(-1)}
              style={styles.step}
            >
              <Icon color={colors.onSurface} name="remove" size={18} />
            </Pressable>
            <Text style={styles.stepValue}>{defaultLowStock}</Text>
            <Pressable
              accessibilityLabel="Increase default low-stock alert"
              accessibilityRole="button"
              onPress={() => stepLowStock(1)}
              style={[styles.step, styles.stepPlus]}
            >
              <Icon color={colors.onPrimary} name="add" size={18} />
            </Pressable>
          </View>
        </View>
        <View style={styles.budgetRow}>
          <View style={styles.splitText}>
            <Text style={styles.rowTitle}>Monthly grocery budget</Text>
            <Text style={styles.muted}>Counted on Shopping from carts you mark as bought.</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onOpenShopping} style={styles.linkHit}>
            <Text style={styles.link}>Open</Text>
          </Pressable>
        </View>
      </View>

      {connected ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => setConfirmDisconnect(true)}
          style={({ pressed }) => [styles.disconnect, pressed && ui.pressed, busy && ui.disabled]}
        >
          <Icon color={colors.onErrorContainer} name="link_off" size={20} />
          <Text style={styles.disconnectLabel}>Disconnect Kroger account</Text>
        </Pressable>
      ) : null}

      {email ? <QuietButton label="Sign out" onPress={onSignOut} /> : null}

      <Modal animationType="fade" onRequestClose={() => setConfirmDisconnect(false)} transparent visible={confirmDisconnect}>
        <View style={styles.backdrop}>
          <View style={styles.dialog}>
            <Text style={styles.dialogTitle}>Disconnect Kroger?</Text>
            <Text style={styles.muted}>
              Sending items to your Kroger cart pauses until you sign in again. Price lookups keep using the app price key.
            </Text>
            <View style={styles.dialogActions}>
              <Pressable accessibilityRole="button" onPress={() => setConfirmDisconnect(false)} style={styles.dialogCancel}>
                <Text style={styles.dialogCancelLabel}>Cancel</Text>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void disconnect()} style={styles.dialogDanger}>
                <Text style={styles.dialogDangerLabel}>Disconnect</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, overflow: 'hidden' },
  previewNote: {
    ...type.bodySm,
    backgroundColor: colors.surfaceVariant,
    borderRadius: radius.card,
    color: colors.onSurfaceVariant,
    marginBottom: space.md,
    padding: space.md,
  },
  content: { padding: space.page, paddingBottom: space.section },
  identity: { alignItems: 'center', flexDirection: 'row', gap: space.md, marginBottom: space.md },
  avatar: {
    alignItems: 'center',
    backgroundColor: colors.primaryContainer,
    borderRadius: radius.full,
    height: 48,
    justifyContent: 'center',
    width: 48,
  },
  avatarLabel: { ...type.titleLg, color: colors.onPrimaryContainer },
  identityText: { flex: 1, minWidth: 0 },
  email: { ...type.titleMd, color: colors.onSurface },
  muted: { ...type.bodySm, color: colors.onSurfaceVariant, marginBottom: 8 },
  pill: {
    ...type.labelSm,
    borderRadius: radius.full,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  pillOk: { backgroundColor: colors.surfaceVariant, color: colors.onSurfaceVariant },
  pillIdle: { backgroundColor: colors.errorContainer, color: colors.onErrorContainer },
  section: { ...type.titleLg, color: colors.onSurface, marginBottom: space.sm, marginTop: space.sm },
  rowTitle: { ...type.titleMd, color: colors.onSurface },
  connected: { ...type.titleMd, color: colors.onSurface, marginTop: 4 },
  split: { alignItems: 'center', flexDirection: 'row', gap: space.md, marginBottom: space.lg },
  splitText: { flex: 1, minWidth: 0 },
  stepper: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.full,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    padding: 4,
  },
  step: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.full,
    borderWidth: 1,
    height: 32,
    justifyContent: 'center',
    width: 32,
  },
  stepPlus: { backgroundColor: colors.primary, borderColor: colors.primary },
  stepValue: { ...type.monoMd, color: colors.onSurface, minWidth: 28, textAlign: 'center' },
  budgetRow: { alignItems: 'center', borderTopColor: colors.outlineVariant, borderTopWidth: 1, flexDirection: 'row', gap: space.md, paddingTop: space.md },
  linkHit: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  link: { ...type.labelLg, color: colors.primary },
  disconnect: {
    alignItems: 'center',
    backgroundColor: colors.errorContainer,
    borderRadius: radius.control,
    flexDirection: 'row',
    gap: space.sm,
    justifyContent: 'center',
    marginTop: space.sm,
    minHeight: 48,
    paddingHorizontal: 16,
  },
  disconnectLabel: { ...type.labelLg, color: colors.onErrorContainer },
  backdrop: {
    alignItems: 'center',
    backgroundColor: 'rgba(49, 48, 45, 0.5)',
    flex: 1,
    justifyContent: 'center',
    padding: space.lg,
  },
  dialog: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.lg,
    borderWidth: 1,
    maxWidth: 360,
    padding: space.lg,
    width: '100%',
  },
  dialogTitle: { ...type.titleLg, color: colors.onSurface, marginBottom: space.sm },
  dialogActions: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end', marginTop: space.sm },
  dialogCancel: {
    backgroundColor: colors.surfaceContainerLow,
    borderRadius: radius.control,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  dialogCancelLabel: { ...type.labelLg, color: colors.onSurface },
  dialogDanger: {
    backgroundColor: colors.error,
    borderRadius: radius.control,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  dialogDangerLabel: { ...type.labelLg, color: colors.onError },
});
