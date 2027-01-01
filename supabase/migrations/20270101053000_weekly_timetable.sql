-- Repeating classes, class types, instructors, and changes to single dates.
--
-- A template is the weekly rule. It creates ordinary classes up to eight weeks
-- ahead, and a nightly job keeps adding dates. A date changed by hand is marked
-- as edited, so later changes to the template leave it alone.

create table public.class_types (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  created_at timestamptz not null default now(),
  unique (id, gym_id)
);
create unique index class_types_one_name on public.class_types (gym_id, lower(name));

create table public.class_templates (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  class_type_id uuid not null,
  instructor_id uuid,
  -- 1 is Monday and 7 is Sunday.
  weekdays int[] not null check (cardinality(weekdays) between 1 and 7 and weekdays <@ '{1,2,3,4,5,6,7}'),
  -- On the gym's own clock, so it doesn't move when the clocks change.
  start_time time not null,
  duration_minutes int not null check (duration_minutes between 5 and 600),
  capacity int not null check (capacity between 1 and 500),
  starts_on date not null,
  stopped_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  foreign key (class_type_id, gym_id) references public.class_types (id, gym_id),
  foreign key (instructor_id, gym_id) references public.gym_profiles (id, gym_id) on delete set null (instructor_id)
);
create index on public.class_templates (gym_id);

-- The class type replaces the free-text title.
alter table public.class_sessions
  add column class_type_id uuid,
  add column instructor_id uuid,
  add column template_id uuid,
  add column template_date date,
  add column edited boolean not null default false,
  add column cancelled_at timestamptz;
insert into public.class_types (gym_id, name)
  select distinct on (gym_id, lower(title)) gym_id, title from public.class_sessions;
update public.class_sessions s set class_type_id = t.id
  from public.class_types t where t.gym_id = s.gym_id and lower(t.name) = lower(s.title);
alter table public.class_sessions
  drop column title,
  alter column class_type_id set not null,
  add foreign key (class_type_id, gym_id) references public.class_types (id, gym_id),
  add foreign key (instructor_id, gym_id) references public.gym_profiles (id, gym_id) on delete set null (instructor_id),
  add foreign key (template_id, gym_id) references public.class_templates (id, gym_id),
  add check ((template_id is null) = (template_date is null)),
  -- Makes creating the same date twice impossible.
  add unique (template_id, template_date);

alter table public.class_types enable row level security;
alter table public.class_templates enable row level security;
grant select on public.class_types, public.class_templates to authenticated;

create policy "People see their gyms' class types" on public.class_types
  for select to authenticated using (private.has_gym_role(gym_id, 'member'));
create policy "Admins see their gym's weekly classes" on public.class_templates
  for select to authenticated using (private.has_gym_role(gym_id, 'admin'));

-- Helpers. None of these can be called from outside.

create function private.find_or_add_class_type(target_gym uuid, type_name text) returns uuid
language plpgsql set search_path = ''
as $$
declare
  found_id uuid;
begin
  insert into public.class_types (gym_id, name) values (target_gym, btrim(type_name))
  on conflict (gym_id, lower(name)) do nothing;
  select id into found_id from public.class_types
  where gym_id = target_gym and lower(name) = lower(btrim(type_name));
  return found_id;
end
$$;

create function private.check_instructor(target_gym uuid, instructor uuid) returns void
language plpgsql set search_path = ''
as $$
begin
  if instructor is not null and not exists (
    select 1 from public.gym_profiles where id = instructor and gym_id = target_gym and role >= 'instructor'
  ) then
    raise exception 'invalid_input';
  end if;
end
$$;

-- Creates the template's missing dates. Running it again changes nothing.
create function private.fill_template(target_template uuid, until date) returns void
language plpgsql set search_path = ''
as $$
declare
  template public.class_templates;
  zone text;
begin
  -- Waits for any change to the template to finish.
  select * into template from public.class_templates where id = target_template for update;
  if template.id is null or template.stopped_at is not null then
    return;
  end if;
  select time_zone into zone from public.gyms where id = template.gym_id;
  insert into public.class_sessions (
    gym_id, class_type_id, instructor_id, starts_at, duration_minutes, capacity, template_id, template_date
  )
  select template.gym_id, template.class_type_id, template.instructor_id,
    (day::date + template.start_time) at time zone zone,
    template.duration_minutes, template.capacity, template.id, day::date
  from generate_series(
    greatest(template.starts_on, (now() at time zone zone)::date)::timestamp, until::timestamp, interval '1 day'
  ) as day
  where extract(isodow from day)::int = any (template.weekdays)
    and (day::date + template.start_time) at time zone zone > now()
  on conflict (template_id, template_date) do nothing;
end
$$;

create function private.timetable_horizon() returns date
language sql stable set search_path = ''
as $$ select current_date + 56 $$;

create function private.fill_all_templates() returns void
language sql volatile set search_path = ''
as $$
  select private.fill_template(id, private.timetable_horizon())
  from public.class_templates where stopped_at is null
$$;

