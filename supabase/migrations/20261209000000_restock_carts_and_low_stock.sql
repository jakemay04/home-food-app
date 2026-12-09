-- Low-stock threshold, restock carts, a monthly grocery budget, and shareable
-- restock lists. Safe to run again. Quantity may be 0 so an item can be out
-- of stock. A null low_stock_at means the app default of 1.

do $$
declare
  constraint_name text;
begin
  for constraint_name in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    where nsp.nspname = 'public'
      and rel.relname = 'pantry_items'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%quantity%'
      and con.conname <> 'pantry_items_quantity_nonnegative'
  loop
    execute format('alter table public.pantry_items drop constraint %I', constraint_name);
  end loop;

  if not exists (
    select 1
    from pg_constraint
    where conname = 'pantry_items_quantity_nonnegative'
  ) then
    alter table public.pantry_items
      add constraint pantry_items_quantity_nonnegative check (quantity >= 0);
  end if;
end $$;

alter table public.pantry_items
  add column if not exists low_stock_at numeric(10, 2);

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'pantry_items_low_stock_at_nonnegative'
  ) then
    alter table public.pantry_items
      add constraint pantry_items_low_stock_at_nonnegative
      check (low_stock_at is null or low_stock_at >= 0);
  end if;
end $$;

comment on column public.pantry_items.low_stock_at is
  'Restock when quantity is at or below this number. Null uses the app default of 1. Quantity 0 is out of stock.';

create table if not exists public.restock_carts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null check (char_length(trim(name)) between 1 and 80),
  bought_at timestamptz,
  -- Live Kroger dollars only, saved when the cart is marked bought.
  -- Sample prices are stored separately and are not spending.
  counted_total numeric(10, 2),
  sample_total numeric(10, 2),
  unpriced_count integer,
  created_at timestamptz not null default now()
);

create table if not exists public.restock_cart_items (
  id uuid primary key default gen_random_uuid(),
  cart_id uuid not null references public.restock_carts (id) on delete cascade,
  pantry_item_id uuid references public.pantry_items (id) on delete set null,
  name text not null check (char_length(trim(name)) > 0),
  quantity numeric(10, 2) not null check (quantity > 0),
  unit text,
  barcode text,
  unit_price numeric(10, 2),
  regular_price numeric(10, 2),
  price_mode text,
  deal_label text,
  product_url text,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'restock_cart_items_barcode_digits'
  ) then
    alter table public.restock_cart_items
      add constraint restock_cart_items_barcode_digits
      check (barcode is null or barcode ~ '^[0-9]{8,14}$');
  end if;

  if not exists (
    select 1 from pg_constraint where conname = 'restock_cart_items_price_mode'
  ) then
    alter table public.restock_cart_items
      add constraint restock_cart_items_price_mode
      check (price_mode is null or price_mode in ('live', 'sample', 'unavailable', 'none'));
  end if;
end $$;

create index if not exists restock_carts_user_id_idx on public.restock_carts (user_id);
create index if not exists restock_cart_items_cart_id_idx on public.restock_cart_items (cart_id);

create table if not exists public.grocery_budgets (
  user_id uuid primary key references auth.users (id) on delete cascade,
  monthly_amount numeric(10, 2) not null check (monthly_amount >= 0),
  updated_at timestamptz not null default now()
);

