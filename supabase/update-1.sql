-- Only needed if you ran schema.sql BEFORE this update. Run once in the SQL Editor.

-- The database itself refuses two active bookings that overlap, even if two people
-- tap "Book it" in the same second.
alter table bookings add constraint bookings_no_overlap
  exclude using gist (tsrange(booking_date + start_time, booking_date + end_time) with &&)
  where (status in ('booked', 'completed'));
