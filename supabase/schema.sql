-- Kobrakutz Booking: run this whole file once in Supabase (SQL Editor -> New query -> Run).

-- Client profiles (one per signed-in user)
create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists services (
  id bigint generated always as identity primary key,
  name text not null,
  description text,
  duration_minutes int not null check (duration_minutes > 0),
  price numeric(8,2) not null,
  active boolean not null default true,
  sort_order int not null default 0
);

-- Weekly hours. One row per working day (0 = Sunday ... 6 = Saturday). Missing day = closed.
create table if not exists availability (
  day_of_week int primary key check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null check (end_time > start_time)
);

-- Days you block off yourself (vacation, events)
create table if not exists time_off (
  id bigint generated always as identity primary key,
  off_date date not null unique,
  note text
);

create table if not exists bookings (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  service_id bigint not null references services(id),
  booking_date date not null,
  start_time time not null,
  end_time time not null,
  location_type text not null default 'shop' check (location_type in ('shop', 'house')),
  address text,
  price numeric(8,2) not null,
  house_call_fee numeric(8,2) not null default 0,
  total_price numeric(8,2) not null,
  notes text,
  status text not null default 'booked'
    check (status in ('booked', 'completed', 'cancelled', 'no_show')),
  -- false = a request waiting for Kobra. It holds the time, but the client can't see the address yet.
  approved boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists bookings_date_idx on bookings (booking_date);
create index if not exists bookings_user_idx on bookings (user_id);

-- The database itself refuses two active bookings that overlap, even if two people
-- tap "Book it" in the same second.
alter table bookings add constraint bookings_no_overlap
  exclude using gist (tsrange(booking_date + start_time, booking_date + end_time) with &&)
  where (status in ('booked', 'completed'));

-- One review per completed booking
create table if not exists reviews (
  id bigint generated always as identity primary key,
  booking_id bigint not null unique references bookings(id) on delete cascade,
  user_id uuid not null references profiles(id) on delete cascade,
  rating int not null check (rating between 1 and 5),
  comment text,
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

-- Business settings you can edit from the admin page
create table if not exists settings (
  key text primary key,
  value jsonb not null
);

create table if not exists holiday_cache (
  year int primary key,
  data jsonb not null,
  fetched_at timestamptz not null default now()
);

-- Limits how many upcoming cuts one client can hold, and how many they can book per hour.
-- Bookings are saved one at a time (the lock), so sending many requests at once can't beat it.
create or replace function enforce_booking_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  max_upcoming int := coalesce((select (value #>> '{}')::numeric::int from public.settings where key = 'max_upcoming_per_client'), 2);
begin
  perform pg_advisory_xact_lock(hashtext('kobrakutz_bookings'));
  if (select count(*) from public.bookings where user_id = new.user_id and status = 'booked'
      and booking_date >= (now() at time zone 'America/New_York')::date) >= max_upcoming then
    raise exception 'booking_limit' using errcode = 'KK001';
  end if;
  if (select count(*) from public.bookings where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'booking_rate' using errcode = 'KK002';
  end if;
  return new;
end $$;

drop trigger if exists bookings_limit on bookings;
create trigger bookings_limit before insert on bookings
  for each row when (new.status = 'booked') execute function enforce_booking_limit();

-- Replaces the weekly hours in one step: either all of it saves or nothing changes.
create or replace function save_hours(new_hours jsonb) returns void
language plpgsql set search_path = '' as $$
begin
  delete from public.availability where day_of_week >= 0;
  insert into public.availability (day_of_week, start_time, end_time)
  select h.day_of_week, h.start_time, h.end_time
  from jsonb_to_recordset(new_hours) as h(day_of_week int, start_time time, end_time time);
end $$;

-- Only the /api functions (secret key) can call these
revoke execute on function save_hours(jsonb) from public, anon, authenticated;
revoke execute on function enforce_booking_limit() from public, anon, authenticated;
grant execute on function save_hours(jsonb) to service_role;

-- Lock every table to the public. Only the /api functions (secret key) can read or write.
alter table profiles enable row level security;
alter table services enable row level security;
alter table availability enable row level security;
alter table time_off enable row level security;
alter table bookings enable row level security;
alter table reviews enable row level security;
alter table settings enable row level security;
alter table holiday_cache enable row level security;

-- Newer Supabase projects don't give API roles access to tables made in SQL.
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to service_role;

-- ---------- Starting data (all editable from the admin page) ----------
insert into services (name, description, duration_minutes, price, sort_order) values
  ('Haircut / Taper', 'Full cut or taper, finished with a lineup.', 45, 25, 1),
  ('Shape-up', 'Clean up the edges and shape without a full cut.', 30, 20, 2),
  ('Lineup', 'Sharp lineup on the hairline and beard edges.', 15, 10, 3);

-- Placeholder hours: change these in Admin -> Hours
insert into availability (day_of_week, start_time, end_time) values
  (1, '15:00', '21:00'),
  (2, '15:00', '21:00'),
  (3, '15:00', '21:00'),
  (4, '15:00', '21:00'),
  (5, '12:00', '21:00'),
  (6, '10:00', '19:00');

insert into settings (key, value) values
  ('shop_address', '""'),
  ('house_call_fee', '10'),
  ('cancel_hours', '2'),
  ('min_notice_minutes', '60'),
  ('max_days_ahead', '21'),
  ('max_upcoming_per_client', '2'),
  ('slot_step_minutes', '15')
on conflict (key) do nothing;
