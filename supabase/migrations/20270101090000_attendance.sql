-- Who came to each class.
--
-- It is kept beside the booking's status, which stays "confirmed". A booking used
-- its credit when it was made, so marking it changes nothing about credits.

create type public.attendance as enum ('attended', 'no_show');

alter table public.bookings
  add column attendance public.attendance,
  add check (attendance is null or status = 'confirmed');

-- Admins run attendance for every class in their gym, and instructors for their own.
create function private.takes_attendance(target public.class_sessions) returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.gym_profiles
    where gym_id = target.gym_id and user_id = (select auth.uid())
      and (role = 'admin' or (role = 'instructor' and id = target.instructor_id))
  )
$$;

-- The classes between two days that the person takes attendance for, past ones too,
-- with the names of who is booked. Nothing about their plans.
create function public.list_attendance(gym_id uuid, from_date date, to_date date)
returns table (
  id uuid, class_type text, instructor text, starts_at timestamptz, duration_minutes int, capacity int,
  cancelled boolean, started boolean, editable boolean, people jsonb
)
language sql stable security definer set search_path = ''
as $$
  select s.id, t.name, i.name, s.starts_at, s.duration_minutes, s.capacity,
    s.cancelled_at is not null,
    s.starts_at <= now(),
    s.cancelled_at is null and s.starts_at <= now()
      and (private.has_gym_role(s.gym_id, 'admin') or now() < s.starts_at + interval '24 hours'),
    coalesce((
      select jsonb_agg(
        jsonb_build_object('bookingId', b.id, 'name', p.name, 'attendance', b.attendance) order by p.name, b.id
      )
      from public.bookings b join public.gym_profiles p on p.id = b.profile_id
      where b.session_id = s.id and b.status = 'confirmed'
    ), '[]'::jsonb)
  from public.class_sessions s
  join public.gyms g on g.id = s.gym_id
  join public.class_types t on t.id = s.class_type_id
  left join public.gym_profiles i on i.id = s.instructor_id
  where s.gym_id = list_attendance.gym_id
    and s.starts_at >= list_attendance.from_date::timestamp at time zone g.time_zone
    and s.starts_at < (list_attendance.to_date + 1)::timestamp at time zone g.time_zone
    and private.takes_attendance(s)
  order by s.starts_at, t.name
$$;

-- Marks a booking, or clears the mark with null. Instructors have 24 hours from the
-- start of the class, and admins can correct it at any time.
create function public.set_attendance(booking_id uuid, attendance public.attendance) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  session public.class_sessions;
  target public.bookings;
begin
  -- The class first, like everything else that changes bookings.
  select s.* into session
  from public.class_sessions s
  where s.id = (select b.session_id from public.bookings b where b.id = set_attendance.booking_id)
  for share;
  -- The same answer for "doesn't exist" and "not your class", to give nothing away.
  if session.id is null or not private.takes_attendance(session) then
    raise exception 'booking_not_found';
  end if;
  select * into target from public.bookings b where b.id = set_attendance.booking_id for update;
  if target.status <> 'confirmed' then
    raise exception 'booking_not_found';
  end if;
  if session.starts_at > clock_timestamp() then
    raise exception 'session_not_started';
  end if;
  if not private.has_gym_role(session.gym_id, 'admin')
    and clock_timestamp() >= session.starts_at + interval '24 hours'
  then
    raise exception 'attendance_closed';
  end if;
  update public.bookings set attendance = set_attendance.attendance where id = target.id;
end
$$;

grant execute on function public.list_attendance(uuid, date, date) to authenticated;
grant execute on function public.set_attendance(uuid, public.attendance) to authenticated;
