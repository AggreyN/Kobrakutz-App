-- Only needed if you ran schema.sql BEFORE this update: run this whole file once in the SQL Editor.
-- Run it BEFORE the new code goes live. It's safe to run twice.

-- New bookings wait for Kobra's approval before the client sees the address.
-- Cuts already in the app count as approved (the "true"); every new one starts as a request (the "false").
alter table bookings add column if not exists approved boolean not null default true;
alter table bookings alter column approved set default false;

-- Tells Supabase's API about the new column right away
notify pgrst, 'reload schema';
