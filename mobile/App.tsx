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
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import type { CatalogProduct, RetailerOffer } from '../shared/prices/types';
import { AppShell, PhoneFrame, type AppTab } from './src/components/AppChrome';
import { BarcodeEntry } from './src/components/BarcodeEntry';
import { BarcodeScannerModal } from './src/components/BarcodeScannerModal';
import { Icon } from './src/components/Icon';
import { PantryItemFields } from './src/components/PantryItemFields';
import { ItemPrices, PriceCompare, ProductMatch } from './src/components/PriceCompare';
import { PREVIEW_ITEMS, RestockCarts, RestockPreview } from './src/components/RestockCarts';
import { SettingsScreen } from './src/components/SettingsScreen';
import { SharedRestockList } from './src/components/SharedRestockList';
import { PrimaryButton, QuietButton, inputStyle, ui } from './src/components/ui';
import { consumeAuthCallback, useAuthReturn } from './src/authCallback';
import { authEmailRedirectTo, type AuthNotice } from './src/authRedirect';
import { useKrogerReturn, type KrogerNotice } from './src/krogerClient';
import { supabase } from './src/lib/supabase';
import {
  STORAGE_LOCATIONS,
  normalizeStorageLocation,
  parsePantryItemInput,
  type PantryItemWrite,
  quantityToInput,
  storageLocationLabel,
  suggestPantryFields,
} from './src/pantryItem';
import { normalizeZip, readDefaultLowStock, readZip, writeZip } from './src/preferences';
import { lowStockThreshold, shareTokenFromHash, stockLevel } from './src/restock';
import { colors, radius, space, type as textType } from './src/theme';
import { useBarcodeLookup } from './src/useBarcodeLookup';
import { useDesignFonts } from './src/useDesignFonts';
import type { PantryItem } from './src/types';

const previewEnabled = process.env.EXPO_PUBLIC_RESTOCK_PREVIEW === '1';

type PantryFilter = 'all' | 'low' | `loc:${string}`;
type AddMode = 'scan' | 'manual';
type ListRow =
  | { key: string; kind: 'section'; title: string; count: number; alert: boolean }
  | { key: string; kind: 'item'; item: PantryItem }
  | { key: string; kind: 'empty'; title: string; body: string };

export default function App() {
  const [fontsLoaded, fontError] = useDesignFonts();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const hash = useLocationHash();
  const shareToken = shareTokenFromHash(hash);
  const kroger = useKrogerReturn();
  const authReturn = useAuthReturn();
  const krogerNotice: KrogerNotice = kroger.message ? { text: kroger.message, ok: kroger.ok } : null;
  const fontsReady = fontsLoaded || Boolean(fontError);

  useEffect(() => {
    let cancelled = false;
    // Finish the email link before reading the saved session, so a late getSession
    // cannot overwrite the confirmation session with the previous signed-out state.
    consumeAuthCallback()
      .then(async () => {
        if (cancelled) return;
        const { data } = await supabase.auth.getSession();
        if (cancelled) return;
        setSession(data.session);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setLoading(false);
    });

    return () => {
      cancelled = true;
      data.subscription.unsubscribe();
    };
  }, []);

  let screen = <ActivityIndicator color={colors.primary} style={styles.centered} />;
  if (fontsReady && (kroger.pending || authReturn.pending)) {
    screen = <ActivityIndicator color={colors.primary} style={styles.centered} />;
  } else if (fontsReady && shareToken) {
    screen = (
      <SharedRestockList
        onClose={() => {
          if (typeof window !== 'undefined') window.location.hash = previewEnabled ? '#preview-restock' : '';
        }}
        token={shareToken}
      />
    );
  } else if (fontsReady && previewEnabled && hash === '#preview-pantry') {
    screen = <PantryScreen demo email="" krogerNotice={null} krogerRefresh={0} startOnShopping={false} />;
  } else if (fontsReady && previewEnabled && (hash === '#preview-restock' || kroger.preview)) {
    screen = <RestockPreview krogerNotice={krogerNotice} krogerRefresh={kroger.refresh} />;
  } else if (fontsReady && !loading) {
    screen = session ? (
      <PantryScreen
        authNotice={authReturn.notice?.ok ? authReturn.notice : null}
        email={session.user.email ?? ''}
        krogerNotice={krogerNotice}
        krogerRefresh={kroger.refresh}
        startOnShopping={kroger.ok}
      />
    ) : (
      <AuthScreen notice={authReturn.notice} />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <PhoneFrame>{screen}</PhoneFrame>
    </SafeAreaView>
  );
}

function AuthScreen({ notice }: { notice: AuthNotice }) {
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
      ? await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { emailRedirectTo: authEmailRedirectTo() },
        })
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
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.auth}>
      <View style={styles.authBrand}>
        <View style={styles.authMark}>
          <Icon color={colors.onPrimary} name="kitchen" size={26} />
        </View>
        <Text style={styles.authTitle}>PantryPulse</Text>
        <Text style={styles.authSubtitle}>Keep track of what you have and what you need.</Text>
      </View>
      <View style={ui.card}>
        {notice ? (
          <Text accessibilityRole="alert" style={notice.ok ? styles.authBannerOk : styles.authBannerBad} testID="auth-callback-notice">
            {notice.text}
          </Text>
        ) : null}
        <Text style={styles.sheetTitle}>{isSigningUp ? 'Create your account' : 'Welcome back'}</Text>
        <Text style={ui.fieldLabel}>Email</Text>
        <TextInput
          autoCapitalize="none"
          keyboardType="email-address"
          onChangeText={setEmail}
          placeholder="Email address"
          placeholderTextColor={colors.outline}
          style={ui.input}
          value={email}
        />
        <Text style={ui.fieldLabel}>Password</Text>
        <TextInput
          onChangeText={setPassword}
          placeholder="Password"
          placeholderTextColor={colors.outline}
          secureTextEntry
          style={ui.input}
          value={password}
        />
        <PrimaryButton
          disabled={busy}
          label={busy ? 'Please wait…' : isSigningUp ? 'Create account' : 'Sign in'}
          onPress={submit}
        />
      </View>
      <QuietButton
        label={isSigningUp ? 'Already have an account? Sign in' : 'New here? Create an account'}
        onPress={() => setIsSigningUp(!isSigningUp)}
      />
    </KeyboardAvoidingView>
  );
}

