export type PantryItem = {
  id: string;
  user_id: string;
  name: string;
  quantity: number;
  unit: string | null;
  location: string | null;
  barcode: string | null;
  expires_on: string | null;
  created_at: string;
};
