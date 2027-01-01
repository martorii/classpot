-- What a gym sells, what each person holds, and a history of every credit.
--
-- An entitlement is one plan or pack held by one person. Credits live in periods:
-- a pack has one, and a plan with X classes per week or month has one for each
-- week or month, created when it is first needed. Nothing carries over, because
-- a class can only use the period that its own date falls in.

create type public.product_kind as enum ('unlimited', 'limited', 'pack'); -- in the order they are used up
create type public.allowance_period as enum ('week', 'month');

-- Products can't be edited, because people already hold them. They are archived instead.
create table public.products (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  kind public.product_kind not null,
  name text not null check (name = btrim(name) and length(name) between 1 and 80),
  -- Classes per period, or credits in a pack.
  classes int check (classes between 1 and 1000),
  period public.allowance_period,
  -- How long a pack lasts, counting its first day.
  valid_days int check (valid_days between 1 and 3650),
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  check ((classes is null) = (kind = 'unlimited')),
  check ((period is not null) = (kind = 'limited')),
  check ((valid_days is not null) = (kind = 'pack'))
);
create index on public.products (gym_id);

-- The only class types a product can be used for. None means all of them.
create table public.product_class_types (
  product_id uuid not null,
  class_type_id uuid not null,
  gym_id uuid not null references public.gyms (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (product_id, class_type_id),
  foreign key (product_id, gym_id) references public.products (id, gym_id) on delete cascade,
  foreign key (class_type_id, gym_id) references public.class_types (id, gym_id)
);

create table public.entitlements (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  profile_id uuid not null,
  product_id uuid not null,
  -- Days on the gym's calendar, both included. A membership without an end has no last day.
  starts_on date not null,
  ends_on date check (ends_on >= starts_on),
  -- Set when an admin ends it early.
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  foreign key (profile_id, gym_id) references public.gym_profiles (id, gym_id) on delete cascade,
  foreign key (product_id, gym_id) references public.products (id, gym_id)
);
create index on public.entitlements (profile_id);

create table public.credit_periods (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  entitlement_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  -- Always the sum of this period's entries, kept by a trigger. The check makes overspending impossible.
  balance int not null default 0 check (balance >= 0),
  created_at timestamptz not null default now(),
  unique (id, gym_id),
  unique (entitlement_id, starts_on),
  foreign key (entitlement_id, gym_id) references public.entitlements (id, gym_id) on delete cascade
);

create type public.credit_reason as enum ('added', 'used', 'returned', 'expired', 'adjusted');

create table public.credit_entries (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms (id) on delete cascade,
  period_id uuid not null,
  amount int not null check (amount <> 0),
  reason public.credit_reason not null,
  booking_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (period_id, gym_id) references public.credit_periods (id, gym_id) on delete cascade,
  check ((booking_id is not null) = (reason in ('used', 'returned')))
);
create index on public.credit_entries (period_id);
-- A booking uses one credit, and can give it back once.
create unique index credit_entries_once_per_booking on public.credit_entries (booking_id, reason);

-- These cascade only so that a person or gym can be erased. Nothing else ever deletes them.
alter table public.bookings
  add column entitlement_id uuid,
  add column credit_period_id uuid,
  add unique (id, gym_id),
  add foreign key (entitlement_id, gym_id) references public.entitlements (id, gym_id) on delete cascade,
  add foreign key (credit_period_id, gym_id) references public.credit_periods (id, gym_id) on delete cascade;
alter table public.credit_entries
  add foreign key (booking_id, gym_id) references public.bookings (id, gym_id) on delete cascade;

create function private.apply_credit_entry() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' then
    raise exception 'credit entries are never edited';
  end if;
  update public.credit_periods set balance = balance + new.amount where id = new.period_id;
  return new;
end
$$;
create trigger apply_credit_entry before insert or update on public.credit_entries
  for each row execute function private.apply_credit_entry();

-- Access: people see what they hold, and admins see everyone's.

alter table public.products enable row level security;
alter table public.product_class_types enable row level security;
alter table public.entitlements enable row level security;
alter table public.credit_periods enable row level security;
alter table public.credit_entries enable row level security;
grant select on public.products, public.product_class_types, public.entitlements, public.credit_periods,
  public.credit_entries to authenticated;

create policy "People see their gyms' products" on public.products
  for select to authenticated using (private.has_gym_role(gym_id, 'member'));
create policy "People see what their gyms' products cover" on public.product_class_types
  for select to authenticated using (private.has_gym_role(gym_id, 'member'));
create policy "People see what they hold, and admins see their gym's" on public.entitlements
  for select to authenticated
  using (
    profile_id in (select id from public.gym_profiles where user_id = (select auth.uid()))
    or private.has_gym_role(gym_id, 'admin')
  );
-- These two follow the rule above, because it also applies inside them.
create policy "The same people see its periods" on public.credit_periods
  for select to authenticated using (entitlement_id in (select id from public.entitlements));
create policy "The same people see its credits" on public.credit_entries
  for select to authenticated using (period_id in (select id from public.credit_periods));

-- Helpers. None of these can be called from outside.

create function private.gym_today(target_gym uuid) returns date
language sql stable set search_path = ''
as $$ select (now() at time zone time_zone)::date from public.gyms where id = target_gym $$;

-- The week or month that a day falls in, counting from the plan's first day. A plan that
-- starts on the 31st renews on the last day of shorter months.
create function private.period_around(plan_start date, period public.allowance_period, day date)
returns table (first_day date, last_day date)
language plpgsql immutable set search_path = ''
as $$
declare
  passed int;
begin
  if period = 'week' then
    first_day := plan_start + (day - plan_start) / 7 * 7;
    last_day := first_day + 6;
  else
    passed := (extract(year from day) - extract(year from plan_start)) * 12
      + extract(month from day) - extract(month from plan_start);
    if (plan_start + make_interval(months => passed))::date > day then
      passed := passed - 1;
    end if;
    first_day := (plan_start + make_interval(months => passed))::date;
    last_day := (plan_start + make_interval(months => passed + 1))::date - 1;
  end if;
  return next;
end
$$;

create function private.covers_class_type(target_product uuid, target_type uuid) returns boolean
language sql stable set search_path = ''
as $$
  select not exists (select 1 from public.product_class_types where product_id = target_product)
    or exists (select 1 from public.product_class_types where product_id = target_product and class_type_id = target_type)
$$;

-- Picks what pays for a class: an unlimited plan, then a limited one, then the pack that
-- expires soonest. The caller must record the booking and the credit used.
create function private.choose_entitlement(
  target_profile uuid, target_type uuid, class_date date, out chosen_entitlement uuid, out chosen_period uuid
)
language plpgsql set search_path = ''
as $$
declare
  held record;
  covered boolean := false;
  current_period record;
begin
  -- Two bookings by the same person wait for each other here, so a credit can't be used twice.
  perform 1 from public.entitlements where profile_id = target_profile order by id for update;
  for held in
    select e.id, e.gym_id, e.starts_on, e.ends_on, p.kind, p.classes, p.period
    from public.entitlements e join public.products p on p.id = e.product_id
    where e.profile_id = target_profile and e.ended_at is null
      and class_date >= e.starts_on and (e.ends_on is null or class_date <= e.ends_on)
      and private.covers_class_type(p.id, target_type)
    order by p.kind, e.ends_on nulls last, e.created_at, e.id
  loop
    covered := true;
    chosen_entitlement := held.id;
    chosen_period := null;
    if held.kind = 'unlimited' then
      return;
    end if;
    if held.kind = 'limited' then
      select * into current_period from private.period_around(held.starts_on, held.period, class_date);
      insert into public.credit_periods (gym_id, entitlement_id, starts_on, ends_on)
      values (held.gym_id, held.id, current_period.first_day, least(current_period.last_day, held.ends_on))
      on conflict (entitlement_id, starts_on) do nothing
      returning id into chosen_period;
      if chosen_period is not null then
        insert into public.credit_entries (gym_id, period_id, amount, reason)
        values (held.gym_id, chosen_period, held.classes, 'added');
      end if;
    end if;
    select id into chosen_period from public.credit_periods
    where entitlement_id = held.id and class_date between starts_on and ends_on and balance > 0;
    if chosen_period is not null then
      return;
    end if;
  end loop;
  if covered then
    raise exception 'no_credits';
  end if;
  raise exception 'no_plan';
end
$$;

-- Cancels those that aren't cancelled yet, and returns their credits to where they came from.
create function private.cancel_bookings(target_bookings uuid[]) returns void
language plpgsql set search_path = ''
as $$
declare
  cancelled uuid[];
begin
  with changed as (
    update public.bookings set status = 'cancelled', cancelled_at = now()
    where id = any (target_bookings) and status <> 'cancelled'
    returning id
  )
  select array_agg(id) into cancelled from changed;
  -- Always in the same order, so that two cancellations can't block each other.
  insert into public.credit_entries (gym_id, period_id, amount, reason, booking_id)
  select gym_id, credit_period_id, 1, 'returned', id from public.bookings
  where id = any (cancelled) and credit_period_id is not null
  order by credit_period_id, id;
end
$$;

-- Empties periods that are over, or whose plan was ended. Running it again changes nothing.
create function private.expire_credits() returns void
language sql volatile set search_path = ''
as $$
  insert into public.credit_entries (gym_id, period_id, amount, reason)
  select gym_id, id, -balance, 'expired'
  from (
    select c.gym_id, c.id, c.balance
    from public.credit_periods c join public.entitlements e on e.id = c.entitlement_id
    where c.balance > 0 and (e.ended_at is not null or c.ends_on < private.gym_today(c.gym_id))
    order by c.id for update of c
  ) leftover
$$;

-- Products and what people hold. Admins only.

create function public.create_product(
  gym_id uuid, kind public.product_kind, name text, classes int, period public.allowance_period, valid_days int,
  class_type_ids uuid[]
) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  new_id uuid;
begin
  if not private.has_gym_role(create_product.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  insert into public.products (gym_id, kind, name, classes, period, valid_days)
  values (
    create_product.gym_id, create_product.kind, btrim(create_product.name), create_product.classes,
    create_product.period, create_product.valid_days
  )
  returning id into new_id;
  -- Class types from another gym are refused by the table itself.
  insert into public.product_class_types (product_id, class_type_id, gym_id)
  select distinct new_id, type_id, create_product.gym_id from unnest(create_product.class_type_ids) as type_id;
  return new_id;
exception
  when check_violation or not_null_violation or foreign_key_violation then raise exception 'invalid_input';
end
$$;

-- It can't be given to anyone else. People who hold it keep it.
create function public.archive_product(product_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.products;
begin
  select * into target from public.products where id = archive_product.product_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  update public.products set archived_at = coalesce(archived_at, now()) where id = target.id;
end
$$;

-- Gives someone a plan or pack. Without a last day, a pack lasts as long as the gym set
-- and a membership goes on until it is ended.
create function public.assign_product(profile_id uuid, product_id uuid, starts_on date, ends_on date) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  person public.gym_profiles;
  product public.products;
  last_day date := assign_product.ends_on;
  new_id uuid;
  new_period uuid;
begin
  select * into person from public.gym_profiles where id = assign_product.profile_id;
  if person.id is null or not private.has_gym_role(person.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  select * into product from public.products
  where id = assign_product.product_id and gym_id = person.gym_id for share;
  if product.id is null or product.archived_at is not null then
    raise exception 'product_not_found';
  end if;
  if product.kind = 'pack' then
    last_day := coalesce(last_day, assign_product.starts_on + product.valid_days - 1);
  end if;
  insert into public.entitlements (gym_id, profile_id, product_id, starts_on, ends_on)
  values (person.gym_id, person.id, product.id, assign_product.starts_on, last_day)
  returning id into new_id;
  if product.kind = 'pack' then
    insert into public.credit_periods (gym_id, entitlement_id, starts_on, ends_on)
    values (person.gym_id, new_id, assign_product.starts_on, last_day)
    returning id into new_period;
    insert into public.credit_entries (gym_id, period_id, amount, reason)
    values (person.gym_id, new_period, product.classes, 'added');
  end if;
  return new_id;
exception
  when check_violation or not_null_violation then raise exception 'invalid_input';
end
$$;

-- Nothing more can be booked with it. Classes already booked stay booked.
create function public.end_entitlement(entitlement_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.entitlements;
begin
  select * into target from public.entitlements where id = end_entitlement.entitlement_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  update public.entitlements set ended_at = coalesce(ended_at, now()) where id = target.id;
  insert into public.credit_entries (gym_id, period_id, amount, reason)
  select gym_id, id, -balance, 'expired'
  from (
    select c.gym_id, c.id, c.balance from public.credit_periods c
    where c.entitlement_id = target.id and c.balance > 0 order by c.id for update
  ) leftover;
end
$$;

-- Adds or removes credits in a pack, to correct a mistake.
create function public.adjust_credits(entitlement_id uuid, amount int) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.entitlements;
begin
  select * into target from public.entitlements where id = adjust_credits.entitlement_id for update;
  if target.id is null or not private.has_gym_role(target.gym_id, 'admin') then
    raise exception 'not_allowed';
  end if;
  if target.ended_at is not null or target.ends_on < private.gym_today(target.gym_id)
    or (select kind from public.products where id = target.product_id) <> 'pack'
    or adjust_credits.amount is null or adjust_credits.amount = 0 or abs(adjust_credits.amount) > 1000
  then
    raise exception 'invalid_input';
  end if;
  insert into public.credit_entries (gym_id, period_id, amount, reason)
  select gym_id, id, adjust_credits.amount, 'adjusted' from public.credit_periods c where c.entitlement_id = target.id;
exception
  when check_violation then raise exception 'not_enough_credits';
end
$$;

-- What someone holds now or later, with the credits left in the current period. For the
-- person and the gym's admins.
create function public.list_entitlements(profile_id uuid)
returns table (
  id uuid, name text, kind public.product_kind, classes int, period public.allowance_period, class_types text[],
  starts_on date, ends_on date, remaining int, period_ends_on date
)
language sql stable security definer set search_path = ''
as $$
  select e.id, p.name, p.kind, p.classes, p.period,
    array(
      select t.name from public.product_class_types pt join public.class_types t on t.id = pt.class_type_id
      where pt.product_id = p.id order by t.name
    ),
    e.starts_on, e.ends_on,
    case when p.kind = 'pack' then c.balance else coalesce(c.balance, p.classes) end,
    case when p.kind = 'limited' then least(around.last_day, e.ends_on) end
  from public.entitlements e
  join public.gym_profiles person on person.id = e.profile_id
  join public.products p on p.id = e.product_id
  cross join lateral (select greatest(private.gym_today(e.gym_id), e.starts_on) as day) today
  left join lateral private.period_around(e.starts_on, p.period, today.day) around on p.kind = 'limited'
  left join public.credit_periods c on c.entitlement_id = e.id and today.day between c.starts_on and c.ends_on
  where e.profile_id = list_entitlements.profile_id
    and (person.user_id = (select auth.uid()) or private.has_gym_role(e.gym_id, 'admin'))
    and e.ended_at is null and (e.ends_on is null or e.ends_on >= private.gym_today(e.gym_id))
  order by p.kind, e.ends_on nulls last, e.created_at
$$;

-- Members now need a plan or a credit to book, and cancelling returns the credit.

create or replace function public.book_session(session_id uuid) returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  target public.class_sessions;
  profile public.gym_profiles;
  class_date date;
  entitlement uuid;
  credit_period uuid;
  new_id uuid;
begin
  -- Everyone booking this class waits here in turn, so the count below is always right.
  select * into target from public.class_sessions where id = book_session.session_id for update;
  select * into profile from public.gym_profiles
  where gym_id = target.gym_id and user_id = (select auth.uid());

  -- The same answer for "doesn't exist" and "not your gym", to give nothing away.
  if profile.id is null then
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
    where b.session_id = target.id and b.profile_id = profile.id and b.status <> 'cancelled'
  ) then
    raise exception 'already_booked';
  end if;
  if private.spots_taken(target.id) >= target.capacity then
    raise exception 'session_full';
  end if;

  -- Admins and instructors book for free.
  if profile.role = 'member' then
    select (target.starts_at at time zone time_zone)::date into class_date from public.gyms where id = target.gym_id;
    select chosen_entitlement, chosen_period into entitlement, credit_period
    from private.choose_entitlement(profile.id, target.class_type_id, class_date);
  end if;
  insert into public.bookings (gym_id, session_id, profile_id, entitlement_id, credit_period_id)
  values (target.gym_id, target.id, profile.id, entitlement, credit_period)
  returning id into new_id;
  if credit_period is not null then
    insert into public.credit_entries (gym_id, period_id, amount, reason, booking_id)
    values (target.gym_id, credit_period, -1, 'used', new_id);
  end if;
  return new_id;
end
$$;

create or replace function public.cancel_booking(booking_id uuid) returns void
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
  perform private.cancel_bookings(array[target.id]);
end
$$;

create or replace function private.end_sessions(target_sessions uuid[]) returns void
language plpgsql set search_path = ''
as $$
begin
  delete from public.class_sessions s
  where s.id = any (target_sessions) and not exists (select 1 from public.bookings b where b.session_id = s.id);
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
  perform private.cancel_bookings(array(select b.id from public.bookings b where b.session_id = target.id));
  update public.class_sessions set cancelled_at = now() where id = target.id;
end
$$;

grant execute on function public.create_product(
  uuid, public.product_kind, text, int, public.allowance_period, int, uuid[]
) to authenticated;
grant execute on function public.archive_product(uuid) to authenticated;
grant execute on function public.assign_product(uuid, uuid, date, date) to authenticated;
grant execute on function public.end_entitlement(uuid) to authenticated;
grant execute on function public.adjust_credits(uuid, int) to authenticated;
grant execute on function public.list_entitlements(uuid) to authenticated;

select cron.schedule('expire-credits', '30 2 * * *', 'select private.expire_credits()');
