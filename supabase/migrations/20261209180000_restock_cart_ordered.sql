-- Marks a restock cart ordered and records that its quantities were added
-- to the pantry once. Safe to run again.
--
-- ordered_at: the cart was put into the Kroger cart, or the shopper marked it ordered.
-- inventory_applied_at: pantry quantities for this cart were added. A later order
-- does not add them again.

alter table public.restock_carts
  add column if not exists ordered_at timestamptz,
  add column if not exists inventory_applied_at timestamptz;

comment on column public.restock_carts.ordered_at is
  'When the cart was sent to Kroger or marked ordered.';

comment on column public.restock_carts.inventory_applied_at is
  'When this cart''s quantities were added to the pantry. Null means they have not been added.';
