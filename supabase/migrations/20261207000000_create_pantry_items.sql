-- Each pantry row belongs to the signed-in user who created it.
create table if not exists public.pantry_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  name text not null check (length(trim(name)) > 0),
  quantity numeric(10, 2) not null default 1 check (quantity > 0),
  unit text,
  expires_on date,
  created_at timestamptz not null default now()
);

alter table public.pantry_items enable row level security;

-- Users can only see and change their own pantry rows.
create policy "Users can view their own pantry items"
  on public.pantry_items for select
  using (auth.uid() = user_id);

create policy "Users can add their own pantry items"
  on public.pantry_items for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own pantry items"
  on public.pantry_items for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can delete their own pantry items"
  on public.pantry_items for delete
  using (auth.uid() = user_id);