-- Public list links. The token is unguessable. Direct table reads stay private;
-- get_restock_share returns one payload when the token matches.
create table if not exists public.restock_shares (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{32,128}$'),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  payload jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.restock_carts enable row level security;
alter table public.restock_cart_items enable row level security;
alter table public.grocery_budgets enable row level security;
alter table public.restock_shares enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_carts' and policyname = 'Users can view their own restock carts'
  ) then
    create policy "Users can view their own restock carts"
      on public.restock_carts for select
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_carts' and policyname = 'Users can add their own restock carts'
  ) then
    create policy "Users can add their own restock carts"
      on public.restock_carts for insert
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_carts' and policyname = 'Users can update their own restock carts'
  ) then
    create policy "Users can update their own restock carts"
      on public.restock_carts for update
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_carts' and policyname = 'Users can delete their own restock carts'
  ) then
    create policy "Users can delete their own restock carts"
      on public.restock_carts for delete
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_cart_items' and policyname = 'Users can view their own restock cart items'
  ) then
    create policy "Users can view their own restock cart items"
      on public.restock_cart_items for select
      using (
        exists (
          select 1 from public.restock_carts cart
          where cart.id = cart_id and cart.user_id = auth.uid()
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_cart_items' and policyname = 'Users can add their own restock cart items'
  ) then
    create policy "Users can add their own restock cart items"
      on public.restock_cart_items for insert
      with check (
        exists (
          select 1 from public.restock_carts cart
          where cart.id = cart_id and cart.user_id = auth.uid()
        )
        and (
          pantry_item_id is null
          or exists (
            select 1 from public.pantry_items pantry
            where pantry.id = pantry_item_id and pantry.user_id = auth.uid()
          )
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_cart_items' and policyname = 'Users can update their own restock cart items'
  ) then
    create policy "Users can update their own restock cart items"
      on public.restock_cart_items for update
      using (
        exists (
          select 1 from public.restock_carts cart
          where cart.id = cart_id and cart.user_id = auth.uid()
        )
      )
      with check (
        exists (
          select 1 from public.restock_carts cart
          where cart.id = cart_id and cart.user_id = auth.uid()
        )
        and (
          pantry_item_id is null
          or exists (
            select 1 from public.pantry_items pantry
            where pantry.id = pantry_item_id and pantry.user_id = auth.uid()
          )
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_cart_items' and policyname = 'Users can delete their own restock cart items'
  ) then
    create policy "Users can delete their own restock cart items"
      on public.restock_cart_items for delete
      using (
        exists (
          select 1 from public.restock_carts cart
          where cart.id = cart_id and cart.user_id = auth.uid()
        )
      );
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'grocery_budgets' and policyname = 'Users can view their own grocery budget'
  ) then
    create policy "Users can view their own grocery budget"
      on public.grocery_budgets for select
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'grocery_budgets' and policyname = 'Users can save their own grocery budget'
  ) then
    create policy "Users can save their own grocery budget"
      on public.grocery_budgets for insert
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'grocery_budgets' and policyname = 'Users can update their own grocery budget'
  ) then
    create policy "Users can update their own grocery budget"
      on public.grocery_budgets for update
      using (auth.uid() = user_id)
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_shares' and policyname = 'Users can view their own restock shares'
  ) then
    create policy "Users can view their own restock shares"
      on public.restock_shares for select
      using (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_shares' and policyname = 'Users can add their own restock shares'
  ) then
    create policy "Users can add their own restock shares"
      on public.restock_shares for insert
      with check (auth.uid() = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'restock_shares' and policyname = 'Users can delete their own restock shares'
  ) then
    create policy "Users can delete their own restock shares"
      on public.restock_shares for delete
      using (auth.uid() = user_id);
  end if;
end $$;

revoke all on table public.restock_carts from anon;
revoke all on table public.restock_cart_items from anon;
revoke all on table public.grocery_budgets from anon;
revoke all on table public.restock_shares from anon;

grant select, insert, update, delete on table public.restock_carts to authenticated;
grant select, insert, update, delete on table public.restock_cart_items to authenticated;
grant select, insert, update, delete on table public.grocery_budgets to authenticated;
grant select, insert, delete on table public.restock_shares to authenticated;

create or replace function public.get_restock_share(share_token text)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when share_token is null or char_length(share_token) > 128 then null
    else (
      select payload
      from public.restock_shares
      where token = share_token
    )
  end;
$$;

revoke all on function public.get_restock_share(text) from public;
grant execute on function public.get_restock_share(text) to anon, authenticated;

comment on table public.restock_carts is
  'Named restock carts. bought_at is set when the shopper marks the cart bought. counted_total is live Kroger dollars only.';

comment on function public.get_restock_share(text) is
  'Returns one shared restock list when the token matches. Does not expose the owner.';