-- Ends these classes: their bookings are cancelled and the classes show as
-- cancelled. A class that nobody ever booked is removed instead.
-- Call it only while holding the locks on the classes.
create function private.end_sessions(target_sessions uuid[]) returns void
language plpgsql set search_path = ''
as $$
begin
  delete from public.class_sessions s
  where s.id = any (target_sessions) and not exists (select 1 from public.bookings b where b.session_id = s.id);
  update public.bookings set status = 'cancelled', cancelled_at = now()
  where session_id = any (target_sessions) and status <> 'cancelled';
  -- No longer tied to the template, so the same date can be created again.
  update public.class_sessions
  set cancelled_at = coalesce(cancelled_at, now()), template_id = null, template_date = null
  where id = any (target_sessions);
end
$$;

-- Stops with a warning, and the number of bookings, unless the admin has confirmed.
create function private.warn_about_bookings(target_sessions uuid[], confirmed boolean) returns void
language plpgsql set search_path = ''
as $$
declare
  affected int := (
    select count(*) from public.bookings where session_id = any (target_sessions) and status <> 'cancelled'
  );
begin
  if affected > 0 and confirmed is not true then
    raise exception 'has_bookings' using detail = affected::text;
  end if;
end
$$;

-- One-off classes and single dates.

drop function public.create_session(uuid, text, timestamp, int, int);
create function public.create_session(
  gym_id uuid, class_type text, instructor_id uuid, starts_at timestamp, duration_minutes int, capacity int
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  starts timestamptz;
  new_id uuid;
begin
  if not private.has_gym_role(create_session.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  perform private.check_instructor(create_session.gym_id, create_session.instructor_id);
  select create_session.starts_at at time zone gyms.time_zone into starts
  from public.gyms where gyms.id = create_session.gym_id;
  if starts <= now() then
    raise exception 'session_past';
  end if;
  insert into public.class_sessions (gym_id, class_type_id, instructor_id, starts_at, duration_minutes, capacity)
  values (
    create_session.gym_id, private.find_or_add_class_type(create_session.gym_id, create_session.class_type),
    create_session.instructor_id, starts, create_session.duration_minutes, create_session.capacity
  )
  returning id into new_id;
  return new_id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Changes one date only.
drop function public.set_session_capacity(uuid, int);
create function public.update_session(
  session_id uuid, class_type text, instructor_id uuid, starts_at timestamp, duration_minutes int, capacity int
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
  starts timestamptz;
begin
  -- The same lock as booking, so nobody can book while this is being decided.
  select * into target from public.class_sessions where id = update_session.session_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if target.cancelled_at is not null then
    raise exception 'session_cancelled';
  end if;
  perform private.check_instructor(target.gym_id, update_session.instructor_id);
  select update_session.starts_at at time zone gyms.time_zone into starts
  from public.gyms where gyms.id = target.gym_id;
  if target.starts_at <= clock_timestamp() or starts <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  if update_session.capacity < private.spots_taken(target.id) then
    raise exception 'capacity_below_bookings';
  end if;
  update public.class_sessions set
    class_type_id = private.find_or_add_class_type(target.gym_id, update_session.class_type),
    instructor_id = update_session.instructor_id,
    starts_at = starts,
    duration_minutes = update_session.duration_minutes,
    capacity = update_session.capacity,
    edited = true
  where id = target.id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Cancels one date. It stays on the timetable, marked as cancelled.
create function public.cancel_session(session_id uuid, confirmed boolean) returns void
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
  update public.bookings b set status = 'cancelled', cancelled_at = now()
  where b.session_id = target.id and b.status <> 'cancelled';
  update public.class_sessions set cancelled_at = now() where id = target.id;
end
$$;

-- Weekly classes.

create function public.create_template(
  gym_id uuid, class_type text, instructor_id uuid, weekdays int[], start_time time, duration_minutes int, capacity int,
  starts_on date
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not private.has_gym_role(create_template.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  perform private.check_instructor(create_template.gym_id, create_template.instructor_id);
  insert into public.class_templates (
    gym_id, class_type_id, instructor_id, weekdays, start_time, duration_minutes, capacity, starts_on
  )
  values (
    create_template.gym_id, private.find_or_add_class_type(create_template.gym_id, create_template.class_type),
    create_template.instructor_id, create_template.weekdays, create_template.start_time,
    create_template.duration_minutes, create_template.capacity, create_template.starts_on
  )
  returning id into new_id;
  perform private.fill_template(new_id, private.timetable_horizon());
  return new_id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Changes the weekly class and its future dates, except dates edited or cancelled by hand.
create function public.update_template(
  template_id uuid, class_type text, instructor_id uuid, weekdays int[], start_time time, duration_minutes int,
  capacity int, confirmed boolean
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_templates;
  zone text;
  type_id uuid;
  future uuid[];
  dropped uuid[];
begin
  select * into target from public.class_templates where id = update_template.template_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if target.stopped_at is not null then
    raise exception 'template_stopped';
  end if;
  perform private.check_instructor(target.gym_id, update_template.instructor_id);
  select time_zone into zone from public.gyms where id = target.gym_id;
  type_id := private.find_or_add_class_type(target.gym_id, update_template.class_type);

  update public.class_templates set
    class_type_id = type_id,
    instructor_id = update_template.instructor_id,
    weekdays = update_template.weekdays,
    start_time = update_template.start_time,
    duration_minutes = update_template.duration_minutes,
    capacity = update_template.capacity
  where id = target.id;

  -- Lock the affected dates, so nobody can book them while this is being decided.
  select array_agg(id) into future from (
    select s.id from public.class_sessions s
    where s.template_id = target.id and s.starts_at > clock_timestamp() and not s.edited and s.cancelled_at is null
    order by s.id for update
  ) locked;

  select array_agg(id) into dropped from public.class_sessions
  where id = any (future) and extract(isodow from template_date)::int <> all (update_template.weekdays);
  perform private.warn_about_bookings(dropped, update_template.confirmed);
  perform private.end_sessions(dropped);

  if exists (
    select 1 from public.class_sessions s
    where s.id = any (future) and s.cancelled_at is null and private.spots_taken(s.id) > update_template.capacity
  ) then
    raise exception 'capacity_below_bookings';
  end if;
  update public.class_sessions s set
    class_type_id = type_id,
    instructor_id = update_template.instructor_id,
    starts_at = (s.template_date + update_template.start_time) at time zone zone,
    duration_minutes = update_template.duration_minutes,
    capacity = update_template.capacity
  where s.id = any (future) and s.cancelled_at is null
    -- Today's class keeps its time if the new one has already passed.
    and (s.template_date + update_template.start_time) at time zone zone > clock_timestamp();

  perform private.fill_template(target.id, private.timetable_horizon());
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Ends a weekly class and all its future dates, including those edited by hand.
create function public.stop_template(template_id uuid, confirmed boolean) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_templates;
  future uuid[];
begin
  select * into target from public.class_templates where id = stop_template.template_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if target.stopped_at is not null then
    raise exception 'template_stopped';
  end if;
  select array_agg(id) into future from (
    select s.id from public.class_sessions s
    where s.template_id = target.id and s.starts_at > clock_timestamp()
    order by s.id for update
  ) locked;
  perform private.warn_about_bookings(future, stop_template.confirmed);
  perform private.end_sessions(future);
  update public.class_templates set stopped_at = now() where id = target.id;
end
$$;

-- Booking now also refuses cancelled classes.
create or replace function public.book_session(session_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
  profile uuid;
  new_id uuid;
begin
  -- Everyone booking this class waits here in turn, so the count below is always right.
  select * into target from public.class_sessions where id = book_session.session_id for update;
  select id into profile from public.gym_profiles
  where gym_id = target.gym_id and user_id = (select auth.uid());

  -- The same answer for "doesn't exist" and "not your gym", to give nothing away.
  if profile is null then
    raise exception 'session_not_found';
  end if;
  if target.cancelled_at is not null then
    raise exception 'session_cancelled';
  end if;
  -- The real time, because this request may have waited for the lock.
  if target.starts_at <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  if exists (
    select 1 from public.bookings b
    where b.session_id = target.id and b.profile_id = profile and b.status <> 'cancelled'
  ) then
    raise exception 'already_booked';
  end if;
  if private.spots_taken(target.id) >= target.capacity then
    raise exception 'session_full';
  end if;

  insert into public.bookings (gym_id, session_id, profile_id)
  values (target.gym_id, target.id, profile)
  returning id into new_id;
  return new_id;
end
$$;

-- Classes still to come between two dates on the gym's calendar, both included.
-- Says how many spots are taken but not by whom.
drop function public.list_sessions(uuid);
create function public.list_sessions(gym_id uuid, from_date date, to_date date)
returns table (
  id uuid, class_type text, instructor_id uuid, instructor text, starts_at timestamptz, duration_minutes int,
  capacity int, booked int, my_booking_id uuid, cancelled boolean, weekly boolean
)
language sql stable security definer set search_path = ''
as $$
  select s.id, t.name, s.instructor_id, i.name, s.starts_at, s.duration_minutes, s.capacity,
    count(b.id)::int,
    (array_agg(b.id) filter (where p.user_id = (select auth.uid())))[1],
    s.cancelled_at is not null,
    s.template_id is not null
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

grant execute on function public.create_session(uuid, text, uuid, timestamp, int, int) to authenticated;
grant execute on function public.update_session(uuid, text, uuid, timestamp, int, int) to authenticated;
grant execute on function public.cancel_session(uuid, boolean) to authenticated;
grant execute on function public.create_template(uuid, text, uuid, int[], time, int, int, date) to authenticated;
grant execute on function public.update_template(uuid, text, uuid, int[], time, int, int, boolean) to authenticated;
grant execute on function public.stop_template(uuid, boolean) to authenticated;
grant execute on function public.list_sessions(uuid, date, date) to authenticated;

-- Every night, add the newest dates of every weekly class.
create extension if not exists pg_cron;
select cron.schedule('fill-timetable', '15 2 * * *', 'select private.fill_all_templates()');
