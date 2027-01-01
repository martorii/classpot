-- Gyms, the people in them, and invites.
--
-- How access works:
--   * Nothing in "public" is reachable until a migration grants it.
--   * Signed-in people may only read the rows their access rules allow.
--   * All changes go through the functions at the end of this file. They check
--     who is calling and are the only way to write.

-- Closed by default, for everything created later too.
revoke all on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

create schema private;
grant usage on schema private to authenticated;

-- Lowest to highest, so roles can be compared.
create type public.gym_role as enum ('member', 'instructor', 'admin');

create table public.platform_owners (
  user_id uuid primary key references auth.users (id) on delete cascade
);

create table public.gyms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 40),
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  time_zone text not null check (time_zone in ('Europe/Madrid', 'Atlantic/Canary', 'Africa/Ceuta')),
  created_at timestamptz not null default now()
);

create table public.gym_profiles (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.gym_role not null default 'member',
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (gym_id, user_id)
);
create index on public.gym_profiles (user_id);

create table public.invites (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+$' and length(email) <= 254),
  role public.gym_role not null check (role in ('instructor', 'admin')),
  -- Only a hash is stored, so reading this table is not enough to use an invite.
  token_hash bytea not null unique,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.invites (gym_id);

-- Who is calling? Kept out of "public" so they are not part of the API.
create function private.is_platform_owner() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.platform_owners where user_id = (select auth.uid())) $$;

create function private.has_gym_role(target_gym uuid, minimum public.gym_role) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.gym_profiles
    where gym_id = target_gym and user_id = (select auth.uid()) and role >= minimum
  )
$$;

grant execute on function private.is_platform_owner() to authenticated;
grant execute on function private.has_gym_role(uuid, public.gym_role) to authenticated;

alter table public.platform_owners enable row level security;
alter table public.gyms enable row level security;
alter table public.gym_profiles enable row level security;
alter table public.invites enable row level security;

grant select on public.platform_owners, public.gyms, public.gym_profiles to authenticated;
grant select (id, gym_id, email, role, expires_at, accepted_at, created_at) on public.invites to authenticated;

create policy "People see whether they are an owner" on public.platform_owners
  for select to authenticated using (user_id = (select auth.uid()));

create policy "People see their own gyms, and the owner sees all" on public.gyms
  for select to authenticated
  using (private.has_gym_role(id, 'member') or (select private.is_platform_owner()));

create policy "People see their own profile, and admins see their gym's" on public.gym_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or private.has_gym_role(gym_id, 'admin'));

create policy "Admins see their gym's invites" on public.invites
  for select to authenticated using (private.has_gym_role(gym_id, 'admin'));

-- Everything below is callable from the app. Errors are short codes that the
-- app translates.

create function public.create_gym(slug text, name text, time_zone text) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not private.is_platform_owner() then
    raise exception 'not_allowed';
  end if;
  insert into public.gyms (slug, name, time_zone)
  values (create_gym.slug, btrim(create_gym.name), create_gym.time_zone)
  returning id into new_id;
  return new_id;
exception
  when unique_violation then raise exception 'slug_taken';
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Returns the secret for the invite link. It can't be read again later.
create function public.create_invite(gym_id uuid, email text, role public.gym_role) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  token text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if not (
    private.has_gym_role(create_invite.gym_id, 'admin')
    or (private.is_platform_owner() and create_invite.role = 'admin')
  ) then
    raise exception 'not_allowed';
  end if;
  insert into public.invites (gym_id, email, role, token_hash)
  values (create_invite.gym_id, lower(btrim(create_invite.email)), create_invite.role, sha256(convert_to(token, 'UTF8')));
  return token;
exception
  when check_violation or not_null_violation or foreign_key_violation then raise exception 'invalid_input';
end
$$;

-- What someone holding an invite link may see before accepting it.
create function public.get_invite(token text)
returns table (gym_slug text, gym_name text, role public.gym_role)
language sql stable security definer set search_path = ''
as $$
  select gyms.slug, gyms.name, invites.role
  from public.invites join public.gyms on gyms.id = invites.gym_id
  where invites.token_hash = sha256(convert_to(get_invite.token, 'UTF8'))
    and invites.accepted_at is null
    and invites.expires_at > now()
$$;

-- Returns the gym's slug.
create function public.accept_invite(token text, name text) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  invite public.invites;
  caller uuid := (select auth.uid());
begin
  -- The row lock makes a simultaneous second attempt wait, then find it used.
  select * into invite from public.invites
  where token_hash = sha256(convert_to(accept_invite.token, 'UTF8'))
  for update;

  if invite.id is null or invite.accepted_at is not null or invite.expires_at <= now() then
    raise exception 'invite_invalid';
  end if;
  -- Read the address from the login itself: the session's copy could be old.
  if not exists (
    select 1 from auth.users
    where id = caller and lower(users.email) = invite.email and email_confirmed_at is not null
  ) then
    raise exception 'invite_wrong_email';
  end if;

  insert into public.gym_profiles as existing (gym_id, user_id, role, name)
  values (invite.gym_id, caller, invite.role, btrim(accept_invite.name))
  on conflict (gym_id, user_id) do update
    set role = greatest(existing.role, excluded.role), name = excluded.name;

  update public.invites set accepted_at = now() where id = invite.id;
  return (select slug from public.gyms where id = invite.gym_id);
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- What anyone may see on a gym's page.
create function public.get_gym_page(slug text) returns table (name text)
language sql stable security definer set search_path = ''
as $$ select gyms.name from public.gyms where gyms.slug = get_gym_page.slug $$;

-- Always joins as a member. Other roles need an invite.
create function public.join_gym(slug text, name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target uuid := (select id from public.gyms where gyms.slug = join_gym.slug);
begin
  if (select auth.uid()) is null then
    raise exception 'not_allowed';
  end if;
  if target is null then
    raise exception 'gym_not_found';
  end if;
  insert into public.gym_profiles (gym_id, user_id, name)
  values (target, (select auth.uid()), btrim(join_gym.name))
  on conflict (gym_id, user_id) do nothing;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

grant execute on function public.create_gym(text, text, text) to authenticated;
grant execute on function public.create_invite(uuid, text, public.gym_role) to authenticated;
grant execute on function public.accept_invite(text, text) to authenticated;
grant execute on function public.join_gym(text, text) to authenticated;
grant execute on function public.get_invite(text) to anon, authenticated;
grant execute on function public.get_gym_page(text) to anon, authenticated;
