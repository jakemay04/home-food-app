import AsyncStorage from '@react-native-async-storage/async-storage';

export const ZIP_KEY = 'smart-pantry-zip';
export const DEFAULT_LOW_STOCK_KEY = 'smart-pantry-default-low-stock';

export function normalizeZip(value: string): string {
  return value.replace(/\D/g, '').slice(0, 5);
}

export async function readZip(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(ZIP_KEY);
    return saved && /^\d{5}$/.test(saved) ? saved : '';
  } catch {
    return '';
  }
}

export async function writeZip(zip: string): Promise<void> {
  try {
    await AsyncStorage.setItem(ZIP_KEY, zip);
  } catch {
    /* The field still applies for this visit when storage is blocked. */
  }
}

/** Blank stays the app default of 1. Stored values are zero or more. */
export function normalizeLowStockDefault(value: string): string | null {
  const trimmed = value.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0 || amount > 999) return null;
  return String(amount);
}

export async function readDefaultLowStock(): Promise<string> {
  try {
    const saved = await AsyncStorage.getItem(DEFAULT_LOW_STOCK_KEY);
    return (saved && normalizeLowStockDefault(saved)) || '1';
  } catch {
    return '1';
  }
}

export async function writeDefaultLowStock(value: string): Promise<void> {
  const next = normalizeLowStockDefault(value);
  if (!next) return;
  try {
    await AsyncStorage.setItem(DEFAULT_LOW_STOCK_KEY, next);
  } catch {
    /* The stepper still updates this visit. */
  }
}