function EditItemModal({
  item,
  zip,
  demo = false,
  onOpenScanner,
  onClose,
  onSaved,
  onRefresh,
}: {
  item: PantryItem;
  zip: string;
  demo?: boolean;
  onOpenScanner: (apply: (barcode: string) => void) => void;
  onClose: () => void;
  onSaved: (value?: PantryItemWrite) => void;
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
    if (demo) {
      onSaved(parsed.value);
      return;
    }
    setBusy(true);
    const { data, error } = await supabase.from('pantry_items').update(parsed.value).eq('id', item.id).select().maybeSingle();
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
    <Modal animationType="slide" onRequestClose={busy ? () => undefined : onClose} transparent visible>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetBackdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.sheetHeader}>
            <View style={styles.sheetTitles}>
              <Text style={styles.sheetTitle}>Edit item</Text>
              <Text numberOfLines={1} style={styles.sheetSubtitle}>
                {item.name}
              </Text>
            </View>
            <Pressable
              accessibilityLabel="Close"
              accessibilityRole="button"
              disabled={busy}
              onPress={onClose}
              style={styles.iconButton}
            >
              <Icon color={colors.onSurface} name="close" size={20} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScroll}>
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
              lowStockAt={lowStockAt}
              name={name}
              onExpiresOnChange={setExpiresOn}
              onLocationChange={setLocation}
              onLowStockAtChange={setLowStockAt}
              onNameChange={setName}
              onQuantityChange={setQuantity}
              onUnitChange={setUnit}
              quantity={quantity}
              unit={unit}
            />
            {formError ? (
              <Text accessibilityRole="alert" style={ui.error}>
                {formError}
              </Text>
            ) : null}
            <PrimaryButton disabled={busy} label={busy ? 'Saving…' : 'Save changes'} onPress={save} />
            <QuietButton disabled={busy} label="Cancel" onPress={onClose} />
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function PantryScreen({
  email,
  startOnShopping,
  krogerNotice,
  krogerRefresh,
  authNotice = null,
  demo = false,
}: {
  email: string;
  startOnShopping: boolean;
  krogerNotice: KrogerNotice;
  krogerRefresh: number;
  authNotice?: AuthNotice;
  /** Sample items already used by the restock preview. Nothing is saved. */
  demo?: boolean;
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
  const [defaultLowStock, setDefaultLowStock] = useState('1');
  const [tab, setTab] = useState<AppTab>(startOnShopping ? 'shopping' : 'pantry');
  const [zip, setZip] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [scannerOpen, setScannerOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<AddMode>('scan');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<PantryFilter>('all');
  const [priceRefresh, setPriceRefresh] = useState(0);
  const [syncing, setSyncing] = useState(false);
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
    const next = normalizeZip(value);
    setZip(next);
    void writeZip(next);
  }

  async function loadItems() {
    const { data, error } = await supabase.from('pantry_items').select('*').order('created_at', { ascending: false });
    if (error) {
      Alert.alert('Could not load pantry', error.message);
      return;
    }
    setItems(data ?? []);
  }

  useEffect(() => {
    void readDefaultLowStock().then(setDefaultLowStock);
    if (demo) {
      setItems(PREVIEW_ITEMS.map((item) => ({ ...item })));
      setZip('45202');
      return;
    }
    void loadItems();
    void readZip().then(setZip);
  }, [demo]);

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
    setLowStockAt(defaultLowStock);
    setFormError('');
  }

  function openAdd(mode: AddMode) {
    resetForm();
    setAddMode(mode);
    setAddOpen(true);
  }

  async function addItem() {
    const parsed = parsePantryItemInput({ name, quantity, unit, location, expiresOn, barcode, lowStockAt });
    if (!parsed.ok) {
      setFormError(parsed.message);
      Alert.alert('Check the item', parsed.message);
      return;
    }

    setFormError('');
    if (demo) {
      setItems((current) => [
        {
          id: `preview-${Date.now()}`,
          user_id: 'preview',
          created_at: new Date().toISOString(),
          ...parsed.value,
        },
        ...current,
      ]);
      resetForm();
      setAddOpen(false);
      return;
    }
    setBusy(true);
    const { error } = await supabase.from('pantry_items').insert(parsed.value);
    setBusy(false);

    if (error) {
      setFormError(error.message);
      Alert.alert('Could not add item', error.message);
      return;
    }

    resetForm();
    setAddOpen(false);
    void loadItems();
  }

  async function removeItem(item: PantryItem) {
    if (demo) {
      setItems((current) => current.filter((savedItem) => savedItem.id !== item.id));
      return;
    }
    const { error } = await supabase.from('pantry_items').delete().eq('id', item.id);
    if (error) {
      Alert.alert('Could not remove item', error.message);
      return;
    }
    setItems((current) => current.filter((savedItem) => savedItem.id !== item.id));
  }

  async function adjustQuantity(id: string, delta: number) {
    let nextQuantity: number | null = null;
    setItems((rows) =>
      rows.map((row) => {
        if (row.id !== id) return row;
        const current = Number(row.quantity);
        const next = Math.round((current + delta) * 100) / 100;
        if (!Number.isFinite(next) || next < 0 || next === current) return row;
        nextQuantity = next;
        return { ...row, quantity: next };
      }),
    );
    if (nextQuantity == null || demo) return;
    const { error } = await supabase.from('pantry_items').update({ quantity: nextQuantity }).eq('id', id);
    if (error) {
      Alert.alert('Could not update quantity', error.message);
      void loadItems();
    }
  }

  async function syncPrices() {
    setSyncing(true);
    await loadItems();
    setPriceRefresh((value) => value + 1);
    setSyncing(false);
  }

  const restockCount = items.filter((item) => stockLevel(item.quantity, item.low_stock_at) !== 'ok').length;
  const query = search.trim().toLowerCase();
  const knownLocations = new Set<string>(STORAGE_LOCATIONS.map((item) => item.value));
  const extraLocations = [
    ...new Set(
      items
        .map((item) => normalizeStorageLocation(item.location ?? ''))
        .filter((locationValue) => locationValue && !knownLocations.has(locationValue)),
    ),
  ];
  const filtered = items.filter((item) => {
    const haystack = `${item.name} ${item.barcode ?? ''}`.toLowerCase();
    if (query && !haystack.includes(query)) return false;
    if (filter === 'low') return stockLevel(item.quantity, item.low_stock_at) !== 'ok';
    if (filter.startsWith('loc:')) return normalizeStorageLocation(item.location ?? '') === filter.slice(4);
    return true;
  });
  const needs = filtered.filter((item) => stockLevel(item.quantity, item.low_stock_at) !== 'ok');
  const stocked = filtered.filter((item) => stockLevel(item.quantity, item.low_stock_at) === 'ok');
  const rows: ListRow[] = [];
  if (filtered.length === 0) {
    rows.push({
      key: 'empty',
      kind: 'empty',
      title: items.length === 0 ? 'Your pantry is empty' : 'No matching items',
      body:
        items.length === 0
          ? 'Scan a barcode or add your first item.'
          : 'Try another search, or scan a barcode to add one.',
    });
  } else {
    if (needs.length > 0) {
      rows.push({ key: 'needs', kind: 'section', title: 'Needs restock', count: needs.length, alert: true });
      needs.forEach((item) => rows.push({ key: item.id, kind: 'item', item }));
    }
    if (stocked.length > 0) {
      rows.push({ key: 'stocked', kind: 'section', title: 'Well stocked', count: stocked.length, alert: false });
      stocked.forEach((item) => rows.push({ key: item.id, kind: 'item', item }));
    }
  }

  const barcodeBlock = (
    <>
      <BarcodeEntry
        lookingUp={priceState.status === 'loading'}
        onChangeText={setBarcode}
        onLookup={() => lookupCode(barcode)}
        onScan={() =>
          openScanner((code) => {
            nameDirty.current = false;
            setBarcode(code);
            lookupCode(code);
            setAddMode('scan');
          })
        }
        value={barcode}
      />
      <ProductMatch product={product} />
      <PriceCompare onRetry={() => lookupCode(barcode)} state={priceState} />
    </>
  );

  const fields = (
    <PantryItemFields
      expiresOn={expiresOn}
      location={location}
      lowStockAt={lowStockAt}
      name={name}
      onExpiresOnChange={setExpiresOn}
      onLocationChange={setLocation}
      onLowStockAtChange={setLowStockAt}
      onNameChange={(value) => {
        nameDirty.current = true;
        setName(value);
      }}
      onQuantityChange={setQuantity}
      onUnitChange={setUnit}
      quantity={quantity}
      unit={unit}
    />
  );

  return (
    <AppShell
      fab={
        tab === 'pantry' && !addOpen ? (
          <Pressable
            accessibilityLabel="Scan item"
            accessibilityRole="button"
            onPress={() => openAdd('scan')}
            style={({ pressed }) => [styles.fab, pressed && ui.pressed]}
          >
            <Icon color={colors.onPrimary} name="barcode_scanner" size={22} />
            <Text style={styles.fabLabel}>Scan item</Text>
          </Pressable>
        ) : null
      }
      onChange={(next) => {
        setTab(next);
        if (next === 'shopping') void loadItems();
      }}
      onSync={() => void syncPrices()}
      restockCount={restockCount}
      subtitle={/^\d{5}$/.test(zip) ? `Kroger · ZIP ${zip}` : 'Add a ZIP for live prices'}
      syncing={syncing}
      tab={tab}
    >
      {authNotice ? (
        <Text accessibilityRole="alert" style={[styles.authBannerOk, styles.authBannerPage]} testID="auth-callback-notice">
          {authNotice.text}
        </Text>
      ) : null}
      {tab !== 'shopping' && krogerNotice ? (
        <Text accessibilityRole="alert" style={krogerNotice.ok ? styles.noticeOk : styles.noticeBad}>
          {krogerNotice.text}
        </Text>
      ) : null}
      {tab === 'shopping' && demo ? (
        <Text style={styles.demoShopping}>
          Sample carts, prices, and the Kroger controls are on the restock preview. This screen keeps the sample pantry list.
        </Text>
      ) : null}
      {tab === 'shopping' && !demo ? (
        <RestockCarts
          krogerNotice={krogerNotice}
          krogerRefresh={krogerRefresh + priceRefresh}
          pantryItems={items}
          onInventoryApplied={() => {
            void loadItems();
          }}
          priceRefresh={priceRefresh}
          zip={zip}
        />
      ) : null}
      {tab === 'settings' ? (
        <SettingsScreen
          defaultLowStock={defaultLowStock}
          email={email}
          krogerNotice={krogerNotice}
          onDefaultLowStockChange={setDefaultLowStock}
          onOpenShopping={() => setTab('shopping')}
          onSignOut={() => {
            if (!demo) void supabase.auth.signOut();
          }}
          onZipChange={updateZip}
          refreshKey={krogerRefresh + priceRefresh}
          zip={zip}
        />
      ) : null}
      {tab === 'pantry' ? (
        <FlatList
          contentContainerStyle={styles.listContent}
          data={rows}
          keyboardShouldPersistTaps="handled"
          keyExtractor={(row) => row.key}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              {demo ? (
                <Text style={styles.demoNote}>
                  Sample preview, not your pantry. These items are the same fixtures as the cart preview. Nothing is saved.
                </Text>
              ) : null}
              <View style={ui.card}>
                <View style={styles.heroTop}>
                  <View>
                    <Text style={styles.kicker}>My kitchen stock</Text>
                    <View style={styles.heroCount}>
                      <Text style={styles.heroNumber}>{items.length}</Text>
                      <Text style={styles.heroCaption}>tracked staples</Text>
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setFilter((current) => (current === 'low' ? 'all' : 'low'))}
                    style={[styles.lowChip, restockCount === 0 && styles.lowChipOk]}
                  >
                    <Icon
                      color={restockCount === 0 ? colors.onSurfaceVariant : colors.onErrorContainer}
                      name={restockCount === 0 ? 'check_circle' : 'warning'}
                      size={16}
                    />
                    <Text style={[styles.lowChipLabel, restockCount === 0 && styles.lowChipLabelOk]}>
                      {restockCount} low stock
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.heroFoot}>
                  <View>
                    <Text style={styles.kicker}>Needs restock</Text>
                    <Text style={styles.heroRestock}>{restockCount === 1 ? '1 item' : `${restockCount} items`}</Text>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => openAdd('manual')}>
                    <Text style={styles.manualLink}>+ Add manually</Text>
                  </Pressable>
                </View>
              </View>
              <View style={styles.searchWrap}>
                <View pointerEvents="none" style={styles.searchIcon}>
                  <Icon color={colors.onSurfaceVariant} name="search" size={20} />
                </View>
                <TextInput
                  accessibilityLabel="Search pantry items"
                  autoCapitalize="none"
                  onChangeText={setSearch}
                  placeholder="Search pantry items or UPC"
                  placeholderTextColor={colors.outline}
                  style={styles.searchInput}
                  value={search}
                />
              </View>
              <ScrollView
                accessibilityLabel="Pantry filters"
                contentContainerStyle={styles.filters}
                horizontal
                showsHorizontalScrollIndicator={false}
              >
                <FilterChip label="All items" onPress={() => setFilter('all')} selected={filter === 'all'} />
                <FilterChip label="Low stock" onPress={() => setFilter('low')} selected={filter === 'low'} />
                {STORAGE_LOCATIONS.map((place) => (
                  <FilterChip
                    key={place.value}
                    label={place.label}
                    onPress={() => setFilter(`loc:${place.value}`)}
                    selected={filter === `loc:${place.value}`}
                  />
                ))}
                {extraLocations.map((place) => (
                  <FilterChip
                    key={place}
                    label={storageLocationLabel(place)}
                    onPress={() => setFilter(`loc:${place}`)}
                    selected={filter === `loc:${place}`}
                  />
                ))}
              </ScrollView>
            </View>
          }
          renderItem={({ item: row }) => {
            if (row.kind === 'section') {
              return (
                <View style={styles.sectionRow}>
                  <Text style={styles.sectionTitle}>{row.title}</Text>
                  <Text style={row.alert ? styles.sectionCountAlert : styles.sectionCount}>
                    {row.count} {row.count === 1 ? 'item' : 'items'}
                  </Text>
                </View>
              );
            }
            if (row.kind === 'empty') {
              return (
                <View style={styles.emptyCard}>
                  <Icon color={colors.onSurfaceVariant} name="inventory_2" size={28} />
                  <Text style={styles.emptyTitle}>{row.title}</Text>
                  <Text style={styles.emptyBody}>{row.body}</Text>
                </View>
              );
            }
            return (
              <PantryCard
                item={row.item}
                onAdjust={adjustQuantity}
                onEdit={() => setEditingItem(row.item)}
                onRemove={() => void removeItem(row.item)}
                priceRefresh={priceRefresh}
                zip={zip}
              />
            );
          }}
          style={styles.list}
        />
      ) : null}
      {addOpen ? (
        <Modal animationType="slide" onRequestClose={busy ? () => undefined : () => setAddOpen(false)} transparent visible>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetBackdrop}>
            <View style={styles.sheet}>
              <View style={styles.sheetHandle} />
              <View style={styles.sheetHeader}>
                <View style={styles.sheetTitles}>
                  <Text style={styles.sheetTitle}>Add to pantry</Text>
                  <Text style={styles.sheetSubtitle}>Scan a barcode or enter item details.</Text>
                </View>
                <Pressable
                  accessibilityLabel="Close"
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => setAddOpen(false)}
                  style={styles.iconButton}
                >
                  <Icon color={colors.onSurface} name="close" size={20} />
                </Pressable>
              </View>
              <View accessibilityRole="tablist" style={styles.segment}>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: addMode === 'scan' }}
                  onPress={() => setAddMode('scan')}
                  style={[styles.segmentTab, addMode === 'scan' && styles.segmentOn]}
                >
                  <Icon color={addMode === 'scan' ? colors.onPrimary : colors.onSurfaceVariant} name="barcode_scanner" size={18} />
                  <Text style={addMode === 'scan' ? styles.segmentOnLabel : styles.segmentLabel}>Scan barcode</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="tab"
                  accessibilityState={{ selected: addMode === 'manual' }}
                  onPress={() => setAddMode('manual')}
                  style={[styles.segmentTab, addMode === 'manual' && styles.segmentOn]}
                >
                  <Icon color={addMode === 'manual' ? colors.onPrimary : colors.onSurfaceVariant} name="edit_note" size={18} />
                  <Text style={addMode === 'manual' ? styles.segmentOnLabel : styles.segmentLabel}>Add manually</Text>
                </Pressable>
              </View>
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.sheetScroll}>
                {addMode === 'scan' ? barcodeBlock : null}
                {fields}
                {addMode === 'manual' ? (
                  <View>
                    <Text style={ui.fieldLabel}>Barcode (optional)</Text>
                    {barcodeBlock}
                  </View>
                ) : null}
                {formError ? (
                  <Text accessibilityRole="alert" style={ui.error}>
                    {formError}
                  </Text>
                ) : null}
                <PrimaryButton disabled={busy} label={busy ? 'Adding…' : 'Add to pantry'} onPress={() => void addItem()} />
                <QuietButton disabled={busy} label="Cancel" onPress={() => setAddOpen(false)} />
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      ) : null}
      {editingItem ? (
        <EditItemModal
          demo={demo}
          item={editingItem}
          key={editingItem.id}
          onClose={() => setEditingItem(null)}
          onOpenScanner={openScanner}
          onRefresh={demo ? () => undefined : loadItems}
          onSaved={(value) => {
            if (demo && value) {
              setItems((current) => current.map((row) => (row.id === editingItem.id ? { ...row, ...value } : row)));
            }
            setEditingItem(null);
            if (!demo) void loadItems();
          }}
          zip={zip}
        />
      ) : null}
      {scannerOpen ? (
        <BarcodeScannerModal onClose={() => setScannerOpen(false)} onScanned={(code) => scanApply.current(code)} />
      ) : null}
    </AppShell>
  );
}

function FilterChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
    >
      <Text style={selected ? styles.chipLabelOn : styles.chipLabel}>{label}</Text>
    </Pressable>
  );
}

function PantryCard({
  item,
  zip,
  priceRefresh,
  onEdit,
  onRemove,
  onAdjust,
}: {
  item: PantryItem;
  zip: string;
  priceRefresh: number;
  onEdit: () => void;
  onRemove: () => void;
  onAdjust: (id: string, delta: number) => void;
}) {
  const level = stockLevel(item.quantity, item.low_stock_at);
  const badge = level === 'out' ? 'Out of stock' : level === 'low' ? 'Low stock' : 'In stock';
  const barColor = level === 'out' ? colors.error : level === 'low' ? colors.secondary : colors.primary;
  const pct = stockMeter(Number(item.quantity), item.low_stock_at);
  const amount = item.unit ? `${quantityToInput(item.quantity)} ${item.unit}` : quantityToInput(item.quantity);
  const place = item.location ? storageLocationLabel(item.location) : null;
  const meta = [
    place,
    `Low at ${quantityToInput(lowStockThreshold(item.low_stock_at))}`,
    item.expires_on ? `Expires ${item.expires_on}` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.itemCard}>
      <View style={styles.itemHead}>
        <View style={styles.itemTitles}>
          <Text style={styles.itemName}>{item.name}</Text>
          <Text style={styles.itemMeta}>{meta}</Text>
        </View>
        <Text
          style={[
            styles.badge,
            level === 'out' && styles.badgeOut,
            level === 'low' && styles.badgeLow,
            level === 'ok' && styles.badgeOk,
          ]}
        >
          {badge}
        </Text>
      </View>
      <View accessibilityElementsHidden style={styles.meter}>
        <View style={[styles.meterFill, { backgroundColor: barColor, width: `${pct}%` }]} />
      </View>
      <View style={styles.itemFoot}>
        <View style={styles.itemStock}>
          <ItemPrices
            barcode={item.barcode}
            key={`${item.barcode ?? item.name}-${priceRefresh}`}
            name={item.name}
            zip={zip}
          />
          <Text style={styles.qtyLeft}>{amount} left</Text>
        </View>
        <View accessibilityLabel={`Quantity for ${item.name}`} style={styles.stepper}>
          <Pressable
            accessibilityLabel={`Decrease quantity for ${item.name}`}
            accessibilityRole="button"
            disabled={Number(item.quantity) <= 0}
            onPress={() => onAdjust(item.id, -1)}
            style={[styles.step, Number(item.quantity) <= 0 && ui.disabled]}
          >
            <Icon color={colors.onSurface} name="remove" size={18} />
          </Pressable>
          <Text style={styles.stepValue}>{quantityToInput(item.quantity)}</Text>
          <Pressable
            accessibilityLabel={`Increase quantity for ${item.name}`}
            accessibilityRole="button"
            onPress={() => onAdjust(item.id, 1)}
            style={[styles.step, styles.stepPlus]}
          >
            <Icon color={colors.onPrimary} name="add" size={18} />
          </Pressable>
        </View>
      </View>
      <View style={styles.itemActions}>
        <Pressable accessibilityLabel={`Edit ${item.name}`} accessibilityRole="button" onPress={onEdit}>
          <Text style={styles.editLabel}>Edit</Text>
        </Pressable>
        <Pressable accessibilityLabel={`Remove ${item.name}`} accessibilityRole="button" onPress={onRemove}>
          <Text style={styles.removeLabel}>Remove</Text>
        </Pressable>
      </View>
    </View>
  );
}

