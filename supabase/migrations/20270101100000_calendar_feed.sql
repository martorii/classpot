-- The private link that keeps a person's bookings in their calendar.
--
-- Calendar apps can't sign in, so the long random token in the link is what proves
-- who is asking. It belongs to the login, not to a gym, and covers all their gyms.

create table public.calendar_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  -- Kept as it is, so that the person can see their link again.
  token text not null unique,
  created_at timestamptz not null default now()
);

alter table public.calendar_tokens enable row level security;
grant select on public.calendar_tokens to authenticated;
create policy "People see their own calendar link" on public.calendar_tokens
  for select to authenticated using (user_id = (select auth.uid()));

-- Returns the caller's token, making one if they have none. With "replace" it always
-- makes a new one, and the old link stops working.
create function public.create_calendar_token(replace boolean default false) returns text
language plpgsql security definer set search_path = ''
as $$
declare
  caller uuid := (select auth.uid());
  result text;
begin
  if caller is null then
    raise exception 'not_allowed';
  end if;
  insert into public.calendar_tokens as t (user_id, token)
  values (caller, encode(extensions.gen_random_bytes(32), 'hex'))
  on conflict (user_id) do update set token = excluded.token, created_at = now()
    where create_calendar_token.replace;
  select token into result from public.calendar_tokens where user_id = caller;
  return result;
end
$$;

-- What goes in the calendar of the token's owner, or null if the token isn't valid.
--
-- A class the gym cancelled stays, marked as cancelled, for those who were still
-- booked: their booking was cancelled at the very same moment as the class. A
-- booking cancelled any other way just disappears.
create function public.calendar_feed(token text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'locale', coalesce(u.raw_user_meta_data ->> 'locale', 'es'),
    'events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'sessionId', s.id, 'profileId', p.id, 'classType', ct.name, 'gym', g.name, 'instructor', i.name,
        'startsAt', s.starts_at, 'durationMinutes', s.duration_minutes, 'cancelled', s.cancelled_at is not null
      ) order by s.starts_at, s.id)
      from public.gym_profiles p
      join public.bookings b on b.profile_id = p.id
      join public.class_sessions s on s.id = b.session_id
      join public.class_types ct on ct.id = s.class_type_id
      join public.gyms g on g.id = s.gym_id
      left join public.gym_profiles i on i.id = s.instructor_id
      where p.user_id = t.user_id
        and s.starts_at > now() - interval '90 days'
        and (b.status = 'confirmed' or b.cancelled_at = s.cancelled_at)
    ), '[]'::jsonb)
  )
  from public.calendar_tokens t join auth.users u on u.id = t.user_id
  where t.token = calendar_feed.token
$$;

grant execute on function public.create_calendar_token(boolean) to authenticated;
grant execute on function public.calendar_feed(text) to anon, authenticated;
