// Admin only (ADMIN_EMAIL).
// GET  /api/admin?view=overview|bookings|clients|reviews|setup
// POST /api/admin { action, ... }
import { db } from "../lib/supabase.js";
import { route, check, body, HttpError } from "../lib/http.js";
import { requireAdmin } from "../lib/auth.js";
import { getSettings, DEFAULTS } from "../lib/settings.js";
import { nowInTZ, addDays, dayOfWeek, isValidDate, isValidTime, toMinutes } from "../lib/time.js";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

// Monday of the week a date falls in
function weekOf(date) {
  const wd = dayOfWeek(date);
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}
function nyDate(iso) { return nowInTZ(new Date(iso)).date; }

async function overview() {
  const now = nowInTZ();
  const today = now.date;
  const [profiles, bookings, reviews] = await Promise.all([
    db.from("profiles").select("id, full_name, created_at, last_seen_at").then((r) => check(r)),
    db.from("bookings").select("id, user_id, booking_date, start_time, end_time, status, location_type, address, total_price, notes, services(name), profiles(full_name, phone, email)")
      .order("booking_date").order("start_time").then((r) => check(r)),
    db.from("reviews").select("rating, hidden, created_at").then((r) => check(r)),
  ]);

  const minutesAgo = (iso) => (Date.now() - new Date(iso).getTime()) / 60000;
  const active = bookings.filter((b) => b.status !== "cancelled");
  const completed = bookings.filter((b) => b.status === "completed");
  const upcoming = bookings.filter((b) => b.status === "booked" && b.booking_date >= today);
  const monthKey = today.slice(0, 7);
  const sum = (list) => list.reduce((n, b) => n + Number(b.total_price), 0);
  const ratings = reviews.map((r) => r.rating);

  // Last 8 weeks + next 2 weeks of bookings, and last 8 weeks of sign-ups
  const thisWeek = weekOf(today);
  const weeks = Array.from({ length: 10 }, (_, i) => addDays(thisWeek, (i - 7) * 7));
  const perWeek = weeks.map((w) => active.filter((b) => weekOf(b.booking_date) === w).length);
  const signupWeeks = weeks.slice(0, 8);
  const signups = signupWeeks.map((w) => profiles.filter((p) => weekOf(nyDate(p.created_at)) === w).length);

  const byWeekday = WEEKDAYS.map((_, i) => active.filter((b) => dayOfWeek(b.booking_date) === i).length);
  const byService = {};
  for (const b of active) byService[b.services?.name || "Other"] = (byService[b.services?.name || "Other"] || 0) + 1;
  const hourCounts = {};
  for (const b of active) { const h = Number(b.start_time.slice(0, 2)); hourCounts[h] = (hourCounts[h] || 0) + 1; }
  const busiestHour = Object.entries(hourCounts).sort((a, b) => b[1] - a[1])[0];

  const finished = bookings.filter((b) => ["completed", "no_show"].includes(b.status) || (b.status === "cancelled"));
  return {
    today,
    todayBookings: upcoming.filter((b) => b.booking_date === today),
    nextBookings: upcoming.filter((b) => b.booking_date > today).slice(0, 8),
    stats: {
      clients: profiles.length,
      newThisWeek: profiles.filter((p) => nyDate(p.created_at) >= thisWeek).length,
      newThisMonth: profiles.filter((p) => nyDate(p.created_at).startsWith(monthKey)).length,
      activeNow: profiles.filter((p) => minutesAgo(p.last_seen_at) <= 15).length,
      activeToday: profiles.filter((p) => minutesAgo(p.last_seen_at) <= 1440).length,
      bookingsTotal: active.length,
      upcoming: upcoming.length,
      completed: completed.length,
      cancelled: bookings.filter((b) => b.status === "cancelled").length,
      noShows: bookings.filter((b) => b.status === "no_show").length,
      cancelRate: finished.length ? Math.round((bookings.filter((b) => b.status === "cancelled").length / finished.length) * 100) : 0,
      repeatClients: Object.values(completed.reduce((m, b) => ((m[b.user_id] = (m[b.user_id] || 0) + 1), m), {})).filter((n) => n > 1).length,
      revenueEarned: sum(completed),
      revenueThisMonth: sum(completed.filter((b) => b.booking_date.startsWith(monthKey))),
      revenueBooked: sum(upcoming),
      houseCalls: active.filter((b) => b.location_type === "house").length,
      reviews: ratings.length,
      rating: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      busiestDay: byWeekday.some((n) => n) ? WEEKDAYS[byWeekday.indexOf(Math.max(...byWeekday))] : null,
      busiestHour: busiestHour ? Number(busiestHour[0]) : null,
      topService: Object.entries(byService).sort((a, b) => b[1] - a[1])[0]?.[0] || null,
    },
    charts: { weeks, perWeek, signupWeeks, signups, weekdays: WEEKDAYS, byWeekday, byService },
  };
}

async function listBookings(scope) {
  const today = nowInTZ().date;
  let q = db.from("bookings").select("id, booking_date, start_time, end_time, status, location_type, address, total_price, notes, created_at, services(name), profiles(full_name, phone, email)");
  q = scope === "past"
    ? q.or(`booking_date.lt.${today},status.neq.booked`).order("booking_date", { ascending: false }).order("start_time", { ascending: false }).limit(200)
    : q.gte("booking_date", today).eq("status", "booked").order("booking_date").order("start_time");
  return { bookings: check(await q, "Could not load bookings") };
}

