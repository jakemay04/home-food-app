import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { quantityToInput } from '../pantryItem';
import { fetchPriceLookup, type PriceLookupState } from '../priceClient';
import {
  buildSharePayload,
  currentPageBase,
  defaultCartName,
  describeBudget,
  extensionLabel,
  krogerDestination,
  newShareToken,
  parseBudgetAmount,
  parseCartQuantity,
  priceDetails,
  quoteForLine,
  quoteFromSnapshot,
  restockShareUrl,
  rollupCart,
  shareListText,
  snapshotCart,
  stepQuantity,
  stockLevel,
  suggestedRestockQuantity,
  totalLabel,
  unpricedLabel,
  type PriceQuote,
  type SharePayload,
  type SnapshotLine,
} from '../restock';
import type { PantryItem } from '../types';
import type { KrogerNotice } from '../krogerClient';
import { planInventoryUpdate } from '../pantryRestock';
import { colors, radius, space, type as textType } from '../theme';
import { AppShell, type AppTab } from './AppChrome';
import { Icon } from './Icon';
import { KrogerCartPanel } from './KrogerCartPanel';
import { rememberShare } from './SharedRestockList';
import { supabase } from '../lib/supabase';

type SavedLine = {
  id: string;
  pantryItemId: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  barcode: string | null;
  unitPrice: number | null;
  regularPrice: number | null;
  priceMode: string | null;
  dealLabel: string | null;
  productUrl: string | null;
};

type SavedCart = {
  id: string;
  name: string;
  boughtAt: string | null;
  orderedAt: string | null;
  inventoryAppliedAt: string | null;
  countedTotal: number | null;
  sampleTotal: number | null;
  unpricedCount: number | null;
  createdAt: string;
  lines: SavedLine[];
};

type DraftLine = {
  pantryItemId: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  barcode: string | null;
};

type CartController = {
  carts: SavedCart[];
  budget: number | null;
  loading: boolean;
  busy: boolean;
  error: string;
  orderingReady: boolean;
  saveBudget: (amount: number) => Promise<boolean>;
  createCart: (name: string, lines: DraftLine[]) => Promise<string | null>;
  renameCart: (id: string, name: string) => Promise<boolean>;
  setLineQuantity: (cartId: string, lineId: string, quantity: number) => Promise<boolean>;
  removeLine: (cartId: string, lineId: string) => Promise<boolean>;
  addLine: (cartId: string, line: DraftLine) => Promise<boolean>;
  deleteCart: (id: string) => Promise<boolean>;
  markBought: (
    id: string,
    snapshot: { countedTotal: number; sampleTotal: number; unpricedCount: number; lines: SnapshotLine[] },
  ) => Promise<boolean>;
  clearBought: (id: string) => Promise<boolean>;
  markOrdered: (id: string, lines: DraftLine[], pantry: PantryItem[]) => Promise<boolean>;
  createShare: (payload: SharePayload) => Promise<string | null>;
};

type EditorLine = {
  key: string;
  pantryItemId: string | null;
  name: string;
  unit: string | null;
  barcode: string | null;
  quantityText: string;
  haveLabel: string | null;
  frozenQuote: PriceQuote | null;
};

type Screen = { kind: 'list' } | { kind: 'suggested' } | { kind: 'cart'; id: string };

export const PREVIEW_ITEMS: PantryItem[] = [
  fixture('milk', 'Kroger 2% Reduced Fat Milk', 0, 'gal', 'fridge', '0001111041700', 1),
  fixture('peanut', 'Kroger Creamy Peanut Butter', 1, 'jar', 'pantry', '0001111001618', 1),
  fixture('spaghetti', 'Kroger Spaghetti', 0, 'box', 'pantry', '0001111085107', 2),
  fixture('cheddar', 'Shredded cheddar', 0.5, 'bag', 'fridge', '0001111041600', 1),
  fixture('tomatoes', 'Canned diced tomatoes', 0, 'can', 'pantry', null, 2),
  fixture('eggs', 'Kroger Large White Eggs', 2, 'dozen', 'fridge', '0001111060903', 1),
  fixture('rice', 'Long grain rice', 4, 'lb', 'pantry', null, 1),
];

function fixture(
  id: string,
  name: string,
  quantity: number,
  unit: string,
  location: string,
  barcode: string | null,
  lowStockAt: number,
): PantryItem {
  return {
    id,
    user_id: 'preview',
    name,
    quantity,
    unit,
    location,
    barcode,
    expires_on: null,
    low_stock_at: lowStockAt,
    created_at: '2026-12-01T00:00:00.000Z',
  };
}

export function RestockCarts({
  pantryItems,
  zip,
  krogerNotice = null,
  krogerRefresh = 0,
  priceRefresh = 0,
  onInventoryApplied,
}: {
  pantryItems: PantryItem[];
  zip: string;
  krogerNotice?: KrogerNotice;
  krogerRefresh?: number;
  priceRefresh?: number;
  onInventoryApplied?: () => void;
}) {
  const controller = useSupabaseRestock(onInventoryApplied);
  return (
    <RestockCartsView
      controller={controller}
      krogerNotice={krogerNotice}
      krogerRefresh={krogerRefresh}
      pantryItems={pantryItems}
      priceRefresh={priceRefresh}
      zip={zip}
    />
  );
}

export function RestockPreview({
  krogerNotice = null,
  krogerRefresh = 0,
}: {
  krogerNotice?: KrogerNotice;
  krogerRefresh?: number;
} = {}) {
  const [zip, setZip] = useState('45202');
  const [tab, setTab] = useState<AppTab>('shopping');
  const [priceRefresh, setPriceRefresh] = useState(0);
  const [pantryItems, setPantryItems] = useState(PREVIEW_ITEMS);
  const controller = usePreviewRestock((lines) => {
    setPantryItems((current) => applyPreviewInventory(current, lines));
  });
  const restockCount = pantryItems.filter((item) => stockLevel(item.quantity, item.low_stock_at) !== 'ok').length;
  return (
    <AppShell
      onChange={setTab}
      onSync={() => setPriceRefresh((value) => value + 1)}
      restockCount={restockCount}
      subtitle="Sample preview"
      tab={tab}
    >
      {tab !== 'shopping' ? (
        <ScrollView contentContainerStyle={styles.previewIntro}>
          <Text style={styles.banner}>
            Sample preview, not your pantry. Prices use the same lookup as the app. Without Kroger credentials they are labeled Sample and are not counted as spending.
          </Text>
          {tab === 'pantry' ? (
            <Text style={styles.hint}>Sign in to use your pantry. This preview fills Shopping with sample items.</Text>
          ) : (
            <Text style={styles.hint}>
              Sign in to connect Kroger, save a ZIP on this phone, and edit the monthly budget. This preview keeps the ZIP on Shopping.
            </Text>
          )}
        </ScrollView>
      ) : (
        <View style={styles.fill}>
          <RestockCartsView
            header={
              <View>
                <Text style={styles.banner}>
                  Sample preview, not your pantry. Prices use the same lookup as the app. Without Kroger credentials they are labeled Sample and are not counted as spending.
                </Text>
                <Text style={styles.zipLabel}>Prices near</Text>
                <TextInput
                  accessibilityLabel="ZIP code for Kroger"
                  keyboardType="number-pad"
                  maxLength={5}
                  onChangeText={(value) => setZip(value.replace(/\D/g, '').slice(0, 5))}
                  placeholder="ZIP code for Kroger"
                  placeholderTextColor={colors.outline}
                  style={styles.input}
                  value={zip}
                />
              </View>
            }
            controller={controller}
            krogerNotice={krogerNotice}
            krogerRefresh={krogerRefresh}
            pantryItems={pantryItems}
            priceRefresh={priceRefresh}
            zip={zip}
          />
        </View>
      )}
    </AppShell>
  );
}

