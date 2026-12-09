-- Barcode scanned or typed when a pantry item was added. Null for older rows
-- and for items entered without a code. Prices are not stored on the item;
-- the app looks them up from the barcode.
alter table public.pantry_items
  add column if not exists barcode text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'pantry_items_barcode_digits'
  ) then
    alter table public.pantry_items
      add constraint pantry_items_barcode_digits
      check (barcode is null or barcode ~ '^[0-9]{8,14}$');
  end if;
end $$;

comment on column public.pantry_items.barcode is
  'UPC, EAN, or GTIN digits. Null when the item was typed in without a barcode.';

-- Server-only cache for live Kroger and Walmart lookups. Row level security
-- stays on and there are no client policies, so the anon key cannot read it.
-- lookup-barcode writes with the service role. Sample prices are not cached.
create table if not exists public.price_cache (
  cache_key text primary key,
  payload jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.price_cache enable row level security;

comment on table public.price_cache is
  'Cached live barcode price lookups. Six-hour freshness is enforced by the lookup-barcode function.';
