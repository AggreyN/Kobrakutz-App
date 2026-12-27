// Works out which days are open and which start times a service fits into.
import { db } from "./supabase.js";
import { check } from "./http.js";
import { getSettings } from "./settings.js";
import { getHolidayClosures } from "./holidays.js";
import { toMinutes, toTime, dayOfWeek, daysBetween, nowInTZ, addDays } from "./time.js";

// ---------- pure logic (tested in schedule.test.js) ----------

// Why a day is closed, or null if it's open
export function dayClosure(date, ctx) {
  const diff = daysBetween(ctx.now.date, date);
  if (diff < 0) return "That day has passed";
  if (diff > Number(ctx.settings.max_days_ahead)) return "Not open for booking yet";
  if (ctx.holidayClosures[date]) return ctx.holidayClosures[date];
  if (date in ctx.timeOff) return ctx.timeOff[date] || "Kobra is off this day";
  if (!ctx.hoursByDay[dayOfWeek(date)]) return "Closed this day";
  return null;
}

// Every start time for a service on a date: "open" (bookable) or "booked" (someone has it)
export function daySlots(date, duration, ctx, bookings) {
  const reason = dayClosure(date, ctx);
  if (reason) return { date, closed: true, reason, open: 0, slots: [], hours: null, busy: [] };

  const hours = ctx.hoursByDay[dayOfWeek(date)];
  const open = toMinutes(hours.start_time);
  const close = toMinutes(hours.end_time);
  const step = Number(ctx.settings.slot_step_minutes) || 15;
  const earliest = date === ctx.now.date ? ctx.now.minutes + Number(ctx.settings.min_notice_minutes) : -1;
  const busy = bookings.map((b) => ({ start: toMinutes(b.start_time), end: toMinutes(b.end_time) }));

  const slots = [];
  for (let start = open; start + duration <= close; start += step) {
    if (start < earliest) continue;
    const end = start + duration;
    if (!busy.some((b) => start < b.end && end > b.start)) slots.push({ time: toTime(start), status: "open" });
    else if (busy.some((b) => start >= b.start && start < b.end)) slots.push({ time: toTime(start), status: "booked" });
  }
  const openCount = slots.filter((s) => s.status === "open").length;
  return {
    date, closed: false, open: openCount, slots,
    hours: { start: toTime(open), end: toTime(close) },
    busy: busy.map((b) => ({ start: toTime(b.start), end: toTime(b.end) })),
    reason: openCount ? null : (busy.length ? "Fully booked" : "No times left today"),
  };
}

// ---------- loading from the database ----------

export async function loadContext(from, to) {
  const [settings, hours, timeOff, bookings, holidayClosures] = await Promise.all([
    getSettings(),
    db.from("availability").select("day_of_week, start_time, end_time").then((r) => check(r, "Could not load hours")),
    db.from("time_off").select("off_date, note").gte("off_date", from).lte("off_date", to).then((r) => check(r, "Could not load days off")),
    db.from("bookings").select("booking_date, start_time, end_time").gte("booking_date", from).lte("booking_date", to)
      .in("status", ["booked", "completed"]).then((r) => check(r, "Could not load bookings")),
    getHolidayClosures(from, to),
  ]);
  return {
    now: nowInTZ(),
    settings,
    hoursByDay: Object.fromEntries(hours.map((h) => [h.day_of_week, h])),
    timeOff: Object.fromEntries(timeOff.map((t) => [t.off_date, t.note || ""])),
    holidayClosures,
    bookingsByDate: bookings.reduce((map, b) => ((map[b.booking_date] ||= []).push(b), map), {}),
  };
}

export async function getService(id) {
  const service = check(await db.from("services").select("*").eq("id", id).maybeSingle(), "Could not load service");
  return service && service.active ? service : null;
}

export function dayRange(from, count) {
  return Array.from({ length: count }, (_, i) => addDays(from, i));
}
