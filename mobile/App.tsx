import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import type { PantryItem } from './src/types';

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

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

  if (loading) {
    return <ActivityIndicator style={styles.centered} color="#2f6b4f" />;
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      {session ? (
        <PantryScreen email={session.user.email ?? ''} />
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

function PantryScreen({ email }: { email: string }) {
  const [items, setItems] = useState<PantryItem[]>([]);
  const [name, setName] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('');
  const [expiresOn, setExpiresOn] = useState('');
  const [busy, setBusy] = useState(false);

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
  }, []);

  async function addItem() {
    const amount = Number(quantity);
    if (!name.trim() || !Number.isFinite(amount) || amount <= 0) {
      Alert.alert('Check the item', 'Enter a name and a quantity greater than zero.');
      return;
    }

    setBusy(true);
    const { error } = await supabase.from('pantry_items').insert({
      name: name.trim(),
      quantity: amount,
      unit: unit.trim() || null,
      expires_on: expiresOn.trim() || null,
    });
    setBusy(false);

    if (error) {
      Alert.alert('Could not add item', error.message);
      return;
    }

    setName('');
    setQuantity('1');
    setUnit('');
    setExpiresOn('');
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
    <View style={styles.page}>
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

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Add an item</Text>
        <TextInput
          onChangeText={setName}
          placeholder="Food name"
          placeholderTextColor="#7d857e"
          style={styles.input}
          value={name}
        />
        <View style={styles.row}>
          <TextInput
            keyboardType="decimal-pad"
            onChangeText={setQuantity}
            placeholder="Quantity"
            placeholderTextColor="#7d857e"
            style={[styles.input, styles.quantityInput]}
            value={quantity}
          />
          <TextInput
            onChangeText={setUnit}
            placeholder="Unit (e.g. cans)"
            placeholderTextColor="#7d857e"
            style={[styles.input, styles.unitInput]}
            value={unit}
          />
        </View>
        <TextInput
          onChangeText={setExpiresOn}
          placeholder="Expiration date (YYYY-MM-DD, optional)"
          placeholderTextColor="#7d857e"
          style={styles.input}
          value={expiresOn}
        />
        <PrimaryButton disabled={busy} label={busy ? 'Adding…' : 'Add to pantry'} onPress={addItem} />
      </View>

      <Text style={styles.sectionTitle}>Pantry items</Text>
      <FlatList
        contentContainerStyle={styles.listContent}
        data={items}
        keyExtractor={(item) => item.id}
        ListEmptyComponent={<Text style={styles.emptyText}>Your pantry is empty. Add your first item above.</Text>}
        renderItem={({ item }) => (
          <View style={styles.itemRow}>
            <View>
              <Text style={styles.itemName}>{item.name}</Text>
              <Text style={styles.itemAmount}>
                {item.quantity} {item.unit ?? ''}
              </Text>
              {item.expires_on ? <Text style={styles.itemAmount}>Expires {item.expires_on}</Text> : null}
            </View>
            <Pressable onPress={() => removeItem(item)} hitSlop={8}>
              <Text style={styles.removeLabel}>Remove</Text>
            </Pressable>
          </View>
        )}
      />
    </View>
  );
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
  authContainer: { flex: 1, justifyContent: 'center', padding: 24 },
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
  page: { flex: 1, paddingHorizontal: 20, paddingTop: 18 },
  header: { alignItems: 'center', flexDirection: 'row', justifyContent: 'space-between' },
  accountLabel: { color: '#68746c', fontSize: 13, marginBottom: 20, marginTop: 4 },
  card: {
    backgroundColor: '#e9eee4',
    borderRadius: 18,
    marginBottom: 28,
    padding: 16,
  },
  row: { flexDirection: 'row', gap: 10 },
  quantityInput: { flex: 1 },
  unitInput: { flex: 2 },
  listContent: { paddingBottom: 24 },
  emptyText: { color: '#68746c', lineHeight: 22, paddingVertical: 14 },
  itemRow: {
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 14,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 10,
    padding: 16,
  },
  itemName: { color: '#183b2c', fontSize: 16, fontWeight: '600' },
  itemAmount: { color: '#68746c', fontSize: 14, marginTop: 4 },
  removeLabel: { color: '#a3483d', fontSize: 14, fontWeight: '600' },
});