function stockMeter(quantity: number, lowStockAt: number | string | null | undefined): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  const low = Number(lowStockAt);
  const threshold = Number.isFinite(low) && low >= 0 ? low : 1;
  const span = Math.max(threshold * 2, 1);
  return Math.min(100, Math.round((quantity / span) * 100));
}

function useLocationHash(): string {
  const [hash, setHash] = useState(() => (Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.hash : ''));
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
    const sync = () => setHash(window.location.hash);
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  return hash;
}

const styles = StyleSheet.create({
  safeArea: { backgroundColor: colors.surfaceContainer, flex: 1 },
  centered: { flex: 1 },
  auth: {
    flex: 1,
    justifyContent: 'center',
    padding: space.xl,
    width: '100%',
  },
  authBrand: { alignItems: 'flex-start', marginBottom: space.xl },
  authMark: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    height: 48,
    justifyContent: 'center',
    marginBottom: space.md,
    width: 48,
  },
  authTitle: { ...textType.displayLgMobile, color: colors.onSurface },
  authSubtitle: { ...textType.bodyLg, color: colors.onSurfaceVariant, marginTop: space.sm },
  list: { flex: 1, overflow: 'hidden' },
  listContent: { paddingBottom: 128, paddingHorizontal: space.page },
  listHeader: { paddingTop: space.lg },
  heroTop: { alignItems: 'flex-start', flexDirection: 'row', justifyContent: 'space-between', gap: space.sm },
  kicker: { ...textType.labelMd, color: colors.onSurfaceVariant },
  heroCount: { alignItems: 'baseline', flexDirection: 'row', gap: space.sm, marginTop: 4 },
  heroNumber: { ...textType.displayLgMobile, color: colors.onSurface },
  heroCaption: { ...textType.bodyMd, color: colors.onSurfaceVariant },
  lowChip: {
    alignItems: 'center',
    backgroundColor: colors.errorContainer,
    borderRadius: radius.full,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  lowChipOk: { backgroundColor: colors.surfaceVariant },
  lowChipLabel: { ...textType.labelMd, color: colors.onErrorContainer },
  lowChipLabelOk: { color: colors.onSurfaceVariant },
  heroFoot: {
    alignItems: 'flex-end',
    borderTopColor: colors.outlineVariant,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: space.md,
    paddingTop: space.md,
  },
  heroRestock: { ...textType.monoMd, color: colors.primary, marginTop: 2 },
  manualLink: { ...textType.labelMd, color: colors.primary, textDecorationLine: 'underline' },
  searchWrap: { marginBottom: space.sm, position: 'relative' },
  searchIcon: { left: 12, position: 'absolute', top: 12, zIndex: 1 },
  searchInput: {
    ...inputStyle,
    backgroundColor: colors.surfaceContainerLowest,
    marginBottom: 0,
    paddingLeft: 40,
  },
  filters: { gap: space.sm, paddingBottom: space.md },
  chip: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.full,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  chipOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipLabel: { ...textType.labelMd, color: colors.onSurface },
  chipLabelOn: { ...textType.labelMd, color: colors.onPrimary },
  sectionRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: space.sm,
    marginTop: space.sm,
  },
  sectionTitle: { ...textType.titleLg, color: colors.onSurface },
  sectionCount: { ...textType.labelMd, color: colors.onSurfaceVariant },
  sectionCountAlert: { ...textType.labelMd, color: colors.error },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: space.sm,
    padding: space.xl,
  },
  emptyTitle: { ...textType.titleMd, color: colors.onSurface },
  emptyBody: { ...textType.bodySm, color: colors.onSurfaceVariant, textAlign: 'center' },
  itemCard: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    gap: space.sm,
    marginBottom: space.sm,
    padding: space.lg,
  },
  itemHead: { alignItems: 'flex-start', flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' },
  itemTitles: { flex: 1, minWidth: 0 },
  itemName: { ...textType.titleMd, color: colors.onSurface },
  itemMeta: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 2 },
  badge: {
    ...textType.labelSm,
    borderRadius: radius.full,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  badgeOut: { backgroundColor: colors.errorContainer, color: colors.onErrorContainer },
  badgeLow: { backgroundColor: colors.secondaryContainer, color: colors.onSecondaryContainer },
  badgeOk: { backgroundColor: colors.surfaceVariant, color: colors.onSurfaceVariant },
  meter: {
    backgroundColor: colors.surfaceContainer,
    borderRadius: radius.full,
    height: 6,
    overflow: 'hidden',
  },
  meterFill: { borderRadius: radius.full, height: 6 },
  itemFoot: { alignItems: 'center', flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' },
  itemStock: { flex: 1, minWidth: 0 },
  qtyLeft: { ...textType.monoSm, color: colors.onSurfaceVariant, marginTop: 2 },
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
  stepValue: { ...textType.monoMd, color: colors.onSurface, minWidth: 24, textAlign: 'center' },
  itemActions: { flexDirection: 'row', gap: space.lg },
  editLabel: { ...textType.labelMd, color: colors.primary },
  removeLabel: { ...textType.labelMd, color: colors.error },
  fab: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderColor: colors.primaryContainer,
    borderRadius: radius.full,
    borderWidth: 1,
    bottom: 16,
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: 16,
    paddingVertical: 12,
    position: 'absolute',
    right: 16,
    shadowColor: '#1C1C19',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  fabLabel: { ...textType.labelLg, color: colors.onPrimary },
  demoNote: {
    ...textType.bodySm,
    backgroundColor: colors.surfaceVariant,
    borderRadius: radius.card,
    color: colors.onSurfaceVariant,
    marginBottom: space.md,
    padding: space.md,
  },
  authBannerOk: {
    ...textType.bodyMd,
    backgroundColor: colors.surfaceVariant,
    borderRadius: radius.card,
    color: colors.onSurface,
    marginBottom: space.md,
    padding: space.md,
  },
  authBannerPage: {
    marginHorizontal: space.page,
    marginTop: space.sm,
  },
  authBannerBad: {
    ...textType.bodyMd,
    backgroundColor: colors.errorContainer,
    borderRadius: radius.card,
    color: colors.onErrorContainer,
    marginBottom: space.md,
    padding: space.md,
  },
  noticeOk: {
    ...textType.bodySm,
    backgroundColor: colors.surfaceVariant,
    color: colors.onSurfaceVariant,
    marginHorizontal: space.page,
    marginTop: space.sm,
    padding: space.sm,
  },
  demoShopping: {
    ...textType.bodyMd,
    color: colors.onSurfaceVariant,
    padding: space.page,
  },
  noticeBad: {
    ...textType.bodySm,
    backgroundColor: colors.errorContainer,
    color: colors.onErrorContainer,
    marginHorizontal: space.page,
    marginTop: space.sm,
    padding: space.sm,
  },
  sheetBackdrop: {
    backgroundColor: 'rgba(49, 48, 45, 0.5)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    borderWidth: 1,
    maxHeight: '92%',
    paddingBottom: space.lg,
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    width: '100%',
    alignSelf: 'center',
    maxWidth: 448,
  },
  sheetHandle: {
    alignSelf: 'center',
    backgroundColor: colors.outlineVariant,
    borderRadius: radius.full,
    height: 4,
    marginBottom: space.md,
    width: 36,
  },
  sheetHeader: { alignItems: 'flex-start', flexDirection: 'row', gap: space.md, marginBottom: space.md },
  sheetTitles: { flex: 1, minWidth: 0 },
  sheetTitle: { ...textType.titleLg, color: colors.onSurface },
  sheetSubtitle: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 2 },
  iconButton: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderRadius: radius.full,
    height: 36,
    justifyContent: 'center',
    width: 36,
  },
  segment: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    marginBottom: space.md,
    padding: 4,
  },
  segmentTab: {
    alignItems: 'center',
    borderRadius: radius.sm,
    flex: 1,
    flexDirection: 'row',
    gap: 4,
    justifyContent: 'center',
    minHeight: 40,
    paddingHorizontal: 8,
  },
  segmentOn: { backgroundColor: colors.primary },
  segmentLabel: { ...textType.labelMd, color: colors.onSurfaceVariant },
  segmentOnLabel: { ...textType.labelMd, color: colors.onPrimary },
  sheetScroll: { paddingBottom: space.xl },
});
