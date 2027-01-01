-- One class on one date, and who has booked it.

-- Lets other tables prove that the profile they point to is in the same gym.
alter table public.gym_profiles add unique (id, gym_id);

create table public.class_sessions (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  title text not null check (title = btrim(title) and length(title) between 1 and 80),
  starts_at timestamptz not null,
  duration_minutes int not null check (duration_minutes between 5 and 600),
  capacity int not null check (capacity between 1 and 500),
  created_at timestamptz not null default now(),
  unique (id, gym_id)
);
create index on public.class_sessions (gym_id, starts_at);

create type public.booking_status as enum ('confirmed', 'cancelled');

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  session_id uuid not null,
  profile_id uuid not null,
  status public.booking_status not null default 'confirmed',
  created_at timestamptz not null default now(),
  cancelled_at timestamptz,
  -- The class and the person must both belong to this gym.
  foreign key (session_id, gym_id) references public.class_sessions (id, gym_id) on delete cascade,
  foreign key (profile_id, gym_id) references public.gym_profiles (id, gym_id) on delete cascade,
  check ((status = 'cancelled') = (cancelled_at is not null))
);
-- One active booking per person and class. Cancelled ones are kept as history.
create unique index bookings_one_active on public.bookings (session_id, profile_id) where status <> 'cancelled';
create index on public.bookings (profile_id);

alter table public.class_sessions enable row level security;
alter table public.bookings enable row level security;
grant select on public.class_sessions, public.bookings to authenticated;

create policy "People see their gyms' classes" on public.class_sessions
  for select to authenticated using (private.has_gym_role(gym_id, 'member'));

create policy "People see their own bookings, and admins see their gym's" on public.bookings
  for select to authenticated
  using (
    profile_id in (select id from public.gym_profiles where user_id = (select auth.uid()))
    or private.has_gym_role(gym_id, 'admin')
  );

-- Not callable by anyone. Call it only while holding the lock on the class.
create function private.spots_taken(target_session uuid) returns int
language sql volatile set search_path = ''
as $$ select count(*)::int from public.bookings where session_id = target_session and status <> 'cancelled' $$;

-- "starts_at" is the time on the gym's own clock.
create function public.create_session(
  gym_id uuid, title text, starts_at timestamp, duration_minutes int, capacity int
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
  select create_session.starts_at at time zone gyms.time_zone into starts
  from public.gyms where gyms.id = create_session.gym_id;
  if starts <= now() then
    raise exception 'session_past';
  end if;
  insert into public.class_sessions (gym_id, title, starts_at, duration_minutes, capacity)
  values (create_session.gym_id, btrim(create_session.title), starts, create_session.duration_minutes, create_session.capacity)
  returning id into new_id;
  return new_id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

create function public.set_session_capacity(session_id uuid, capacity int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
begin
  -- The same lock as booking, so nobody can book while this is being decided.
  select * into target from public.class_sessions where id = set_session_capacity.session_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if set_session_capacity.capacity < private.spots_taken(target.id) then
    raise exception 'capacity_below_bookings';
  end if;
  update public.class_sessions set capacity = set_session_capacity.capacity where id = target.id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Books the caller into a class and returns the booking's ID.
create function public.book_session(session_id uuid) returns uuid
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

-- People cancel their own bookings, until the class starts.
create function public.cancel_booking(booking_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.bookings;
begin
  select b.* into target
  from public.bookings b join public.gym_profiles p on p.id = b.profile_id
  where b.id = cancel_booking.booking_id and p.user_id = (select auth.uid())
  for update of b;
  if target.id is null or target.status = 'cancelled' then
    raise exception 'booking_not_found';
  end if;
  if (select starts_at from public.class_sessions where id = target.session_id) <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now() where id = target.id;
end
$$;

-- Upcoming classes, with how many spots are taken but not by whom.
create function public.list_sessions(gym_id uuid)
returns table (
  id uuid, title text, starts_at timestamptz, duration_minutes int, capacity int, booked int, my_booking_id uuid
)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.title, s.starts_at, s.duration_minutes, s.capacity,
    count(b.id)::int,
    (array_agg(b.id) filter (where p.user_id = (select auth.uid())))[1]
  from public.class_sessions s
  left join public.bookings b on b.session_id = s.id and b.status <> 'cancelled'
  left join public.gym_profiles p on p.id = b.profile_id
  where s.gym_id = list_sessions.gym_id
    and s.starts_at > now()
    and private.has_gym_role(list_sessions.gym_id, 'member')
  group by s.id
  order by s.starts_at, s.title
$$;

grant execute on function public.create_session(uuid, text, timestamp, int, int) to authenticated;
grant execute on function public.set_session_capacity(uuid, int) to authenticated;
grant execute on function public.book_session(uuid) to authenticated;
grant execute on function public.cancel_booking(uuid) to authenticated;
grant execute on function public.list_sessions(uuid) to authenticated;
