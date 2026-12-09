-- Kroger customer tokens and one-time OAuth state for cart sign-in.
-- Safe to run again.
--
-- Apply this in the Supabase SQL editor after the restock migration.
-- Row level security is on and anon/authenticated have no privileges, so the
-- app cannot read refresh tokens. kroger-connect writes with the service role.

create table if not exists public.kroger_accounts (
  user_id uuid primary key references auth.users (id) on delete cascade,
  access_token text not null check (char_length(access_token) > 0),
  refresh_token text not null check (char_length(refresh_token) > 0),
  expires_at timestamptz not null,
  scope text,
  updated_at timestamptz not null default now()
);

create table if not exists public.kroger_oauth_states (
  state_hash text primary key check (char_length(state_hash) = 64),
  user_id uuid not null references auth.users (id) on delete cascade,
  redirect_uri text not null check (char_length(redirect_uri) between 8 and 300),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.kroger_accounts enable row level security;
alter table public.kroger_oauth_states enable row level security;

revoke all on table public.kroger_accounts from anon, authenticated;
revoke all on table public.kroger_oauth_states from anon, authenticated;

comment on table public.kroger_accounts is
  'Kroger customer access and refresh tokens. Server-only. No client policies.';

comment on table public.kroger_oauth_states is
  'One-time state for the Kroger OAuth redirect. Server-only. The hash is SHA-256 of the state sent to Kroger.';
