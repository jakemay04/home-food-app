import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import type { CatalogProduct, RetailerOffer } from '../shared/prices/types';
import { BarcodeEntry } from './src/components/BarcodeEntry';
import { BarcodeScannerModal } from './src/components/BarcodeScannerModal';
import { KitchenTabs } from './src/components/KitchenTabs';
import { PantryItemFields } from './src/components/PantryItemFields';
import { ItemPrices, PriceCompare, ProductMatch } from './src/components/PriceCompare';
import { RestockCarts, RestockPreview } from './src/components/RestockCarts';
import { SharedRestockList } from './src/components/SharedRestockList';
import { useKrogerReturn, type KrogerNotice } from './src/krogerClient';
import { supabase } from './src/lib/supabase';
import { parsePantryItemInput, quantityToInput, storageLocationLabel, suggestPantryFields } from './src/pantryItem';
import { lowStockThreshold, shareTokenFromHash, stockLevel } from './src/restock';
import { useBarcodeLookup } from './src/useBarcodeLookup';
import type { PantryItem } from './src/types';

const previewEnabled = process.env.EXPO_PUBLIC_RESTOCK_PREVIEW === '1';

const ZIP_KEY = 'smart-pantry-zip';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const hash = useLocationHash();
  const shareToken = shareTokenFromHash(hash);
  const kroger = useKrogerReturn();
  const krogerNotice: KrogerNotice = kroger.message ? { text: kroger.message, ok: kroger.ok } : null;

  useEffect(() => {
    // Restore the saved session when the app opens and watch for sign-in changes.
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  if (kroger.pending) {
    return <ActivityIndicator style={styles.centered} color="#2f6b4f" />;
  }

  if (shareToken) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <SharedRestockList
          onClose={() => {
            if (typeof window !== 'undefined') window.location.hash = previewEnabled ? '#preview-restock' : '';
          }}
          token={shareToken}
        />
      </SafeAreaView>
    );
  }

  if (previewEnabled && (hash === '#preview-restock' || kroger.preview)) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="dark" />
        <RestockPreview krogerNotice={krogerNotice} krogerRefresh={kroger.refresh} />
      </SafeAreaView>
    );
  }

  if (loading) {
    return <ActivityIndicator style={styles.centered} color="#2f6b4f" />;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      {session ? (
        <PantryScreen
          email={session.user.email ?? ''}
          krogerNotice={krogerNotice}
          krogerRefresh={kroger.refresh}
          startOnCarts={kroger.ok}
        />
      ) : (
        <AuthScreen />
      )}
    </SafeAreaView>
  );
}

function AuthScreen() {
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (!email.trim() || password.length < 6) {
      Alert.alert('Check your details', 'Enter an email and a password with at least 6 characters.');
      return;
    }

    setBusy(true);
    const result = isSigningUp
      ? await supabase.auth.signUp({ email: email.trim(), password })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);

    if (result.error) {
      Alert.alert('Could not sign in', result.error.message);
    } else if (isSigningUp && !result.data.session) {
      Alert.alert('Check your email', 'Confirm your email address, then sign in.');
      setIsSigningUp(false);
    }
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.authContainer}
    >
      <View style={styles.brandBlock}>
        <Text style={styles.eyebrow}>HOME FOOD, MADE SIMPLE</Text>
        <Text style={styles.title}>Smart Pantry</Text>
        <Text style={styles.subtitle}>Keep track of what you have and what you need.</Text>
      </View>

      <Text style={styles.sectionTitle}>{isSigningUp ? 'Create your account' : 'Welcome back'}</Text>
      <TextInput
        autoCapitalize="none"
        keyboardType="email-address"
        onChangeText={setEmail}
        placeholder="Email address"
        placeholderTextColor="#7d857e"
        style={styles.input}
        value={email}
      />
      <TextInput
        onChangeText={setPassword}
        placeholder="Password"
        placeholderTextColor="#7d857e"
        secureTextEntry
        style={styles.input}
        value={password}
      />
      <PrimaryButton
        disabled={busy}
        label={busy ? 'Please wait…' : isSigningUp ? 'Create account' : 'Sign in'}
        onPress={submit}
      />
      <Pressable onPress={() => setIsSigningUp(!isSigningUp)} style={styles.textButton}>
        <Text style={styles.textButtonLabel}>
          {isSigningUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
        </Text>
      </Pressable>
    </KeyboardAvoidingView>
  );
}

