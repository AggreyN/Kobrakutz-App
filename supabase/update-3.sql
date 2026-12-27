-- Only needed if you ran schema.sql BEFORE this update: run this whole file once in the SQL Editor.
-- It includes everything in update-1.sql and update-2.sql, so you can skip those.
-- It's safe to run twice, and it doesn't change your bookings, hours or settings.

-- The database itself refuses two active bookings that overlap (skipped if you already have this).
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'bookings_no_overlap') then
    alter table bookings add constraint bookings_no_overlap
      exclude using gist (tsrange(booking_date + start_time, booking_date + end_time) with &&)
      where (status in ('booked', 'completed'));
  end if;
end $$;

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

-- Tells Supabase's API about the new function right away
notify pgrst, 'reload schema';
