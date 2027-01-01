-- Alerts by phone or email, and the queue that sends them.
--
-- An alert is recorded in the same transaction as the change that caused it, so one
-- is never lost and never sent for a change that didn't happen. The app sends them:
-- it claims the ones that are due, and reports back what happened. A claim lasts a
-- few minutes, so alerts whose sender stopped half-way are tried again.

create type public.alert_kind as enum ('booked', 'changed', 'cancelled', 'reminder');

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  booking_id uuid not null,
  kind public.alert_kind not null,
  -- Makes recording the same alert twice impossible.
  dedupe_key text not null unique,
  attempts int not null default 0,
  -- Not before this. While one is being sent, it is when the claim runs out.
  next_attempt_at timestamptz not null default now(),
  sent_at timestamptz,
  -- Given up on, or no longer worth sending.
  dropped_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (booking_id, gym_id) references public.bookings (id, gym_id) on delete cascade
);
create index on public.alerts (next_attempt_at) where sent_at is null and dropped_at is null;
create index on public.alerts (booking_id);

-- Where to send one person's phone alerts: one row for each browser or installed app.
-- It belongs to the login, not to a gym.
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  -- Only the browsers' own push services, so the app can't be made to call other addresses.
  endpoint text not null unique check (
    length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)*notify\.windows\.com)/'
  ),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}={0,2}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,32}={0,2}$'),
  created_at timestamptz not null default now()
);
create index on public.push_subscriptions (user_id);

alter table public.alerts enable row level security;
create policy "Nobody reads or writes the queue from the app" on public.alerts using (false);
alter table public.push_subscriptions enable row level security;
grant select on public.push_subscriptions to authenticated;
create policy "People see their own phone subscriptions" on public.push_subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