function EditItemModal({
  item,
  zip,
  onOpenScanner,
  onClose,
  onSaved,
  onRefresh,
}: {
  item: PantryItem;
  zip: string;
  onOpenScanner: (apply: (barcode: string) => void) => void;
  onClose: () => void;
  onSaved: () => void;
  onRefresh: () => void;
}) {
  const [name, setName] = useState(item.name);
  const [quantity, setQuantity] = useState(quantityToInput(item.quantity));
  const [unit, setUnit] = useState(item.unit ?? '');
  const [location, setLocation] = useState(item.location ?? '');
  const [expiresOn, setExpiresOn] = useState(item.expires_on ?? '');
  const [barcode, setBarcode] = useState(item.barcode ?? '');
  const [lowStockAt, setLowStockAt] = useState(quantityToInput(item.low_stock_at ?? 1));
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const { state, product, lookupCode } = useBarcodeLookup(barcode, zip);

  async function save() {
    const parsed = parsePantryItemInput({ name, quantity, unit, location, expiresOn, barcode, lowStockAt });
    if (!parsed.ok) {
      setFormError(parsed.message);
      Alert.alert('Check the item', parsed.message);
      return;
    }

    setFormError('');
    setBusy(true);
    const { data, error } = await supabase
      .from('pantry_items')
      .update(parsed.value)
      .eq('id', item.id)
      .select()
      .maybeSingle();
    setBusy(false);

    if (error) {
      setFormError(error.message);
      Alert.alert('Could not save item', error.message);
      return;
    }

    if (!data) {
      const message = 'That item is no longer in your pantry.';
      setFormError(message);
      Alert.alert('Could not save item', message);
      onRefresh();
      return;
    }

    onSaved();
  }

  return (
    <Modal animationType="fade" onRequestClose={busy ? () => undefined : onClose} transparent visible>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalBackdrop}
      >
        <ScrollView
          contentContainerStyle={styles.modalScroll}
          keyboardShouldPersistTaps="handled"
          style={styles.modalScroller}
        >
          <View style={styles.editorCard}>
            <Text style={styles.sectionTitle}>Edit {item.name}</Text>
            <BarcodeEntry
              lookingUp={state.status === 'loading'}
              onChangeText={setBarcode}
              onLookup={() => lookupCode(barcode)}
              onScan={() =>
                onOpenScanner((code) => {
                  setBarcode(code);
                  lookupCode(code);
                })
              }
              value={barcode}
            />
            <ProductMatch product={product} />
            <PriceCompare onRetry={() => lookupCode(barcode)} state={state} />
            <PantryItemFields
              expiresOn={expiresOn}
              location={location}
              name={name}
              onExpiresOnChange={setExpiresOn}
              onLocationChange={setLocation}
              onNameChange={setName}
                onLowStockAtChange={setLowStockAt}
                onQuantityChange={setQuantity}
                onUnitChange={setUnit}
                quantity={quantity}
                lowStockAt={lowStockAt}
                unit={unit}
              />
              {formError ? (
                <Text accessibilityRole="alert" style={styles.formError}>
                  {formError}
                </Text>
              ) : null}
              <PrimaryButton disabled={busy} label={busy ? 'Saving…' : 'Save changes'} onPress={save} />
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onClose}
              style={[styles.textButton, busy && styles.disabled]}
            >
              <Text style={styles.textButtonLabel}>Cancel</Text>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PantryScreen({
  email,
  startOnCarts,
  krogerNotice,
  krogerRefresh,
}: {
  email: string;
  startOnCarts: boolean;
  krogerNotice: KrogerNotice;
  krogerRefresh: number;
}) {
  const [items, setItems] = useState<PantryItem[]>([]);
  const [editingItem, setEditingItem] = useState<PantryItem | null>(null);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('');
  const [location, setLocation] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [barcode, setBarcode] = useState('');
  const [lowStockAt, setLowStockAt] = useState('1');
  const [tab, setTab] = useState<'pantry' | 'carts'>(startOnCarts ? 'carts' : 'pantry');
  const [zip, setZip] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const scanApply = useRef<(code: string) => void>(() => undefined);
  const nameDirty = useRef(false);
  const filledFor = useRef('');
  const autoUnit = useRef('');
  const unitRef = useRef(unit);
  useEffect(() => {
    unitRef.current = unit;
  }, [unit]);

  const { state: priceState, product, lookupCode } = useBarcodeLookup(barcode, zip, applyProduct, {
    previewProduct: true,
  });

  function applyProduct(found: CatalogProduct, code: string, offers: RetailerOffer[] = []) {
    const suggestion = suggestPantryFields(found, offers);
    if (!suggestion.name) {
      if (filledFor.current && filledFor.current !== code && !nameDirty.current) {
        setName('');
        if (unitRef.current === autoUnit.current) {
          autoUnit.current = '';
          setUnit('');
        }
        filledFor.current = '';
      }
      return;
    }
    if (nameDirty.current && filledFor.current === code) return;

    filledFor.current = code;
    nameDirty.current = false;
    setName(suggestion.name);
    if (!unitRef.current.trim() || unitRef.current === autoUnit.current) {
      autoUnit.current = suggestion.unit;
      setUnit(suggestion.unit);
    }
  }

  function openScanner(apply: (code: string) => void) {
    scanApply.current = apply;
    setScannerOpen(true);
  }

  function updateZip(value: string) {
    const next = value.replace(/\D/g, '').slice(0, 5);
    setZip(next);
    AsyncStorage.setItem(ZIP_KEY, next).catch(() => undefined);
  }

  async function loadItems() {
    const { data, error } = await supabase
      .from('pantry_items')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      Alert.alert('Could not load pantry', error.message);
      return;
    }

    setItems(data ?? []);
  }

  useEffect(() => {
    loadItems();
    AsyncStorage.getItem(ZIP_KEY)
      .then((saved) => {
        if (saved && /^\d{5}$/.test(saved)) setZip(saved);
      })
      .catch(() => undefined);
  }, []);

  function resetForm() {
    nameDirty.current = false;
    filledFor.current = '';
    autoUnit.current = '';
    setName('');
    setQuantity('1');
    setUnit('');
    setLocation('');
    setExpiresOn('');
    setBarcode('');
    setLowStockAt('1');
  }

  async function addItem() {
    const parsed = parsePantryItemInput({ name, quantity, unit, location, expiresOn, barcode, lowStockAt });
    if (!parsed.ok) {
      setFormError(parsed.message);
      Alert.alert('Check the item', parsed.message);
      return;
    }

    setFormError('');
    setBusy(true);
    const { error } = await supabase.from('pantry_items').insert(parsed.value);
    setBusy(false);

    if (error) {
      setFormError(error.message);
      Alert.alert('Could not add item', error.message);
      return;
    }

    resetForm();
    loadItems();
  }

  async function removeItem(item: PantryItem) {
    const { error } = await supabase.from('pantry_items').delete().eq('id', item.id);
    if (error) {
      Alert.alert('Could not remove item', error.message);
      return;
    }
    setItems((current) => current.filter((savedItem) => savedItem.id !== item.id));
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.page}
    >
      <View style={styles.header}>
        <View>
          <Text style={styles.eyebrow}>YOUR KITCHEN</Text>
          <Text style={styles.title}>My Pantry</Text>
        </View>
        <Pressable onPress={() => supabase.auth.signOut()}>
          <Text style={styles.textButtonLabel}>Sign out</Text>
        </Pressable>
      </View>
      <Text style={styles.accountLabel}>{email}</Text>
      <Text style={styles.zipLabel}>Prices near</Text>
      <TextInput
        keyboardType="number-pad"
        maxLength={5}
        onChangeText={updateZip}
        placeholder="ZIP code for Kroger"
        placeholderTextColor="#7d857e"
        style={styles.input}
        value={zip}
      />
      <Text style={styles.zipHint}>Kroger uses a nearby store in this ZIP. Saved on this phone.</Text>
      <KitchenTabs
        onChange={(next) => {
          setTab(next);
          if (next === 'carts') void loadItems();
        }}
        restockCount={items.filter((item) => stockLevel(item.quantity, item.low_stock_at) !== 'ok').length}
        tab={tab}
      />
      {krogerNotice ? (
        <Text accessibilityRole="alert" style={krogerNotice.ok ? styles.zipHint : styles.formError}>
          {krogerNotice.text}
        </Text>
      ) : null}
      {tab === 'carts' ? (
        <RestockCarts
          krogerNotice={krogerNotice}
          krogerRefresh={krogerRefresh}
          pantryItems={items}
          zip={zip}
        />
      ) : null}
      {tab === 'pantry' ? (
      <>
      <FlatList
        contentContainerStyle={styles.listContent}
        data={items}
        style={styles.list}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(item) => item.id}
        ListEmptyComponent={
          <Text style={styles.emptyText}>Your pantry is empty. Scan a barcode or add your first item above.</Text>
        }
        ListHeaderComponent={
          <View>
            <View style={styles.card}>
              <Text style={styles.sectionTitle}>Add an item</Text>
              <BarcodeEntry
                lookingUp={priceState.status === 'loading'}
                onChangeText={setBarcode}
                onLookup={() => lookupCode(barcode)}
                onScan={() =>
                  openScanner((code) => {
                    nameDirty.current = false;
                    setBarcode(code);
                    lookupCode(code);
                  })
                }
                value={barcode}
              />
              <ProductMatch product={product} />
              <PriceCompare onRetry={() => lookupCode(barcode)} state={priceState} />
              <PantryItemFields
                expiresOn={expiresOn}
                location={location}
                name={name}
                onExpiresOnChange={setExpiresOn}
                onLocationChange={setLocation}
                onNameChange={(value) => {
                  nameDirty.current = true;
                  setName(value);
                }}
                onLowStockAtChange={setLowStockAt}
                onQuantityChange={setQuantity}
                onUnitChange={setUnit}
                lowStockAt={lowStockAt}
                quantity={quantity}
                unit={unit}
              />
              {formError ? (
                <Text accessibilityRole="alert" style={styles.formError}>
                  {formError}
                </Text>
              ) : null}
              <PrimaryButton disabled={busy} label={busy ? 'Adding…' : 'Add to pantry'} onPress={addItem} />
            </View>
            <Text style={styles.sectionTitle}>Pantry items</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.itemRow}>
            <View style={styles.itemTop}>
              <Pressable
                accessibilityLabel={`Edit ${item.name}`}
                accessibilityRole="button"
                onPress={() => setEditingItem(item)}
                style={styles.itemBody}
              >
                <View style={styles.nameRow}>
                  <Text style={styles.itemName}>{item.name}</Text>
                  {stockLevel(item.quantity, item.low_stock_at) === 'out' ? <Text style={styles.outBadge}>Out</Text> : null}
                  {stockLevel(item.quantity, item.low_stock_at) === 'low' ? <Text style={styles.lowBadge}>Low</Text> : null}
                </View>
                <Text style={styles.itemAmount}>
                  {item.unit ? `${item.quantity} ${item.unit}` : item.quantity}
                </Text>
                {stockLevel(item.quantity, item.low_stock_at) !== 'ok' ? (
                  <Text style={styles.itemAmount}>
                    {stockLevel(item.quantity, item.low_stock_at) === 'out' ? 'Out of stock' : 'Running low'} · restock at{' '}
                    {quantityToInput(lowStockThreshold(item.low_stock_at))} or below
                  </Text>
                ) : null}
                {item.location ? (
                  <Text style={styles.itemAmount}>Stored in {storageLocationLabel(item.location)}</Text>
                ) : null}
                {item.expires_on ? <Text style={styles.itemAmount}>Expires {item.expires_on}</Text> : null}
              </Pressable>
              <View style={styles.itemActions}>
                <Pressable
                  accessibilityLabel={`Edit ${item.name}`}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => setEditingItem(item)}
                >
                  <Text style={styles.editLabel}>Edit</Text>
                </Pressable>
                <Pressable
                  accessibilityLabel={`Remove ${item.name}`}
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => removeItem(item)}
                >
                  <Text style={styles.removeLabel}>Remove</Text>
                </Pressable>
              </View>
            </View>
            {item.barcode ? <ItemPrices barcode={item.barcode} zip={zip} /> : null}
          </View>
        )}
      />
      {editingItem ? (
        <EditItemModal
          item={editingItem}
          key={editingItem.id}
          onClose={() => setEditingItem(null)}
          onOpenScanner={openScanner}
          onRefresh={loadItems}
          onSaved={() => {
            setEditingItem(null);
            loadItems();
          }}
          zip={zip}
        />
      ) : null}
      {scannerOpen ? (
        <BarcodeScannerModal
          onClose={() => setScannerOpen(false)}
          onScanned={(code) => scanApply.current(code)}
        />
      ) : null}
      </>
      ) : null}
    </KeyboardAvoidingView>
  );
}

