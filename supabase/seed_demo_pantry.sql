-- Demo pantry for pmjdmay@gmail.com.
--
-- Run this in the Supabase SQL editor after the pantry migrations, including
-- 20261209000000_restock_carts_and_low_stock.sql. It does nothing if that
-- auth user does not exist. Running it again does not add a second copy of
-- the same item name, budget, or "Weeknight restock" cart.
--
-- Barcodes are Kroger product ids from public Kroger product pages so price
-- lookup can match them. Items with a null barcode stay on the cart with no
-- price. Prices still depend on a ZIP code and the lookup-barcode function.

do $$
declare
  demo_user uuid;
  demo_cart uuid;
begin
  select id
  into demo_user
  from auth.users
  where lower(email) = lower('pmjdmay@gmail.com')
  limit 1;

  if demo_user is null then
    raise notice 'No auth user for pmjdmay@gmail.com. Demo pantry was not changed.';
    return;
  end if;

  insert into public.pantry_items (
    user_id, name, quantity, unit, location, barcode, expires_on, low_stock_at
  )
  select
    demo_user,
    v.name,
    v.quantity,
    v.unit,
    v.location,
    v.barcode,
    case when v.expires_in is null then null else current_date + v.expires_in end,
    v.low_stock_at
  from (
    values
      -- Fridge. Product pages use these Kroger ids.
      ('Kroger 2% Reduced Fat Milk', 0::numeric, 'gal', 'fridge', '0001111041700', 5, 1::numeric),
      ('Kroger Fat Free Skim Milk', 1::numeric, 'gal', 'fridge', '0001111042315', 6, 1::numeric),
      ('Kroger Large White Eggs', 2::numeric, 'dozen', 'fridge', '0001111060903', 18, 1::numeric),
      ('Kroger Plain Whole Milk Yogurt', 1::numeric, 'tub', 'fridge', '0001111006613', 9, 1::numeric),
      ('Kroger Salted Butter', 0::numeric, 'box', 'fridge', '0001111089301', 40, 1::numeric),
      ('Shredded cheddar', 0.5::numeric, 'bag', 'fridge', null, 12, 1::numeric),
      -- Freezer.
      ('Kroger Frozen Broccoli Florets', 1::numeric, 'bag', 'freezer', '0001111012883', 120, 1::numeric),
      ('Vanilla ice cream', 2::numeric, 'pint', 'freezer', null, 60, 1::numeric),
      ('Chicken breasts', 0::numeric, 'lb', 'freezer', null, null::integer, 1::numeric),
      -- Pantry.
      ('Butternut White Bread', 1::numeric, 'loaf', 'pantry', '0002412601267', 4, 1::numeric),
      ('Kroger Spaghetti', 0::numeric, 'box', 'pantry', '0001111085107', null::integer, 2::numeric),
      ('Kroger Creamy Peanut Butter', 1::numeric, 'jar', 'pantry', '0001111001618', 200, 1::numeric),
      ('Rolled oats', 3::numeric, 'lb', 'pantry', null, null::integer, 1::numeric),
      ('Canned diced tomatoes', 0::numeric, 'can', 'pantry', null, null::integer, 2::numeric),
      ('Long grain rice', 4::numeric, 'lb', 'pantry', null, null::integer, 1::numeric)
  ) as v(name, quantity, unit, location, barcode, expires_in, low_stock_at)
  where not exists (
    select 1
    from public.pantry_items existing
    where existing.user_id = demo_user
      and existing.name = v.name
  );

  insert into public.grocery_budgets (user_id, monthly_amount)
  select demo_user, 250
  where not exists (
    select 1 from public.grocery_budgets budget where budget.user_id = demo_user
  );

  insert into public.restock_carts (user_id, name)
  select demo_user, 'Weeknight restock'
  where not exists (
    select 1
    from public.restock_carts cart
    where cart.user_id = demo_user
      and cart.name = 'Weeknight restock'
  );

  select id
  into demo_cart
  from public.restock_carts
  where user_id = demo_user
    and name = 'Weeknight restock'
  limit 1;

  if demo_cart is not null and not exists (
    select 1 from public.restock_cart_items item where item.cart_id = demo_cart
  ) then
    insert into public.restock_cart_items (cart_id, pantry_item_id, name, quantity, unit, barcode)
    select
      demo_cart,
      pantry.id,
      pantry.name,
      greatest(0.01, round((coalesce(pantry.low_stock_at, 1) - pantry.quantity + 1)::numeric, 2)),
      pantry.unit,
      pantry.barcode
    from public.pantry_items pantry
    where pantry.user_id = demo_user
      and pantry.name in (
        'Kroger 2% Reduced Fat Milk',
        'Kroger Fat Free Skim Milk',
        'Kroger Plain Whole Milk Yogurt',
        'Kroger Salted Butter',
        'Shredded cheddar',
        'Kroger Frozen Broccoli Florets',
        'Chicken breasts',
        'Butternut White Bread',
        'Kroger Spaghetti',
        'Kroger Creamy Peanut Butter',
        'Canned diced tomatoes'
      )
      and pantry.quantity <= coalesce(pantry.low_stock_at, 1);
  end if;

  raise notice 'Demo pantry is ready for %', demo_user;
end $$;
