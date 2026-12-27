-- Replaced by update-3.sql, which includes this and more. Run that one instead, and don't run this after it.

-- The database also enforces "max upcoming cuts per client". Bookings are saved one at a time
-- (the lock), so sending many requests at once can't slip past the limit.
create or replace function enforce_booking_limit() returns trigger
language plpgsql set search_path = '' as $$
declare
  max_upcoming int;
  upcoming int;
begin
  perform pg_advisory_xact_lock(hashtext('kobrakutz_bookings'));
  select (value #>> '{}')::int into max_upcoming from public.settings where key = 'max_upcoming_per_client';
  select count(*) into upcoming from public.bookings
    where user_id = new.user_id and status = 'booked'
      and booking_date >= (now() at time zone 'America/New_York')::date;
  if upcoming >= coalesce(max_upcoming, 2) then
    raise exception 'Too many upcoming bookings' using errcode = 'KK001';
  end if;
  return new;
end $$;

drop trigger if exists bookings_limit on bookings;
create trigger bookings_limit before insert on bookings
  for each row when (new.status = 'booked') execute function enforce_booking_limit();