function useLocationHash(): string {
  const [hash, setHash] = useState(() =>
    Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.hash : '',
  );
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const sync = () => setHash(window.location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return hash;
}

function PrimaryButton({
  disabled,
  label,
  onPress,
}: {
  disabled: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, disabled && styles.disabled]}
    >
      <Text style={styles.primaryButtonLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: '#f4f5ef' },
  centered: { flex: 1 },
  authContainer: { flex: 1, justifyContent: 'center', padding: 24, width: '100%', maxWidth: 520, alignSelf: 'center' },
  brandBlock: { marginBottom: 40 },
  eyebrow: { color: '#52735e', fontSize: 12, fontWeight: '700', letterSpacing: 1.4 },
  title: { color: '#183b2c', fontSize: 32, fontWeight: '700', marginTop: 8 },
  subtitle: { color: '#5f6d64', fontSize: 16, lineHeight: 23, marginTop: 8 },
  sectionTitle: { color: '#183b2c', fontSize: 20, fontWeight: '700', marginBottom: 14 },
  input: {
    backgroundColor: '#fff',
    borderColor: '#e1e6dc',
    borderRadius: 12,
    borderWidth: 1,
    color: '#183b2c',
    fontSize: 16,
    marginBottom: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: '#2f6b4f',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: 18,
  },
  primaryButtonLabel: { color: '#fff', fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.6 },
  textButton: { alignItems: 'center', marginTop: 18, padding: 8 },
  textButtonLabel: { color: '#2f6b4f', fontSize: 14, fontWeight: '600' },
  page: { alignSelf: 'center', flex: 1, maxWidth: 560, paddingHorizontal: 20, paddingTop: 18, width: '100%' },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  accountLabel: { color: '#68746c', fontSize: 13, marginBottom: 12, marginTop: 4 },
  zipLabel: { color: '#183b2c', fontSize: 13, fontWeight: '700', marginBottom: 6 },
  zipHint: { color: '#68746c', fontSize: 13, lineHeight: 18, marginBottom: 16, marginTop: -4 },
  card: {
    backgroundColor: '#e9eee4',
    borderRadius: 18,
    marginBottom: 28,
    padding: 16,
  },
  modalBackdrop: {
    backgroundColor: 'rgba(24, 59, 44, 0.45)',
    flex: 1,
    width: '100%',
  },
  modalScroller: { flex: 1, width: '100%' },
  modalScroll: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 20,
    width: '100%',
  },
  editorCard: {
    alignSelf: 'center',
    backgroundColor: '#e9eee4',
    borderRadius: 18,
    maxWidth: 480,
    padding: 16,
    width: '100%',
  },
  list: { flex: 1 },
  listContent: { paddingBottom: 24 },
  emptyText: { color: '#68746c', lineHeight: 22, paddingVertical: 14 },
  itemRow: {
    backgroundColor: '#fff',
    borderRadius: 14,
    marginBottom: 10,
    padding: 16,
  },
  itemTop: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  itemBody: { flex: 1, marginRight: 12 },
  itemActions: { alignItems: 'center', flexDirection: 'row', flexShrink: 0, gap: 14 },
  nameRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  itemName: { color: '#183b2c', flexShrink: 1, fontSize: 16, fontWeight: '600' },
  outBadge: {
    backgroundColor: '#f8e4e1',
    borderRadius: 999,
    color: '#a3483d',
    fontSize: 12,
    fontWeight: '700',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  lowBadge: {
    backgroundColor: '#fff4e5',
    borderRadius: 999,
    color: '#7a4e12',
    fontSize: 12,
    fontWeight: '700',
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  itemAmount: { color: '#68746c', fontSize: 14, marginTop: 4 },
  formError: { color: '#a3483d', fontSize: 14, lineHeight: 20, marginBottom: 12 },
  editLabel: { color: '#2f6b4f', fontSize: 14, fontWeight: '600' },
  removeLabel: { color: '#a3483d', fontSize: 14, fontWeight: '600' },
});