function RestockCartsView({
  controller,
  pantryItems,
  zip,
  krogerNotice,
  krogerRefresh,
  priceRefresh,
  header = null,
}: {
  controller: CartController;
  pantryItems: PantryItem[];
  zip: string;
  krogerNotice: KrogerNotice;
  krogerRefresh: number;
  priceRefresh: number;
  header?: ReactNode;
}) {
  const [screen, setScreen] = useState<Screen>({ kind: 'list' });
  const [removed, setRemoved] = useState<string[]>([]);
  const [added, setAdded] = useState<string[]>([]);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [budgetDraft, setBudgetDraft] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const budgetText = budgetDraft ?? (controller.budget == null ? '' : quantityToInput(controller.budget));
  const visibleScreen =
    screen.kind === 'cart' && !controller.carts.some((cart) => cart.id === screen.id) ? { kind: 'list' as const } : screen;

  const suggestion = suggestionLines(pantryItems, removed, added, quantities);

  async function saveBudget() {
    const amount = parseBudgetAmount(budgetText);
    if (amount == null) {
      setFormError('Enter a monthly budget of zero or more.');
      return;
    }
    setFormError('');
    const saved = await controller.saveBudget(amount);
    if (saved) setBudgetDraft(null);
  }

  if (controller.loading) {
    return <ActivityIndicator color="#2f6b4f" style={styles.loader} />;
  }

  if (visibleScreen.kind !== 'list') {
    const cart = visibleScreen.kind === 'cart' ? controller.carts.find((item) => item.id === visibleScreen.id) : null;
    const lines = visibleScreen.kind === 'suggested' ? suggestion : cart ? savedLines(cart, quantities) : [];
    return (
      <CartEditor
        key={visibleScreen.kind === 'cart' ? visibleScreen.id : 'suggested'}
        boughtAt={cart?.boughtAt ?? null}
        busy={controller.busy}
        budget={controller.budget}
        boughtCarts={controller.carts}
        canDelete={visibleScreen.kind === 'cart'}
        canMarkBought={visibleScreen.kind === 'cart'}
        canSaveNew={visibleScreen.kind === 'suggested'}
        error={formError || controller.error}
        initialName={cart?.name ?? defaultCartName()}
        lines={lines}
        onAdd={(item) => {
          if (visibleScreen.kind === 'suggested') {
            setAdded((current) => (current.includes(item.id) ? current : [...current, item.id]));
            setRemoved((current) => current.filter((id) => id !== item.id));
            return;
          }
          if (!cart || cartIsClosed(cart)) return;
          const quantity = suggestedRestockQuantity(item.quantity, item.low_stock_at);
          void controller.addLine(cart.id, {
            pantryItemId: item.id,
            name: item.name,
            quantity,
            unit: item.unit,
            barcode: item.barcode,
          });
        }}
        onBack={() => {
          setFormError('');
          setScreen({ kind: 'list' });
        }}
        onClearBought={cart?.boughtAt ? () => controller.clearBought(cart.id) : undefined}
        onDelete={cart ? () => controller.deleteCart(cart.id) : undefined}
        onMarkBought={
          cart
            ? (snapshot) => controller.markBought(cart.id, snapshot)
            : undefined
        }
        onQuantity={(key, value) => setQuantities((current) => ({ ...current, [key]: value }))}
        onQuantityCommit={
          cart && !cartIsClosed(cart)
            ? (key, value) => {
                const quantity = parseCartQuantity(value);
                if (quantity == null) return;
                void controller.setLineQuantity(cart.id, key, quantity);
              }
            : undefined
        }
        onRemove={(key) => {
          if (visibleScreen.kind === 'suggested') {
            setRemoved((current) => (current.includes(key) ? current : [...current, key]));
            setAdded((current) => current.filter((id) => id !== key));
            return;
          }
          if (!cart || cartIsClosed(cart)) return;
          void controller.removeLine(cart.id, key);
        }}
        onRename={cart && !cartIsClosed(cart) ? (name) => controller.renameCart(cart.id, name) : undefined}
        onSaveNew={async (name) => {
          const draft = draftLines(lines);
          if (!draft) {
            setFormError('Enter a quantity greater than zero for every item.');
            return;
          }
          setFormError('');
          const id = await controller.createCart(name, draft);
          if (!id) return;
          setRemoved([]);
          setAdded([]);
          setQuantities({});
          setScreen({ kind: 'cart', id });
        }}
        onMarkOrdered={
          cart && !cart.orderedAt
            ? (lines) => controller.markOrdered(cart.id, lines, pantryItems)
            : undefined
        }
        onShare={controller.createShare}
        pantryItems={pantryItems}
        orderedAt={cart?.orderedAt ?? null}
        orderingReady={controller.orderingReady}
        readOnly={Boolean(cart && cartIsClosed(cart))}
        krogerNotice={krogerNotice}
        krogerRefresh={krogerRefresh}
        header={header}
        priceRefresh={priceRefresh}
        zip={zip}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled" style={styles.list}>
      {header}
      {krogerNotice ? (
        <Text accessibilityRole="alert" style={krogerNotice.ok ? styles.hint : styles.error}>
          {krogerNotice.text}
        </Text>
      ) : null}
      {controller.error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {controller.error}
        </Text>
      ) : null}
      {formError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {formError}
        </Text>
      ) : null}
      <BudgetEditor
        budget={controller.budget}
        busy={controller.busy}
        onChange={setBudgetDraft}
        onSave={() => void saveBudget()}
        text={budgetText}
      />
      <SuggestionSummary
        budget={controller.budget}
        carts={controller.carts}
        lines={suggestion}
        onOpen={() => setScreen({ kind: 'suggested' })}
        onReset={() => {
          setRemoved([]);
          setAdded([]);
          setQuantities({});
        }}
        priceRefresh={priceRefresh}
        zip={zip}
      />
      <SavedCartList
        carts={controller.carts}
        orderingReady={controller.orderingReady}
        onCreate={async (name) => {
          const id = await controller.createCart(name, []);
          if (id) setScreen({ kind: 'cart', id });
        }}
        onOpen={(id) => setScreen({ kind: 'cart', id })}
      />
    </ScrollView>
  );
}

function suggestionLines(
  items: PantryItem[],
  removed: string[],
  added: string[],
  quantities: Record<string, string>,
): EditorLine[] {
  const removedSet = new Set(removed);
  const low = items.filter((item) => stockLevel(item.quantity, item.low_stock_at) !== 'ok' && !removedSet.has(item.id));
  const extras = items.filter((item) => added.includes(item.id) && !low.some((row) => row.id === item.id));
  return [...low, ...extras].map((item) => ({
    key: item.id,
    pantryItemId: item.id,
    name: item.name,
    unit: item.unit,
    barcode: item.barcode,
    quantityText:
      quantities[item.id] ?? quantityToInput(suggestedRestockQuantity(item.quantity, item.low_stock_at)),
    haveLabel: haveLabel(item),
    frozenQuote: null,
  }));
}

function savedLines(cart: SavedCart, quantities: Record<string, string>): EditorLine[] {
  return cart.lines.map((line) => ({
    key: line.id,
    pantryItemId: line.pantryItemId,
    name: line.name,
    unit: line.unit,
    barcode: line.barcode,
    quantityText: quantities[line.id] ?? quantityToInput(line.quantity),
    haveLabel: null,
    frozenQuote: cart.boughtAt
      ? quoteFromSnapshot({
          unitPrice: line.unitPrice,
          regularPrice: line.regularPrice,
          priceMode: line.priceMode,
          dealLabel: line.dealLabel,
          productUrl: line.productUrl,
        })
      : null,
  }));
}

function haveLabel(item: PantryItem): string {
  const level = stockLevel(item.quantity, item.low_stock_at);
  const have = quantityToInput(item.quantity);
  if (level === 'out') return 'Out of stock';
  if (level === 'low') return `${have} left`;
  return `Have ${have}`;
}

function draftLines(lines: EditorLine[]): DraftLine[] | null {
  const draft: DraftLine[] = [];
  for (const line of lines) {
    const quantity = parseCartQuantity(line.quantityText);
    if (quantity == null) return null;
    draft.push({
      pantryItemId: line.pantryItemId,
      name: line.name,
      quantity,
      unit: line.unit,
      barcode: line.barcode,
    });
  }
  return draft;
}