create function public.save_push_subscription(endpoint text, p256dh text, auth text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
begin
  if caller is null then
    raise exception 'not_allowed';
  end if;
  -- A phone that someone else signed in on before now belongs to the caller.
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
  values (caller, save_push_subscription.endpoint, save_push_subscription.p256dh, save_push_subscription.auth)
  on conflict on constraint push_subscriptions_endpoint_key do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

create function public.delete_push_subscription(endpoint text) returns void
language sql security definer set search_path = ''
as $$
  delete from public.push_subscriptions s
  where s.endpoint = delete_push_subscription.endpoint and s.user_id = (select auth.uid())
$$;

grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-- Recording alerts.

create function private.queue_booked() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.alerts (gym_id, booking_id, kind, dedupe_key)
  values (new.gym_id, new.id, 'booked', 'booked:' || new.id)
  on conflict (dedupe_key) do nothing;
  return new;
end
$$;
create trigger queue_booked after insert on public.bookings
  for each row when (new.status = 'confirmed') execute function private.queue_booked();

-- A class that moved, or changed hands. Covers single dates and weekly classes alike.
create function private.queue_changed() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.alerts (gym_id, booking_id, kind, dedupe_key)
  select b.gym_id, b.id, 'changed', 'changed:' || b.id || ':' || txid_current()
  from public.bookings b where b.session_id = new.id and b.status = 'confirmed'
  on conflict (dedupe_key) do nothing;
  return new;
end
$$;
create trigger queue_changed after update on public.class_sessions
  for each row when (
    new.cancelled_at is null and new.starts_at > now() and (
      old.starts_at is distinct from new.starts_at
      or old.duration_minutes is distinct from new.duration_minutes
      or old.class_type_id is distinct from new.class_type_id
      or old.instructor_id is distinct from new.instructor_id
    )
  ) execute function private.queue_changed();

-- For classes the gym cancels. Call it before cancelling their bookings.
create function private.queue_cancelled(target_sessions uuid[]) returns void
language sql volatile set search_path = ''
as $$
  insert into public.alerts (gym_id, booking_id, kind, dedupe_key)
  select gym_id, id, 'cancelled', 'cancelled:' || id
  from public.bookings where session_id = any (target_sessions) and status = 'confirmed'
  on conflict (dedupe_key) do nothing
$$;

create or replace function private.end_sessions(target_sessions uuid[]) returns void
language plpgsql set search_path = ''
as $$
begin
  delete from public.class_sessions s
  where s.id = any (target_sessions) and not exists (select 1 from public.bookings b where b.session_id = s.id);
  perform private.queue_cancelled(target_sessions);
  perform private.cancel_bookings(array(select id from public.bookings where session_id = any (target_sessions)));
  -- No longer tied to the template, so the same date can be created again.
  update public.class_sessions
  set cancelled_at = coalesce(cancelled_at, now()), template_id = null, template_date = null
  where id = any (target_sessions);
end
$$;

create or replace function public.cancel_session(session_id uuid, confirmed boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
begin
  select * into target from public.class_sessions where id = cancel_session.session_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if target.cancelled_at is not null then
    raise exception 'session_cancelled';
  end if;
  if target.starts_at <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  perform private.warn_about_bookings(array[target.id], cancel_session.confirmed);
  perform private.queue_cancelled(array[target.id]);
  perform private.cancel_bookings(array(select b.id from public.bookings b where b.session_id = target.id));
  update public.class_sessions set cancelled_at = now() where id = target.id;
end
$$;

-- A day before each class. Someone who books later than that has just had a confirmation.
create function private.queue_reminders() returns void
language sql volatile set search_path = ''
as $$
  insert into public.alerts (gym_id, booking_id, kind, dedupe_key)
  select b.gym_id, b.id, 'reminder', 'reminder:' || b.id || ':' || extract(epoch from s.starts_at)
  from public.bookings b join public.class_sessions s on s.id = b.session_id
  where b.status = 'confirmed' and s.cancelled_at is null
    and s.starts_at > now() and s.starts_at <= now() + interval '24 hours'
    and b.created_at <= s.starts_at - interval '24 hours'
  on conflict (dedupe_key) do nothing
$$;

-- Sending. Only the app's background job, which uses the secret key, may call these.

-- Takes the alerts that are due and returns them, one row for each message to send:
-- everything of one kind that one person is due from one gym.
create function public.claim_alerts(max_alerts int default 200)
returns table (
  alert_ids uuid[], kind public.alert_kind, gym_name text, gym_slug text, time_zone text,
  email text, locale text, subscriptions jsonb, classes jsonb
)
language plpgsql security definer set search_path = ''
as $$
begin
  -- Too late to be useful, overtaken by a cancellation, or tried too often.
  update public.alerts a set dropped_at = now()
  from public.bookings b join public.class_sessions s on s.id = b.session_id
  where b.id = a.booking_id and a.sent_at is null and a.dropped_at is null and a.next_attempt_at <= now()
    and (
      s.starts_at <= now()
      or a.attempts >= 8
      or (a.kind <> 'cancelled' and (b.status <> 'confirmed' or s.cancelled_at is not null))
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
    returning a.id, a.gym_id, a.booking_id, a.kind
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
  join public.bookings b on b.id = c.booking_id
  join public.class_sessions s on s.id = b.session_id
  join public.class_types t on t.id = s.class_type_id
  join public.gyms g on g.id = c.gym_id
  join public.gym_profiles p on p.id = b.profile_id
  join auth.users u on u.id = p.user_id
  left join public.gym_profiles i on i.id = s.instructor_id
  group by c.kind, g.id, u.id;
end
$$;

-- A failed alert waits longer each time: 1, 2, 4, 8 minutes and so on.
create function public.finish_alerts(alert_ids uuid[], delivered boolean) returns void
language sql security definer set search_path = ''
as $$
  update public.alerts set
    sent_at = case when delivered then now() end,
    next_attempt_at = case when delivered then next_attempt_at else now() + interval '1 minute' * power(2, attempts - 1) end,
    dropped_at = case when not delivered and attempts >= 8 then now() end
  where id = any (alert_ids) and sent_at is null
$$;

create function public.remove_push_subscription(endpoint text) returns void
language sql security definer set search_path = ''
as $$ delete from public.push_subscriptions s where s.endpoint = remove_push_subscription.endpoint $$;

grant execute on function public.claim_alerts(int) to service_role;
grant execute on function public.finish_alerts(uuid[], boolean) to service_role;
grant execute on function public.remove_push_subscription(text) to service_role;

-- Calling the sender. The app's address and secret are set in Supabase's Vault, as
-- "alerts_url" and "alerts_secret". Until they are, alerts wait in the queue.

create extension if not exists pg_net;

create function private.call_alert_sender() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  url text := (select decrypted_secret from vault.decrypted_secrets where name = 'alerts_url');
  secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'alerts_secret');
begin
  if url is null or secret is null then
    return;
  end if;
  -- Sent only once this transaction has been saved.
  perform net.http_post(
    url := url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret),
    timeout_milliseconds := 30000
  );
end
$$;

-- So that alerts leave within seconds. The job below catches whatever this misses.
create function private.after_alerts_queued() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if exists (select 1 from added) then
    perform private.call_alert_sender();
  end if;
  return null;
exception
  -- A booking must never fail because an alert couldn't be sent.
  when others then
    raise warning 'Could not call the alert sender: %', sqlerrm;
    return null;
end
$$;
create trigger send_alerts after insert on public.alerts
  referencing new table as added for each statement execute function private.after_alerts_queued();

-- Every minute: queue reminders, and try again whatever is due.
create function private.run_alerts() returns void
language plpgsql set search_path = ''
as $$
begin
  perform private.queue_reminders();
  if exists (
    select 1 from public.alerts where sent_at is null and dropped_at is null and next_attempt_at <= now()
  ) then
    perform private.call_alert_sender();
  end if;
end
$$;

select cron.schedule('alerts', '* * * * *', 'select private.run_alerts()');
