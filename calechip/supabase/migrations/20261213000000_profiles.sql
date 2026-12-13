-- One row per person, whichever way they logged in:
--   local account (Supabase Auth)  -> auth_user_id is set
--   Keycloak SSO                   -> keycloak_user_id is set (no auth.users row is needed)
--   both, once linked              -> both are set
create table public.profiles (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users (id) on delete cascade,
  email text not null unique check (email = lower(email)),
  display_name text,
  roles text[] not null default '{user}',
  keycloak_user_id text unique,
  linked_sso boolean not null default false,
  created_at timestamptz not null default now()
);

-- Row Level Security: the browser reads this table directly through the auto-generated API, so the
-- database itself decides what each caller sees. A logged-in user can read their own row and nothing
-- else; nobody can write from the browser. The Edge Functions write with the secret key, which
-- bypasses RLS.
alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
grant select, insert, update, delete on table public.profiles to service_role;

create policy profiles_select_own on public.profiles
  for select to authenticated
  using ((select auth.uid()) = auth_user_id);

-- Gives a local account its profile once the email is proven (OTP verified). If an SSO login already
-- created a profile for that email, the account is attached to it instead of creating a second row.
-- Runs for confirmed users only, so an unverified signup cannot claim somebody else's SSO profile.
create function public.link_profile_to_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles as p (auth_user_id, email, display_name)
  values (new.id, lower(new.email), nullif(new.raw_user_meta_data ->> 'display_name', ''))
  on conflict (email) do update
    set auth_user_id = excluded.auth_user_id,
        display_name = coalesce(p.display_name, excluded.display_name);
  return new;
end;
$$;

revoke execute on function public.link_profile_to_auth_user() from public, anon, authenticated;

-- With email confirmations on, the user row is inserted unconfirmed and confirmed by a later update
create trigger profiles_on_auth_user_created
  after insert on auth.users
  for each row
  when (new.email is not null and new.email_confirmed_at is not null)
  execute function public.link_profile_to_auth_user();

create trigger profiles_on_auth_user_confirmed
  after update of email_confirmed_at on auth.users
  for each row
  when (old.email_confirmed_at is null and new.email_confirmed_at is not null and new.email is not null)
  execute function public.link_profile_to_auth_user();