function BudgetEditor({
  text,
  budget,
  busy,
  onChange,
  onSave,
}: {
  text: string;
  budget: number | null;
  busy: boolean;
  onChange: (value: string) => void;
  onSave: () => void;
}) {
  return (
    <View style={styles.card} testID="budget-card">
      <Text style={styles.fieldLabel}>Monthly budget</Text>
      <Text style={styles.budgetFigure}>{budget == null ? 'Not set' : `$${budget.toFixed(2)}`}</Text>
      <TextInput
        accessibilityLabel="Monthly grocery budget"
        keyboardType="decimal-pad"
        onChangeText={onChange}
        placeholder="Dollars"
        placeholderTextColor={colors.outline}
        style={styles.input}
        value={text}
      />
      <PrimaryButton disabled={busy} label={busy ? 'Saving…' : 'Save budget'} onPress={onSave} />
    </View>
  );
}

function SuggestionSummary({
  lines,
  budget,
  carts,
  zip,
  priceRefresh,
  onOpen,
  onReset,
}: {
  lines: EditorLine[];
  budget: number | null;
  carts: SavedCart[];
  zip: string;
  priceRefresh: number;
  onOpen: () => void;
  onReset: () => void;
}) {
  const barcodeKey = barcodeKeyFor(lines);
  const lookups = useQuotes(barcodeKey, zip, 0, priceRefresh);
  const priced = pricedFrom(lines, lookups.values, lookups.ready);
  const budgetView = describeBudget({
    monthlyBudget: budget,
    bought: carts.map(budgetCart),
    active: activeFrom(priced.rollup, null),
  });

  if (lines.length === 0) return null;

  return (
    <View style={styles.stapleCard}>
      <View style={styles.splitText}>
        <Text style={styles.itemName}>Low pantry staples</Text>
        <Text style={styles.muted}>
          {lines.length} {lines.length === 1 ? 'item' : 'items'} to restock
          {budgetView.remaining != null && budgetView.over ? ' · over budget' : ''}
        </Text>
      </View>
      <Pressable accessibilityRole="button" onPress={onOpen} style={styles.autoFill}>
        <Icon color={colors.primary} name="auto_awesome" size={18} />
        <Text style={styles.autoFillLabel}>Auto-fill</Text>
      </Pressable>
      <Pressable accessibilityRole="button" onPress={onReset} style={styles.textButton}>
        <Text style={styles.textButtonLabel}>Reset</Text>
      </Pressable>
      <View testID="budget-summary" />
    </View>
  );
}

