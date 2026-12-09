export type PantryItem = {
  id: string;
  user_id: string;
  name: string;
  quantity: number;
  unit: string | null;
  location: string | null;
  barcode: string | null;
  expires_on: string | null;
  /** Null means the app default of 1. Missing on rows saved before the restock migration. */
  low_stock_at?: number | string | null;
  created_at: string;
};
