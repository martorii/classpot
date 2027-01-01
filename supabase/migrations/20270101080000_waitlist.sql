-- The waitlist for full classes.
--
-- It holds no spot and gives no priority: when one opens, everyone waiting is
-- alerted, and anyone who can book the class may take it.

-- This file can't use the new kind outside a function body until it has been saved.
alter type public.alert_kind add value 'spot';

create table public.waitlist_entries (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  session_id uuid not null,
  profile_id uuid not null,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  unique (session_id, profile_id),
  -- The class and the person must both belong to this gym.
  foreign key (session_id, gym_id) references public.class_sessions (id, gym_id) on delete cascade,
  foreign key (profile_id, gym_id) references public.gym_profiles (id, gym_id) on delete cascade
);
create index on public.waitlist_entries (profile_id);

alter table public.waitlist_entries enable row level security;
grant select on public.waitlist_entries to authenticated;
create policy "People see where they are waiting, and admins see their gym's" on public.waitlist_entries
  for select to authenticated
  using (
    profile_id in (select id from public.gym_profiles where user_id = (select auth.uid()))
    or private.has_gym_role(gym_id, 'admin')
  );

-- Joining needs what booking needs, except a free spot. No credit is used.
create function public.join_waitlist(session_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
  profile public.gym_profiles;
  class_date date;
begin
  -- Waits for any booking or cancellation in progress, so "full" is right.
  select * into target from public.class_sessions where id = join_waitlist.session_id for update;
  select * into profile from public.gym_profiles
  where gym_id = target.gym_id and user_id = (select auth.uid());

  if profile.id is null then
    raise exception 'session_not_found';
  end if;
  if target.cancelled_at is not null then
    raise exception 'session_cancelled';
  end if;
  if target.starts_at <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  if exists (
    select 1 from public.bookings b
    where b.session_id = target.id and b.profile_id = profile.id and b.status <> 'cancelled'
  ) then
    raise exception 'already_booked';
  end if;
  if private.spots_taken(target.id) < target.capacity then
    raise exception 'spot_available';
  end if;
  if profile.role = 'member' then
    select (target.starts_at at time zone time_zone)::date into class_date from public.gyms where id = target.gym_id;
    -- Refuses with "no_plan" or "no_credits".
    perform private.choose_entitlement(profile.id, target.class_type_id, class_date);
  end if;
  insert into public.waitlist_entries (gym_id, session_id, profile_id)
  values (target.gym_id, target.id, profile.id)
  on conflict on constraint waitlist_entries_session_id_profile_id_key do nothing;
end
$$;

create function public.leave_waitlist(session_id uuid) returns void
language sql security definer set search_path = ''
as $$
  delete from public.waitlist_entries w
  using public.gym_profiles p
  where w.session_id = leave_waitlist.session_id and p.id = w.profile_id and p.user_id = (select auth.uid())
$$;

grant execute on function public.join_waitlist(uuid) to authenticated;
grant execute on function public.leave_waitlist(uuid) to authenticated;

-- Booking the class, however it happens, ends the wait.
create function private.leave_on_booking() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.waitlist_entries where session_id = new.session_id and profile_id = new.profile_id;
  return new;
end
$$;
create trigger leave_waitlist_on_booking after insert on public.bookings
  for each row execute function private.leave_on_booking();

-- Alerts. One is about a booking or about a place on a waitlist.

alter table public.alerts
  alter column booking_id drop not null,
  add column waitlist_entry_id uuid,
  add foreign key (waitlist_entry_id, gym_id) references public.waitlist_entries (id, gym_id) on delete cascade,
  add check (num_nonnulls(booking_id, waitlist_entry_id) = 1);
create index on public.alerts (waitlist_entry_id);

-- Tells everyone waiting, if the class still has room when the change is saved.
create function private.queue_spot() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  target uuid := case when tg_table_name = 'bookings' then (to_jsonb(new) ->> 'session_id') else (to_jsonb(new) ->> 'id') end;
begin
  insert into public.alerts (gym_id, waitlist_entry_id, kind, dedupe_key)
  select w.gym_id, w.id, 'spot', 'spot:' || w.id || ':' || txid_current()
  from public.waitlist_entries w join public.class_sessions s on s.id = w.session_id
  where s.id = target and s.cancelled_at is null and s.starts_at > now()
    and private.spots_taken(s.id) < s.capacity
  -- Someone leaving at this moment must not make the cancellation fail.
  for key share of w
  on conflict (dedupe_key) do nothing;
  return null;
end
$$;

-- Both wait until the change is complete. A class the gym cancels has its bookings
-- cancelled first, and must not look like it has room.
create constraint trigger queue_spot_after_cancellation after update on public.bookings
  deferrable initially deferred
  for each row when (old.status <> 'cancelled' and new.status = 'cancelled')
  execute function private.queue_spot();
create constraint trigger queue_spot_after_more_capacity after update on public.class_sessions
  deferrable initially deferred
  for each row when (new.capacity > old.capacity)
  execute function private.queue_spot();

create or replace function public.claim_alerts(max_alerts int default 200)
returns table (
  alert_ids uuid[], kind public.alert_kind, gym_name text, gym_slug text, time_zone text,
  email text, locale text, subscriptions jsonb, classes jsonb
)
language plpgsql security definer set search_path = ''
as $$
begin
  -- Too late to be useful, overtaken by a cancellation, or tried too often.
  update public.alerts a set dropped_at = now()
  from public.class_sessions s
  where s.id = coalesce(
      (select b.session_id from public.bookings b where b.id = a.booking_id),
      (select w.session_id from public.waitlist_entries w where w.id = a.waitlist_entry_id)
    )
    and a.sent_at is null and a.dropped_at is null and a.next_attempt_at <= now()
    and (
      s.starts_at <= now()
      or a.attempts >= 8
      or (a.kind <> 'cancelled' and s.cancelled_at is not null)
      or (a.kind not in ('cancelled', 'spot')
        and exists (select 1 from public.bookings b where b.id = a.booking_id and b.status <> 'confirmed'))
      -- The spot has gone again.
      or (a.kind = 'spot' and private.spots_taken(s.id) >= s.capacity)
    );

  return query
  with due as (
    -- Rows another sender is taking right now are left to it.
    select a.id from public.alerts a
    where a.sent_at is null and a.dropped_at is null and a.next_attempt_at <= now()
    order by a.created_at limit claim_alerts.max_alerts
    for update skip locked
  ), claimed as (
    update public.alerts a set attempts = a.attempts + 1, next_attempt_at = now() + interval '5 minutes'
    from due where a.id = due.id
    returning a.id, a.gym_id, a.booking_id, a.waitlist_entry_id, a.kind
  )
  select array_agg(c.id order by s.starts_at, c.id), c.kind, g.name, g.slug, g.time_zone,
    u.email::text,
    coalesce(u.raw_user_meta_data ->> 'locale', 'es'),
    coalesce((
      select jsonb_agg(jsonb_build_object('endpoint', d.endpoint, 'p256dh', d.p256dh, 'auth', d.auth))
      from public.push_subscriptions d where d.user_id = u.id
    ), '[]'::jsonb),
    jsonb_agg(jsonb_build_object('name', t.name, 'startsAt', s.starts_at, 'instructor', i.name) order by s.starts_at, c.id)
  from claimed c
  left join public.bookings b on b.id = c.booking_id
  left join public.waitlist_entries w on w.id = c.waitlist_entry_id
  join public.class_sessions s on s.id = coalesce(b.session_id, w.session_id)
  join public.class_types t on t.id = s.class_type_id
  join public.gyms g on g.id = c.gym_id
  join public.gym_profiles p on p.id = coalesce(b.profile_id, w.profile_id)
  join auth.users u on u.id = p.user_id
  left join public.gym_profiles i on i.id = s.instructor_id
  group by c.kind, g.id, u.id;
end
$$;

-- Now also says whether the person is on each class's waitlist.
drop function public.list_sessions(uuid, date, date);
create function public.list_sessions(gym_id uuid, from_date date, to_date date)
returns table (
  id uuid, class_type text, instructor_id uuid, instructor text, starts_at timestamptz, duration_minutes int,
  capacity int, booked int, my_booking_id uuid, my_booking_used_credit boolean, cancel_by timestamptz,
  cancelled boolean, weekly boolean, on_waitlist boolean
)
language sql stable security definer set search_path = ''
as $$
  select s.id, t.name, s.instructor_id, i.name, s.starts_at, s.duration_minutes, s.capacity,
    count(b.id)::int,
    (array_agg(b.id) filter (where p.user_id = (select auth.uid())))[1],
    coalesce(bool_or(b.credit_period_id is not null) filter (where p.user_id = (select auth.uid())), false),
    private.cancel_by(s),
    s.cancelled_at is not null,
    s.template_id is not null,
    exists (
      select 1 from public.waitlist_entries w join public.gym_profiles me on me.id = w.profile_id
      where w.session_id = s.id and me.user_id = (select auth.uid())
    )
  from public.class_sessions s
  join public.gyms g on g.id = s.gym_id
  join public.class_types t on t.id = s.class_type_id
  left join public.gym_profiles i on i.id = s.instructor_id
  left join public.bookings b on b.session_id = s.id and b.status <> 'cancelled'
  left join public.gym_profiles p on p.id = b.profile_id
  where s.gym_id = list_sessions.gym_id
    and s.starts_at > now()
    and s.starts_at >= list_sessions.from_date::timestamp at time zone g.time_zone
    and s.starts_at < (list_sessions.to_date + 1)::timestamp at time zone g.time_zone
    and private.has_gym_role(list_sessions.gym_id, 'member')
  group by s.id, t.name, i.name
  order by s.starts_at, t.name
$$;

grant execute on function public.list_sessions(uuid, date, date) to authenticated;