function SavedCartList({
  carts,
  orderingReady,
  onOpen,
  onCreate,
}: {
  carts: SavedCart[];
  orderingReady: boolean;
  onOpen: (id: string) => void;
  onCreate: (name: string) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const open = carts.filter((cart) => !cart.orderedAt && !cart.boughtAt);
  const finished = carts.filter((cart) => cart.orderedAt || cart.boughtAt);
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>In progress</Text>
      {!orderingReady ? (
        <Text style={styles.hint}>Cart status needs the latest database update before a cart can be marked ordered.</Text>
      ) : null}
      {open.length === 0 ? <Text style={styles.hint}>No carts in progress.</Text> : null}
      {open.map((cart) => (
        <CartCard cart={cart} key={cart.id} onOpen={onOpen} />
      ))}
      <TextInput
        accessibilityLabel="New cart name"
        onChangeText={setName}
        placeholder="New cart name"
        placeholderTextColor={colors.outline}
        style={styles.input}
        value={name}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          const trimmed = name.trim();
          if (!trimmed || trimmed.length > 80) {
            setError('Enter a cart name of 80 characters or less.');
            return;
          }
          setError('');
          setName('');
          onCreate(trimmed);
        }}
        style={styles.textButton}
      >
        <Text style={styles.textButtonLabel}>Create empty cart</Text>
      </Pressable>
      {finished.length > 0 ? (
        <View style={styles.orderedSection}>
          <Text style={styles.sectionTitle}>Ordered</Text>
          {finished.map((cart) => (
            <CartCard cart={cart} key={cart.id} onOpen={onOpen} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function CartCard({ cart, onOpen }: { cart: SavedCart; onOpen: (id: string) => void }) {
  const ordered = Boolean(cart.orderedAt);
  const bought = Boolean(cart.boughtAt);
  const status = ordered ? 'Ordered' : bought ? 'Bought' : 'In progress';
  return (
    <Pressable accessibilityRole="button" onPress={() => onOpen(cart.id)} style={styles.cartRow}>
      <View style={styles.splitText}>
        <Text style={styles.itemName}>{cart.name}</Text>
        <Text style={styles.muted}>{cartSummary(cart)}</Text>
      </View>
      <Text style={[styles.statusPill, ordered || bought ? styles.statusDone : styles.statusOpen]}>{status}</Text>
    </Pressable>
  );
}

function BudgetPill({
  remaining,
  liveTotal,
  sample,
}: {
  remaining: number | null;
  liveTotal: number;
  sample: boolean;
}) {
  if (remaining == null) {
    return sample ? <Text style={styles.statusPill}>Sample</Text> : null;
  }
  const left = remaining - (sample ? 0 : liveTotal);
  const over = left < 0;
  return (
    <Text style={[styles.statusPill, over ? styles.statusOver : styles.statusOpen]}>
      {over ? `+$${Math.abs(left).toFixed(2)} over` : `$${left.toFixed(2)} left`}
    </Text>
  );
}

function shortBudgetLine(
  view: { remaining: number | null; over: boolean },
  liveTotal: number,
  sample: boolean,
): string {
  if (view.remaining == null) return 'No monthly budget yet.';
  if (sample && liveTotal <= 0) return 'Sample prices are not counted.';
  const left = view.remaining - liveTotal;
  if (left < 0) return `Over by $${Math.abs(left).toFixed(2)}.`;
  return `$${left.toFixed(2)} left after this cart.`;
}

function cartIsClosed(cart: { boughtAt: string | null; orderedAt: string | null }): boolean {
  return Boolean(cart.boughtAt || cart.orderedAt);
}

function cartSummary(cart: SavedCart): string {
  const count = `${cart.lines.length} item${cart.lines.length === 1 ? '' : 's'}`;
  if (!cart.boughtAt) return count;
  const date = new Date(cart.boughtAt).toLocaleDateString();
  const counted = Number(cart.countedTotal ?? 0);
  if (counted > 0) return `${count} · Bought ${date} · ${formatCounted(counted)} counted`;
  if (Number(cart.sampleTotal ?? 0) > 0) return `${count} · Bought ${date} · sample prices not counted`;
  return `${count} · Bought ${date} · no price counted`;
}

function formatCounted(amount: number): string {
  return `$${amount.toFixed(2)}`;
}

function CartEditor({
  lines,
  initialName,
  boughtAt,
  orderedAt,
  orderingReady,
  readOnly,
  canSaveNew,
  canMarkBought,
  canDelete,
  budget,
  boughtCarts,
  pantryItems,
  zip,
  busy,
  error,
  onBack,
  onQuantity,
  onQuantityCommit,
  onRemove,
  onAdd,
  onRename,
  onSaveNew,
  onMarkBought,
  onClearBought,
  onDelete,
  onMarkOrdered,
  onShare,
  krogerNotice,
  krogerRefresh,
  priceRefresh,
  header,
}: {
  lines: EditorLine[];
  initialName: string;
  boughtAt: string | null;
  orderedAt: string | null;
  orderingReady: boolean;
  readOnly: boolean;
  canSaveNew: boolean;
  canMarkBought: boolean;
  canDelete: boolean;
  budget: number | null;
  boughtCarts: SavedCart[];
  pantryItems: PantryItem[];
  zip: string;
  busy: boolean;
  error: string;
  onBack: () => void;
  onQuantity: (key: string, value: string) => void;
  onQuantityCommit?: (key: string, value: string) => void;
  onRemove: (key: string) => void;
  onAdd: (item: PantryItem) => void;
  onRename?: (name: string) => Promise<boolean> | void;
  onSaveNew?: (name: string) => Promise<void>;
  onMarkBought?: (
    snapshot: { countedTotal: number; sampleTotal: number; unpricedCount: number; lines: SnapshotLine[] },
  ) => Promise<boolean>;
  onClearBought?: () => Promise<boolean>;
  onDelete?: () => Promise<boolean>;
  onMarkOrdered?: (lines: DraftLine[]) => Promise<boolean>;
  onShare: (payload: SharePayload) => Promise<string | null>;
  krogerNotice: KrogerNotice;
  krogerRefresh: number;
  priceRefresh: number;
  header?: ReactNode;
}) {
  const [name, setName] = useState(initialName);
  const [confirm, setConfirm] = useState<'buy' | 'delete' | 'undo' | null>(null);
  const [adding, setAdding] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [localError, setLocalError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const lookups = useQuotes(barcodeKeyFor(lines), zip, attempt, priceRefresh);
  const priced = pricedFrom(lines, lookups.values, lookups.ready);
  const present = new Set(lines.map((line) => line.pantryItemId).filter((id): id is string => Boolean(id)));
  const choices = pantryItems.filter((item) => !present.has(item.id));
  const budgetView = describeBudget({
    monthlyBudget: budget,
    bought: boughtCarts.map(budgetCart),
    active: activeFrom(priced.rollup, boughtAt),
  });
  const sample = priced.quotes.some((quote) => quote.mode === 'sample');
  const store = priced.quotes.find((quote) => quote.storeLabel)?.storeLabel ?? null;

  async function share() {
    if (priced.invalid) {
      setLocalError('Enter a quantity greater than zero for every item.');
      return;
    }
    setLocalError('');
    const payload = buildSharePayload({
      title: name.trim() || 'Restock list',
      lines: priced.rows.map((row) => ({
        name: row.line.name,
        quantity: row.quantity,
        unit: row.line.unit,
        barcode: row.line.barcode,
        quote: row.quote,
      })),
    });
    const url = await onShare(payload);
    if (url) {
      setShareUrl(url);
      setCopied(false);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.listContent} keyboardShouldPersistTaps="handled" style={styles.list}>
      {header}
      <Pressable accessibilityRole="button" onPress={onBack} style={styles.back}>
        <Text style={styles.textButtonLabel}>Back to carts</Text>
      </Pressable>
      <TextInput
        accessibilityLabel="Cart name"
        editable={!readOnly && !busy}
        onBlur={() => {
          if (onRename && name.trim() && name.trim() !== initialName) void onRename(name.trim());
        }}
        onChangeText={setName}
        placeholder="Cart name"
        placeholderTextColor="#7d857e"
        style={styles.input}
        value={name}
      />
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
      {localError ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {localError}
        </Text>
      ) : null}
      <View style={styles.totalCard} testID="cart-total">
        <View style={styles.split}>
          <View style={styles.splitText}>
            <Text style={styles.fieldLabel}>Estimated cart total</Text>
            <Text style={styles.totalValue}>{totalLabel(priced.rollup)}</Text>
            <Text style={styles.muted}>
              {lines.length} {lines.length === 1 ? 'item' : 'items'}
              {store ? ` · ${store}` : ''}
            </Text>
          </View>
          <BudgetPill liveTotal={priced.rollup.liveTotal} remaining={budgetView.remaining} sample={sample} />
        </View>
        {budget != null && budget > 0 ? (
          <View style={styles.meter}>
            <View
              style={[
                styles.meterFill,
                {
                  backgroundColor: budgetView.over ? colors.error : colors.primary,
                  width: `${Math.min(100, Math.round((priced.rollup.liveTotal / budget) * 100))}%`,
                },
              ]}
            />
          </View>
        ) : null}
        {unpricedLabel(priced.rollup.unpricedCount) ? (
          <Text style={styles.muted}>{unpricedLabel(priced.rollup.unpricedCount)}</Text>
        ) : null}
        {zip.trim().length < 5 ? <Text style={styles.hint}>Add a ZIP in Settings for a nearby store.</Text> : null}
      </View>
      {sample ? <Text style={styles.banner}>Sample prices, not live Kroger prices.</Text> : null}
      <View testID="budget-tracker">
        <Text style={styles.hint}>{shortBudgetLine(budgetView, priced.rollup.liveTotal, sample)}</Text>
      </View>
      {priced.rollup.pendingCount > 0 ? (
        <Pressable accessibilityRole="button" onPress={() => setAttempt((value) => value + 1)}>
          <Text style={styles.textButtonLabel}>Prices are still loading</Text>
        </Pressable>
      ) : null}
      {!canSaveNew && !orderedAt ? (
        <KrogerCartPanel
          invalid={priced.invalid}
          items={priced.rows.map((row) => ({
            name: row.line.name,
            barcode: row.line.barcode,
            quantity: row.quantity,
          }))}
          notice={krogerNotice}
          onAdded={
            onMarkOrdered
              ? async () => {
                  const draft = draftLines(lines);
                  if (!draft) return;
                  const ok = await onMarkOrdered(draft);
                  if (!ok) throw new Error('The cart was sent, but the pantry was not updated.');
                }
              : undefined
          }
          refreshKey={krogerRefresh}
          totalText={totalLabel(priced.rollup)}
        />
      ) : null}
      {orderedAt ? <Text style={styles.hint}>Ordered. These quantities were added to the pantry.</Text> : null}
      {lines.map((line) => {
        const row = priced.rows.find((item) => item.line.key === line.key);
        const quote = row?.quote ?? quoteForLine({ hasBarcode: false, status: 'missing', offer: null });
        return (
          <CartLine
            key={line.key}
            line={line}
            onQuantity={onQuantity}
            onQuantityCommit={onQuantityCommit}
            onRemove={onRemove}
            quote={quote}
            readOnly={readOnly}
          />
        );
      })}
      {lines.length === 0 ? <Text style={styles.hint}>This cart is empty. Add a pantry item below.</Text> : null}
      {!readOnly ? (
        <View style={styles.card}>
          <Pressable accessibilityRole="button" onPress={() => setAdding((value) => !value)}>
            <Text style={styles.textButtonLabel}>{adding ? 'Hide pantry items' : 'Add a pantry item'}</Text>
          </Pressable>
          {adding
            ? choices.map((item) => (
                <Pressable
                  accessibilityRole="button"
                  key={item.id}
                  onPress={() => onAdd(item)}
                  style={styles.compactRow}
                >
                  <Text style={styles.itemName}>{item.name}</Text>
                  <Text style={styles.muted}>{haveLabel(item)}</Text>
                </Pressable>
              ))
            : null}
          {adding && choices.length === 0 ? <Text style={styles.hint}>Every pantry item is already in this cart.</Text> : null}
        </View>
      ) : null}
      <View style={styles.card} testID="cart-link">
        <Text style={styles.itemName}>List link</Text>
        <Text style={styles.hint}>Does not add items to Kroger.</Text>
        <PrimaryButton disabled={busy || lines.length === 0} label={busy ? 'Working…' : 'Create list link'} onPress={() => void share()} />
        {shareUrl ? (
          <>
            <TextInput accessibilityLabel="Restock list link" editable={false} multiline style={styles.linkField} value={shareUrl} />
            <Pressable
              accessibilityRole="button"
              onPress={() => void copyText(shareUrl).then((ok) => setCopied(ok))}
              style={styles.textButton}
            >
              <Text style={styles.textButtonLabel}>{copied ? 'Copied' : 'Copy link'}</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      {canSaveNew && onSaveNew ? (
        <PrimaryButton disabled={busy || lines.length === 0} label="Save cart" onPress={() => void onSaveNew(name.trim() || defaultCartName())} />
      ) : null}
      {onMarkOrdered && !orderedAt && !canSaveNew ? (
        <Pressable
          accessibilityRole="button"
          disabled={busy || lines.length === 0 || !orderingReady}
          onPress={() => {
            const draft = draftLines(lines);
            if (!draft) {
              setLocalError('Enter a quantity greater than zero for every item.');
              return;
            }
            void onMarkOrdered(draft);
          }}
          style={styles.textButton}
        >
          <Text style={styles.textButtonLabel}>{orderingReady ? 'Mark ordered' : 'Ordering needs a database update'}</Text>
        </Pressable>
      ) : null}
      {canMarkBought && onMarkBought && !readOnly ? (
        confirm === 'buy' ? (
          <View style={styles.card}>
            <Text style={styles.hint}>Counts live prices this month. Sample prices are skipped.</Text>
            <PrimaryButton
              disabled={busy || priced.rollup.pendingCount > 0}
              label="Confirm bought"
              onPress={() => {
                const shot = snapshotCart(priced.rows.map((row) => ({ id: row.line.key, quantity: row.quantity, quote: row.quote })));
                if (!shot.ok) {
                  setLocalError(shot.message);
                  return;
                }
                void onMarkBought(shot).then((ok) => {
                  if (ok) setConfirm(null);
                });
              }}
            />
          </View>
        ) : (
          <PrimaryButton disabled={busy || lines.length === 0} label="Mark as bought" onPress={() => setConfirm('buy')} />
        )
      ) : null}
      {readOnly && onClearBought ? (
        <Pressable accessibilityRole="button" onPress={() => void onClearBought()} style={styles.textButton}>
          <Text style={styles.textButtonLabel}>Not bought yet</Text>
        </Pressable>
      ) : null}
      {canDelete && onDelete ? (
        confirm === 'delete' ? (
          <Pressable accessibilityRole="button" onPress={() => void onDelete()} style={styles.textButton}>
            <Text style={styles.removeLabel}>Confirm delete</Text>
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setConfirm('delete')} style={styles.textButton}>
            <Text style={styles.removeLabel}>Delete cart</Text>
          </Pressable>
        )
      ) : null}
    </ScrollView>
  );
}

function CartLine({
  line,
  quote,
  readOnly,
  onQuantity,
  onQuantityCommit,
  onRemove,
}: {
  line: EditorLine;
  quote: PriceQuote;
  readOnly: boolean;
  onQuantity: (key: string, value: string) => void;
  onQuantityCommit?: (key: string, value: string) => void;
  onRemove: (key: string) => void;
}) {
  const details = priceDetails(quote);
  const quantity = parseCartQuantity(line.quantityText);
  const extension = quantity == null ? null : extensionLabel(quantity, quote);
  const link = krogerDestination({ productUrl: quote.productUrl, barcode: line.barcode, name: line.name });
  return (
    <View style={styles.itemCard}>
      <View style={styles.split}>
        <View style={styles.splitText}>
          <Text style={styles.itemName}>{line.name}</Text>
          {line.haveLabel ? <Text style={styles.muted}>{line.haveLabel}</Text> : null}
        </View>
        {readOnly ? null : (
          <Pressable accessibilityLabel={`Remove ${line.name}`} accessibilityRole="button" onPress={() => onRemove(line.key)}>
            <Icon color={colors.onSurfaceVariant} name="delete" size={20} />
          </Pressable>
        )}
      </View>
      {quote.pending ? <ActivityIndicator color={colors.primary} style={styles.inlineLoader} /> : null}
      <View style={styles.split}>
        <View style={styles.splitText}>
          {details.each ? (
            <Text style={styles.price}>
              {details.each}
              {extension && quantity !== 1 ? ` · ${extension}` : ''}
            </Text>
          ) : quote.pending ? null : (
            <Text style={styles.muted}>{quote.message ?? 'No price'}</Text>
          )}
          {details.deal ? <Text style={styles.deal}>{details.deal}</Text> : null}
          {details.savings ? <Text style={styles.savings}>{details.savings}</Text> : null}
          {details.regular ? <Text style={styles.was}>{details.regular}</Text> : null}
        </View>
        {readOnly ? (
          <Text style={styles.muted}>
            {line.quantityText}
            {line.unit ? ` ${line.unit}` : ''}
          </Text>
        ) : (
          <View style={styles.stepper}>
            <Pressable
              accessibilityLabel={`Decrease quantity for ${line.name}`}
              accessibilityRole="button"
              onPress={() => {
                const current = parseCartQuantity(line.quantityText) ?? 1;
                const next = quantityToInput(stepQuantity(current, -1));
                onQuantity(line.key, next);
                onQuantityCommit?.(line.key, next);
              }}
              style={styles.step}
            >
              <Icon color={colors.onSurface} name="remove" size={18} />
            </Pressable>
            <TextInput
              accessibilityLabel={`Quantity for ${line.name}`}
              keyboardType="decimal-pad"
              onBlur={() => onQuantityCommit?.(line.key, line.quantityText)}
              onChangeText={(value) => onQuantity(line.key, value)}
              style={styles.qtyInput}
              value={line.quantityText}
            />
            <Pressable
              accessibilityLabel={`Increase quantity for ${line.name}`}
              accessibilityRole="button"
              onPress={() => {
                const current = parseCartQuantity(line.quantityText) ?? 1;
                const next = quantityToInput(stepQuantity(current, 1));
                onQuantity(line.key, next);
                onQuantityCommit?.(line.key, next);
              }}
              style={[styles.step, styles.stepPlus]}
            >
              <Icon color={colors.onPrimary} name="add" size={18} />
            </Pressable>
          </View>
        )}
      </View>
      {quantity == null ? <Text style={styles.error}>Enter a quantity greater than zero.</Text> : null}
      <Pressable accessibilityRole="link" onPress={() => openExternal(link.href)}>
        <Text style={styles.link}>{link.label}</Text>
      </Pressable>
    </View>
  );
}

function budgetCart(cart: SavedCart) {
  return { boughtAt: cart.boughtAt, countedTotal: cart.countedTotal };
}

function activeFrom(rollup: ReturnType<typeof rollupCart>, boughtAt: string | null) {
  return {
    boughtAt,
    liveTotal: rollup.liveTotal,
    sampleTotal: rollup.sampleTotal,
    hasSample: rollup.hasSample,
    pending: rollup.pendingCount > 0,
  };
}

function pricedFrom(lines: EditorLine[], lookups: Record<string, PriceLookupState>, ready: boolean) {
  const rows: { line: EditorLine; quantity: number; quote: PriceQuote }[] = [];
  const quotes: PriceQuote[] = [];
  let invalid = false;
  for (const line of lines) {
    const quote = line.frozenQuote ?? liveQuote(line.barcode, lookups, ready);
    quotes.push(quote);
    const quantity = parseCartQuantity(line.quantityText);
    if (quantity == null) {
      invalid = true;
      continue;
    }
    rows.push({ line, quantity, quote });
  }
  return { rows, quotes, invalid, rollup: rollupCart(rows) };
}

function liveQuote(barcode: string | null, lookups: Record<string, PriceLookupState>, ready: boolean): PriceQuote {
  if (!barcode || !/^\d{8,14}$/.test(barcode)) {
    return quoteForLine({ hasBarcode: false, status: 'missing', offer: null });
  }
  const state = lookups[barcode];
  if (!ready || !state) return quoteForLine({ hasBarcode: true, status: 'loading', offer: null });
  if (state.status === 'error') {
    return quoteForLine({ hasBarcode: true, status: 'error', offer: null, errorMessage: state.message });
  }
  if (state.status !== 'ready') return quoteForLine({ hasBarcode: true, status: 'loading', offer: null });
  const offer = state.result.retailers.find((row) => row.retailer === 'kroger') ?? null;
  return quoteForLine({ hasBarcode: true, status: 'ready', offer });
}

function barcodeKeyFor(lines: EditorLine[]): string {
  return [...new Set(lines.filter((line) => !line.frozenQuote && line.barcode && /^\d{8,14}$/.test(line.barcode)).map((line) => line.barcode as string))]
    .sort()
    .join(',');
}

function useQuotes(barcodeKey: string, zip: string, attempt = 0, refreshKey = 0) {
  const requestKey = `${attempt}|${refreshKey}|${zip}|${barcodeKey}`;
  const [quotes, setQuotes] = useState<{ key: string; values: Record<string, PriceLookupState> }>({ key: '', values: {} });
  useEffect(() => {
    if (!barcodeKey) return undefined;
    let cancelled = false;
    const codes = barcodeKey.split(',');
    void Promise.all(codes.map(async (code) => [code, await fetchPriceLookup(code, zip)] as const)).then((rows) => {
      if (cancelled) return;
      setQuotes({ key: requestKey, values: Object.fromEntries(rows) });
    });
    return () => {
      cancelled = true;
    };
  }, [barcodeKey, requestKey, zip]);
  const ready = barcodeKey === '' || quotes.key === requestKey;
  return { values: ready ? quotes.values : {}, ready };
}

function PrimaryButton({ disabled, label, onPress }: { disabled: boolean; label: string; onPress: () => void }) {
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

async function copyText(value: string): Promise<boolean> {
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      return false;
    }
  }
  try {
    await Share.share({ message: value });
    return true;
  } catch {
    return false;
  }
}

function openExternal(url: string) {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
    return;
  }
  void Linking.openURL(url);
}

function useSupabaseRestock(onInventoryApplied?: () => void): CartController {
  const [carts, setCarts] = useState<SavedCart[]>([]);
  const [budget, setBudget] = useState<number | null>(null);
  const [orderingReady, setOrderingReady] = useState(true);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    const result = await fetchRestock();
    setCarts(result.carts);
    setBudget(result.budget);
    setOrderingReady(result.orderingReady);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchRestock()
      .then((result) => {
        if (cancelled) return;
        setCarts(result.carts);
        setBudget(result.budget);
        setOrderingReady(result.orderingReady);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load carts.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function guard<T>(work: () => Promise<T>, fallback: T, reload = true): Promise<T> {
    setBusy(true);
    setError('');
    try {
      const result = await work();
      if (reload) await refresh();
      return result;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      return fallback;
    } finally {
      setBusy(false);
    }
  }

  return {
    carts,
    budget,
    loading,
    busy,
    error,
    orderingReady,
    saveBudget: (amount) =>
      guard(async () => {
        const userId = await requireUserId();
        const { error: saveError } = await supabase.from('grocery_budgets').upsert({
          user_id: userId,
          monthly_amount: amount,
          updated_at: new Date().toISOString(),
        });
        if (saveError) throw new Error(friendlyError(saveError.message));
        return true;
      }, false),
    createCart: (name, lines) =>
      guard(async () => {
        const trimmed = cleanName(name);
        const { data, error: insertError } = await supabase.from('restock_carts').insert({ name: trimmed }).select('id').single();
        if (insertError) throw new Error(friendlyError(insertError.message));
        const id = String(data.id);
        if (lines.length > 0) {
          const { error: itemError } = await supabase.from('restock_cart_items').insert(lines.map((line) => lineInsert(id, line)));
          if (itemError) {
            await supabase.from('restock_carts').delete().eq('id', id);
            throw new Error(friendlyError(itemError.message));
          }
        }
        return id;
      }, null),
    renameCart: (id, name) =>
      guard(async () => {
        const { error: updateError } = await supabase.from('restock_carts').update({ name: cleanName(name) }).eq('id', id);
        if (updateError) throw new Error(friendlyError(updateError.message));
        return true;
      }, false),
    setLineQuantity: (cartId, lineId, quantity) =>
      guard(async () => {
        const { error: updateError } = await supabase
          .from('restock_cart_items')
          .update({ quantity })
          .eq('id', lineId)
          .eq('cart_id', cartId);
        if (updateError) throw new Error(friendlyError(updateError.message));
        return true;
      }, false),
    removeLine: (cartId, lineId) =>
      guard(async () => {
        const { error: deleteError } = await supabase.from('restock_cart_items').delete().eq('id', lineId).eq('cart_id', cartId);
        if (deleteError) throw new Error(friendlyError(deleteError.message));
        return true;
      }, false),
    addLine: (cartId, line) =>
      guard(async () => {
        const { error: insertError } = await supabase.from('restock_cart_items').insert(lineInsert(cartId, line));
        if (insertError) throw new Error(friendlyError(insertError.message));
        return true;
      }, false),
    deleteCart: (id) =>
      guard(async () => {
        const { error: deleteError } = await supabase.from('restock_carts').delete().eq('id', id);
        if (deleteError) throw new Error(friendlyError(deleteError.message));
        return true;
      }, false),
    markBought: (id, snapshot) =>
      guard(async () => {
        const { error: updateError } = await supabase
          .from('restock_carts')
          .update({
            bought_at: new Date().toISOString(),
            counted_total: snapshot.countedTotal,
            sample_total: snapshot.sampleTotal,
            unpriced_count: snapshot.unpricedCount,
          })
          .eq('id', id);
        if (updateError) throw new Error(friendlyError(updateError.message));
        await Promise.all(
          snapshot.lines.map(async (line) => {
            const { error: lineError } = await supabase
              .from('restock_cart_items')
              .update({
                unit_price: line.unitPrice,
                regular_price: line.regularPrice,
                price_mode: line.priceMode,
                deal_label: line.dealLabel,
                product_url: line.productUrl,
              })
              .eq('id', line.id);
            if (lineError) throw new Error(friendlyError(lineError.message));
          }),
        );
        return true;
      }, false),
    markOrdered: (id, lines, pantry) =>
      guard(async () => {
        if (!orderingReady) {
          throw new Error('Apply the shopping status migration in the Supabase SQL editor, then try again.');
        }
        const { data, error: readError } = await supabase
          .from('restock_carts')
          .select('ordered_at, inventory_applied_at')
          .eq('id', id)
          .maybeSingle();
        if (readError) throw new Error(friendlyError(readError.message));
        if (!data) throw new Error('That cart is no longer available.');
        const already = data.inventory_applied_at != null;
        if (!already) {
          await writeInventory(lines, pantry);
          onInventoryApplied?.();
        }
        const now = new Date().toISOString();
        const { error: updateError } = await supabase
          .from('restock_carts')
          .update({
            ordered_at: data.ordered_at ?? now,
            inventory_applied_at: data.inventory_applied_at ?? now,
          })
          .eq('id', id);
        if (updateError) throw new Error(friendlyError(updateError.message));
        return true;
      }, false),
    clearBought: (id) =>
      guard(async () => {
        const { error: updateError } = await supabase
          .from('restock_carts')
          .update({ bought_at: null, counted_total: null, sample_total: null, unpriced_count: null })
          .eq('id', id);
        if (updateError) throw new Error(friendlyError(updateError.message));
        const { error: lineError } = await supabase
          .from('restock_cart_items')
          .update({ unit_price: null, regular_price: null, price_mode: null, deal_label: null, product_url: null })
          .eq('cart_id', id);
        if (lineError) throw new Error(friendlyError(lineError.message));
        return true;
      }, false),
    createShare: (payload) =>
      guard(async () => {
        const token = newShareToken();
        const { error: insertError } = await supabase.from('restock_shares').insert({ token, payload });
        if (insertError) throw new Error(friendlyError(insertError.message));
        const base = currentPageBase();
        return base ? restockShareUrl(base, token) : shareListText(payload);
      }, null, false),
  };
}

function usePreviewRestock(onApply?: (lines: DraftLine[]) => void): CartController {
  const [carts, setCarts] = useState<SavedCart[]>([]);
  const [budget, setBudget] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const nextId = useRef(1);

  function guard<T>(work: () => T, fallback: T): T {
    setError('');
    try {
      return work();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      return fallback;
    } finally {
      setBusy(false);
    }
  }

  return {
    carts,
    budget,
    loading: false,
    busy,
    error,
    orderingReady: true,
    saveBudget: async (amount) => guard(() => {
      setBudget(amount);
      return true;
    }, false),
    createCart: async (name, lines) =>
      guard(() => {
        const id = `preview-cart-${nextId.current}`;
        nextId.current += 1;
        const cart: SavedCart = {
          id,
          name: cleanName(name),
          boughtAt: null,
          orderedAt: null,
          inventoryAppliedAt: null,
          countedTotal: null,
          sampleTotal: null,
          unpricedCount: null,
          createdAt: new Date().toISOString(),
          lines: lines.map((line, index) => ({
            id: `${id}-${index}`,
            pantryItemId: line.pantryItemId,
            name: line.name,
            quantity: line.quantity,
            unit: line.unit,
            barcode: line.barcode,
            unitPrice: null,
            regularPrice: null,
            priceMode: null,
            dealLabel: null,
            productUrl: null,
          })),
        };
        setCarts((current) => [cart, ...current]);
        return id;
      }, null),
    renameCart: async (id, name) =>
      guard(() => {
        const trimmed = cleanName(name);
        setCarts((current) => current.map((cart) => (cart.id === id ? { ...cart, name: trimmed } : cart)));
        return true;
      }, false),
    setLineQuantity: async (cartId, lineId, quantity) =>
      guard(() => {
        setCarts((current) =>
          current.map((cart) =>
            cart.id === cartId
              ? { ...cart, lines: cart.lines.map((line) => (line.id === lineId ? { ...line, quantity } : line)) }
              : cart,
          ),
        );
        return true;
      }, false),
    removeLine: async (cartId, lineId) =>
      guard(() => {
        setCarts((current) =>
          current.map((cart) => (cart.id === cartId ? { ...cart, lines: cart.lines.filter((line) => line.id !== lineId) } : cart)),
        );
        return true;
      }, false),
    addLine: async (cartId, line) =>
      guard(() => {
        setCarts((current) =>
          current.map((cart) =>
            cart.id === cartId
              ? {
                  ...cart,
                  lines: [
                    ...cart.lines,
                    {
                      id: `${cartId}-${cart.lines.length + 1}-${line.name}`,
                      pantryItemId: line.pantryItemId,
                      name: line.name,
                      quantity: line.quantity,
                      unit: line.unit,
                      barcode: line.barcode,
                      unitPrice: null,
                      regularPrice: null,
                      priceMode: null,
                      dealLabel: null,
                      productUrl: null,
                    },
                  ],
                }
              : cart,
          ),
        );
        return true;
      }, false),
    deleteCart: async (id) =>
      guard(() => {
        setCarts((current) => current.filter((cart) => cart.id !== id));
        return true;
      }, false),
    markBought: async (id, snapshot) =>
      guard(() => {
        const byId = new Map(snapshot.lines.map((line) => [line.id, line]));
        setCarts((current) =>
          current.map((cart) => {
            if (cart.id !== id) return cart;
            return {
              ...cart,
              boughtAt: new Date().toISOString(),
              countedTotal: snapshot.countedTotal,
              sampleTotal: snapshot.sampleTotal,
              unpricedCount: snapshot.unpricedCount,
              lines: cart.lines.map((line) => {
                const saved = byId.get(line.id);
                if (!saved) return line;
                return {
                  ...line,
                  unitPrice: saved.unitPrice,
                  regularPrice: saved.regularPrice,
                  priceMode: saved.priceMode,
                  dealLabel: saved.dealLabel,
                  productUrl: saved.productUrl,
                };
              }),
            };
          }),
        );
        return true;
      }, false),
    markOrdered: async (id, lines) =>
      guard(() => {
        let shouldApply = false;
        setCarts((current) =>
          current.map((cart) => {
            if (cart.id !== id) return cart;
            if (cart.inventoryAppliedAt) {
              return { ...cart, orderedAt: cart.orderedAt ?? new Date().toISOString() };
            }
            shouldApply = true;
            return {
              ...cart,
              orderedAt: new Date().toISOString(),
              inventoryAppliedAt: new Date().toISOString(),
            };
          }),
        );
        if (shouldApply) onApply?.(lines);
        return true;
      }, false),
    clearBought: async (id) =>
      guard(() => {
        setCarts((current) =>
          current.map((cart) =>
            cart.id === id
              ? {
                  ...cart,
                  boughtAt: null,
                  countedTotal: null,
                  sampleTotal: null,
                  unpricedCount: null,
                  lines: cart.lines.map((line) => ({
                    ...line,
                    unitPrice: null,
                    regularPrice: null,
                    priceMode: null,
                    dealLabel: null,
                    productUrl: null,
                  })),
                }
              : cart,
          ),
        );
        return true;
      }, false),
    createShare: async (payload) =>
      guard(() => {
        const token = newShareToken();
        rememberShare(token, payload);
        const base = currentPageBase() || 'http://127.0.0.1/';
        return restockShareUrl(base, token);
      }, null),
  };
}

type CartRecord = {
  id: string;
  name: string;
  bought_at: string | null;
  ordered_at?: string | null;
  inventory_applied_at?: string | null;
  counted_total: number | string | null;
  sample_total: number | string | null;
  unpriced_count: number | string | null;
  created_at: string;
  restock_cart_items: CartItemRecord[] | null;
};

type CartItemRecord = {
  id: string;
  pantry_item_id: string | null;
  name: string;
  quantity: number | string;
  unit: string | null;
  barcode: string | null;
  unit_price: number | string | null;
  regular_price: number | string | null;
  price_mode: string | null;
  deal_label: string | null;
  product_url: string | null;
  created_at?: string;
};

const CART_COLUMNS =
  'id, name, bought_at, ordered_at, inventory_applied_at, counted_total, sample_total, unpriced_count, created_at, restock_cart_items(id, pantry_item_id, name, quantity, unit, barcode, unit_price, regular_price, price_mode, deal_label, product_url, created_at)';
const CART_COLUMNS_WITHOUT_STATUS =
  'id, name, bought_at, counted_total, sample_total, unpriced_count, created_at, restock_cart_items(id, pantry_item_id, name, quantity, unit, barcode, unit_price, regular_price, price_mode, deal_label, product_url, created_at)';

async function fetchRestock(): Promise<{ carts: SavedCart[]; budget: number | null; orderingReady: boolean }> {
  const budgetResult = await supabase.from('grocery_budgets').select('monthly_amount').maybeSingle();
  if (budgetResult.error) throw new Error(friendlyError(budgetResult.error.message));
  let orderingReady = true;
  const first = await supabase.from('restock_carts').select(CART_COLUMNS).order('created_at', { ascending: false });
  let rows = (first.data ?? []) as CartRecord[];
  if (first.error && /ordered_at|inventory_applied_at|schema cache/i.test(first.error.message)) {
    orderingReady = false;
    const second = await supabase.from('restock_carts').select(CART_COLUMNS_WITHOUT_STATUS).order('created_at', { ascending: false });
    if (second.error) throw new Error(friendlyError(second.error.message));
    rows = (second.data ?? []) as CartRecord[];
  } else if (first.error) {
    throw new Error(friendlyError(first.error.message));
  }
  return {
    carts: rows.map(mapCart),
    budget: budgetResult.data ? numberOrNull(budgetResult.data.monthly_amount) : null,
    orderingReady,
  };
}

async function writeInventory(lines: DraftLine[], pantry: PantryItem[]): Promise<void> {
  const plan = planInventoryUpdate(
    lines.map((line) => ({
      pantryItemId: line.pantryItemId,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      barcode: line.barcode,
    })),
    pantry.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: Number(item.quantity),
      barcode: item.barcode,
    })),
  );
  for (const update of plan.updates) {
    const { error } = await supabase.from('pantry_items').update({ quantity: update.quantity }).eq('id', update.id);
    if (error) throw new Error(friendlyError(error.message));
  }
  if (plan.inserts.length === 0) return;
  const { error } = await supabase.from('pantry_items').insert(
    plan.inserts.map((item) => ({
      name: item.name,
      quantity: item.quantity,
      unit: item.unit,
      barcode: item.barcode,
    })),
  );
  if (error) throw new Error(friendlyError(error.message));
}

function applyPreviewInventory(items: PantryItem[], lines: DraftLine[]): PantryItem[] {
  const plan = planInventoryUpdate(
    lines.map((line) => ({
      pantryItemId: line.pantryItemId,
      name: line.name,
      quantity: line.quantity,
      unit: line.unit,
      barcode: line.barcode,
    })),
    items.map((item) => ({
      id: item.id,
      name: item.name,
      quantity: Number(item.quantity),
      barcode: item.barcode,
    })),
  );
  const quantities = new Map(plan.updates.map((update) => [update.id, update.quantity]));
  const next = items.map((item) => (quantities.has(item.id) ? { ...item, quantity: quantities.get(item.id) ?? item.quantity } : item));
  const created = plan.inserts.map((item, index) =>
    fixture(`preview-added-${Date.now()}-${index}`, item.name, item.quantity, item.unit ?? '', '', item.barcode, 1),
  );
  return [...created, ...next];
}

function mapCart(row: CartRecord): SavedCart {
  const lines = [...(row.restock_cart_items ?? [])].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''));
  return {
    id: row.id,
    name: row.name,
    boughtAt: row.bought_at,
    orderedAt: row.ordered_at ?? null,
    inventoryAppliedAt: row.inventory_applied_at ?? null,
    countedTotal: numberOrNull(row.counted_total),
    sampleTotal: numberOrNull(row.sample_total),
    unpricedCount: numberOrNull(row.unpriced_count),
    createdAt: row.created_at,
    lines: lines.map((line) => ({
      id: line.id,
      pantryItemId: line.pantry_item_id,
      name: line.name,
      quantity: Number(line.quantity),
      unit: line.unit,
      barcode: line.barcode,
      unitPrice: numberOrNull(line.unit_price),
      regularPrice: numberOrNull(line.regular_price),
      priceMode: line.price_mode,
      dealLabel: line.deal_label,
      productUrl: line.product_url,
    })),
  };
}

function lineInsert(cartId: string, line: DraftLine) {
  return {
    cart_id: cartId,
    pantry_item_id: line.pantryItemId,
    name: line.name,
    quantity: line.quantity,
    unit: line.unit,
    barcode: line.barcode,
  };
}

function numberOrNull(value: number | string | null | undefined): number | null {
  if (value == null || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) ? amount : null;
}

function cleanName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 80) throw new Error('Enter a cart name of 80 characters or less.');
  return trimmed;
}

