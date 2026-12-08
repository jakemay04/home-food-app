-- Optional storage place for a pantry item (fridge, freezer, pantry, and so on).
-- Additive: safe to apply when public.pantry_items already exists, and safe to
-- run again because the column is created only if it is missing.
alter table public.pantry_items
  add column if not exists location text;

comment on column public.pantry_items.location is
  'Where the food is stored. Null when the user has not set a location.';

-- Row level security is unchanged. Existing policies compare auth.uid() to
-- user_id for select, insert, update, and delete, so the owner can already
-- read and change this column.
