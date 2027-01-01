-- The gym's deadline for cancelling without losing the credit.

alter table public.gyms
  add column cancellation_hours int not null default 4 check (cancellation_hours between 0 and 168);

-- Cancelled after the deadline, so the credit wasn't returned.
alter table public.bookings
  add column cancelled_late boolean not null default false,
  add check (not cancelled_late or status = 'cancelled');

create function public.set_cancellation_hours(gym_id uuid, hours int) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.has_gym_role(set_cancellation_hours.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  update public.gyms set cancellation_hours = set_cancellation_hours.hours where id = set_cancellation_hours.gym_id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- The last moment to cancel and keep the credit. Always worked out from the class's
-- current time, so moving the class moves the deadline too.
create function private.cancel_by(target public.class_sessions) returns timestamptz
language sql stable set search_path = ''
as $$
  select target.starts_at - make_interval(hours => cancellation_hours) from public.gyms where id = target.gym_id
$$;

-- People cancel their own bookings, until the class starts. After the deadline this loses
-- the credit, so it fails with a warning unless they have accepted that.
drop function public.cancel_booking(uuid);
create function public.cancel_booking(booking_id uuid, accept_late boolean default false) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  session public.class_sessions;
  target public.bookings;
begin
  -- The class first, like everything else that changes bookings. It can't be moved or
  -- cancelled by the gym while this is being decided.
  select s.* into session
  from public.class_sessions s
  where s.id = (select b.session_id from public.bookings b where b.id = cancel_booking.booking_id)
  for share;
  select b.* into target
  from public.bookings b join public.gym_profiles p on p.id = b.profile_id
  where b.id = cancel_booking.booking_id and p.user_id = (select auth.uid())
  for update of b;
  if target.id is null or target.status = 'cancelled' then
    raise exception 'booking_not_found';
  end if;
  if session.starts_at <= clock_timestamp() then
    raise exception 'session_past';
  end if;
  if clock_timestamp() <= private.cancel_by(session) then
    perform private.cancel_bookings(array[target.id]);
    return;
  end if;
  if target.credit_period_id is not null and cancel_booking.accept_late is not true then
    raise exception 'late_cancellation';
  end if;
  update public.bookings set status = 'cancelled', cancelled_at = now(), cancelled_late = true where id = target.id;
end
$$;

-- Now also says until when each class can be cancelled for free, and whether the
-- person's booking used a credit.
drop function public.list_sessions(uuid, date, date);
create function public.list_sessions(gym_id uuid, from_date date, to_date date)
returns table (
  id uuid, class_type text, instructor_id uuid, instructor text, starts_at timestamptz, duration_minutes int,
  capacity int, booked int, my_booking_id uuid, my_booking_used_credit boolean, cancel_by timestamptz,
  cancelled boolean, weekly boolean
)
language sql stable security definer set search_path = ''
as $$
  select s.id, t.name, s.instructor_id, i.name, s.starts_at, s.duration_minutes, s.capacity,
    count(b.id)::int,
    (array_agg(b.id) filter (where p.user_id = (select auth.uid())))[1],
    coalesce(bool_or(b.credit_period_id is not null) filter (where p.user_id = (select auth.uid())), false),
    private.cancel_by(s),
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

grant execute on function public.set_cancellation_hours(uuid, int) to authenticated;
grant execute on function public.cancel_booking(uuid, boolean) to authenticated;
grant execute on function public.list_sessions(uuid, date, date) to authenticated;