async function requireUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error('Sign in again to save a budget.');
  return data.user.id;
}

function friendlyError(message: string): string {
  if (/ordered_at|inventory_applied_at/i.test(message)) {
    return `${message} Apply the shopping status migration in the Supabase SQL editor, then reload.`;
  }
  if (/restock_|grocery_budget|schema cache|low_stock_at/i.test(message)) {
    return `${message} Apply the restock migration in the Supabase SQL editor, then reload.`;
  }
  return message;
}

const styles = StyleSheet.create({
  previewIntro: { padding: space.page, paddingBottom: space.section },
  fill: { flex: 1 },
  previewTop: { paddingHorizontal: space.page, paddingTop: space.md },
  banner: {
    ...textType.bodySm,
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.accent,
    borderRadius: radius.card,
    borderWidth: 1,
    color: colors.onSecondaryContainer,
    marginBottom: space.md,
    padding: space.md,
  },
  zipLabel: { ...textType.labelMd, color: colors.onSurface, marginBottom: 6 },
  list: { flex: 1, overflow: 'hidden' },
  listContent: { paddingBottom: space.section, paddingHorizontal: space.page },
  loader: { marginTop: space.xl },
  card: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: space.lg,
    padding: space.lg,
  },
  stapleCard: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginBottom: space.lg,
    padding: space.md,
  },
  autoFill: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  autoFillLabel: { ...textType.labelMd, color: colors.primary },
  split: { alignItems: 'center', flexDirection: 'row', gap: space.sm, justifyContent: 'space-between' },
  splitText: { flex: 1, minWidth: 0 },
  budgetFigure: { ...textType.monoMd, color: colors.onSurface },
  budgetInput: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    color: colors.onSurface,
    fontFamily: textType.monoMd.fontFamily,
    fontSize: 14,
    minHeight: 44,
    textAlign: 'right',
    width: 96,
  },
  statusPill: {
    ...textType.labelSm,
    backgroundColor: colors.surfaceContainer,
    borderRadius: radius.full,
    color: colors.onSurfaceVariant,
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  statusOpen: { backgroundColor: colors.surfaceVariant, color: colors.onSurfaceVariant },
  statusDone: { backgroundColor: colors.primaryContainer, color: colors.onPrimaryContainer },
  statusOver: { backgroundColor: colors.errorContainer, color: colors.onErrorContainer },
  orderedSection: { marginTop: space.lg },
  meter: {
    backgroundColor: colors.surfaceContainer,
    borderRadius: radius.full,
    height: 8,
    marginTop: space.sm,
    overflow: 'hidden',
  },
  meterFill: { borderRadius: radius.full, height: 8 },
  section: { marginBottom: space.lg },
  sectionTitle: { ...textType.titleLg, color: colors.onSurface, marginBottom: space.sm },
  hint: { ...textType.bodyMd, color: colors.onSurfaceVariant, marginBottom: space.sm },
  fieldLabel: { ...textType.labelMd, color: colors.onSurfaceVariant, marginBottom: 6 },
  input: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    color: colors.onSurface,
    fontFamily: textType.bodyMd.fontFamily,
    fontSize: 14,
    marginBottom: space.md,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  primaryButton: {
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: radius.control,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: 18,
  },
  primaryButtonLabel: { ...textType.labelLg, color: colors.onPrimary, textAlign: 'center' },
  pressed: { opacity: 0.82 },
  disabled: { opacity: 0.5 },
  textButton: { alignItems: 'center', justifyContent: 'center', marginTop: space.md, minHeight: 44 },
  textButtonLabel: { ...textType.labelLg, color: colors.primary },
  error: { ...textType.bodyMd, color: colors.error, marginBottom: space.sm },
  compactRow: { borderTopColor: colors.outlineVariant, borderTopWidth: 1, paddingVertical: space.sm },
  cartRow: {
    alignItems: 'center',
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    flexDirection: 'row',
    gap: space.sm,
    marginBottom: space.sm,
    padding: space.md,
  },
  itemCard: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: space.sm,
    padding: space.lg,
  },
  itemName: { ...textType.titleMd, color: colors.onSurface },
  muted: { ...textType.bodySm, color: colors.onSurfaceVariant, marginTop: 4 },
  price: { ...textType.monoMd, color: colors.primary, marginTop: 6 },
  was: { ...textType.monoSm, color: colors.outline, marginTop: 2, textDecorationLine: 'line-through' },
  deal: { ...textType.bodySm, color: colors.secondary, marginTop: 4 },
  savings: { ...textType.bodySm, color: colors.primary, marginTop: 2 },
  totalCard: {
    backgroundColor: colors.surfaceContainerLowest,
    borderColor: colors.outlineVariant,
    borderRadius: radius.card,
    borderWidth: 1,
    marginBottom: space.md,
    padding: space.lg,
  },
  totalValue: { ...textType.displayLgMobile, color: colors.onSurface },
  budgetLines: { marginBottom: space.md },
  stepRow: { alignItems: 'center', flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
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
  qtyInput: {
    ...textType.monoMd,
    backgroundColor: 'transparent',
    borderWidth: 0,
    color: colors.onSurface,
    minHeight: 32,
    paddingVertical: 0,
    textAlign: 'center',
    width: 56,
  },
  removeLabel: { ...textType.labelMd, color: colors.error },
  link: { ...textType.labelMd, color: colors.primary, marginTop: space.sm },
  linkField: {
    backgroundColor: colors.surfaceContainerLow,
    borderColor: colors.outlineVariant,
    borderRadius: radius.control,
    borderWidth: 1,
    color: colors.onSurface,
    fontFamily: textType.monoSm.fontFamily,
    fontSize: 12,
    marginTop: space.md,
    padding: 12,
  },
  back: { alignSelf: 'flex-start', justifyContent: 'center', marginBottom: space.sm, minHeight: 44 },
  inlineLoader: { alignSelf: 'flex-start', marginTop: space.sm },
});