async function listClients() {
  const [profiles, bookings] = await Promise.all([
    db.from("profiles").select("*").order("last_seen_at", { ascending: false }).then((r) => check(r)),
    db.from("bookings").select("user_id, status, booking_date, total_price").then((r) => check(r)),
  ]);
  return {
    clients: profiles.map((p) => {
      const mine = bookings.filter((b) => b.user_id === p.id);
      const done = mine.filter((b) => b.status === "completed");
      return {
        ...p,
        bookings: mine.filter((b) => b.status !== "cancelled").length,
        completed: done.length,
        noShows: mine.filter((b) => b.status === "no_show").length,
        spent: done.reduce((n, b) => n + Number(b.total_price), 0),
        lastCut: done.map((b) => b.booking_date).sort().at(-1) || null,
      };
    }),
  };
}

async function listReviews() {
  return {
    reviews: check(await db.from("reviews")
      .select("id, rating, comment, hidden, created_at, profiles(full_name), bookings(booking_date, services(name))")
      .order("created_at", { ascending: false }), "Could not load reviews"),
  };
}

async function setup() {
  const today = nowInTZ().date;
  const [hours, timeOff, services, settings] = await Promise.all([
    db.from("availability").select("*").order("day_of_week").then((r) => check(r)),
    db.from("time_off").select("*").gte("off_date", today).order("off_date").then((r) => check(r)),
    db.from("services").select("*").order("sort_order").then((r) => check(r)),
    getSettings(),
  ]);
  return { hours, timeOff, services, settings };
}

// ---------- actions ----------
const actions = {
  async set_status({ id, status }) {
    if (!["booked", "completed", "cancelled", "no_show"].includes(status)) throw new HttpError(400, "Unknown status");
    const result = await db.from("bookings").update({ status }).eq("id", Number(id));
    if (result.error?.code === "23P01") throw new HttpError(409, "Another booking has that time now.");
    check(result, "Could not update booking");
  },

  async save_hours({ hours }) {
    if (!Array.isArray(hours)) throw new HttpError(400, "Send hours");
    for (const h of hours) {
      if (!isValidTime(h.start_time) || !isValidTime(h.end_time) || toMinutes(h.end_time) <= toMinutes(h.start_time)) {
        throw new HttpError(400, `${WEEKDAYS[h.day_of_week]}: closing time must be after opening time.`);
      }
    }
    check(await db.from("availability").delete().gte("day_of_week", 0), "Could not save hours");
    if (hours.length) {
      check(await db.from("availability").insert(hours.map((h) => ({ day_of_week: Number(h.day_of_week), start_time: h.start_time, end_time: h.end_time }))), "Could not save hours");
    }
  },

  async add_time_off({ date, note }) {
    if (!isValidDate(date)) throw new HttpError(400, "Pick a date.");
    check(await db.from("time_off").upsert({ off_date: date, note: String(note || "").slice(0, 80) || null }, { onConflict: "off_date" }), "Could not block that day");
  },

  async remove_time_off({ id }) {
    check(await db.from("time_off").delete().eq("id", Number(id)), "Could not remove that day");
  },

  async save_service(s) {
    const row = {
      name: String(s.name || "").trim().slice(0, 60),
      description: String(s.description || "").trim().slice(0, 160) || null,
      duration_minutes: Number(s.duration_minutes),
      price: Number(s.price),
      active: s.active !== false,
      sort_order: Number(s.sort_order) || 0,
    };
    if (!row.name) throw new HttpError(400, "Give the service a name.");
    if (!(row.duration_minutes >= 5 && row.duration_minutes <= 480)) throw new HttpError(400, "Length must be 5 to 480 minutes.");
    if (!(row.price >= 0)) throw new HttpError(400, "Enter a price.");
    const q = s.id ? db.from("services").update(row).eq("id", Number(s.id)) : db.from("services").insert(row);
    check(await q, "Could not save service");
  },

  async save_settings(input) {
    const rows = Object.keys(DEFAULTS).filter((k) => k in input).map((key) => ({
      key, value: key === "shop_address" ? String(input[key]).slice(0, 200) : Number(input[key]),
    }));
    if (rows.some((r) => r.key !== "shop_address" && !(r.value >= 0))) throw new HttpError(400, "Numbers can't be negative.");
    check(await db.from("settings").upsert(rows), "Could not save settings");
  },

  async hide_review({ id, hidden }) {
    check(await db.from("reviews").update({ hidden: Boolean(hidden) }).eq("id", Number(id)), "Could not update review");
  },
};

export default route({
  GET: async (req) => {
    await requireAdmin(req);
    const view = req.query.view || "overview";
    if (view === "overview") return overview();
    if (view === "bookings") return listBookings(req.query.scope);
    if (view === "clients") return listClients();
    if (view === "reviews") return listReviews();
    if (view === "setup") return setup();
    throw new HttpError(400, "Unknown view");
  },
  POST: async (req) => {
    await requireAdmin(req);
    const input = body(req);
    const action = actions[input.action];
    if (!action) throw new HttpError(400, "Unknown action");
    await action(input);
    return { ok: true };
  },
});
