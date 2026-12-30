// Admin only (ADMIN_EMAIL).
// GET  /api/admin?view=overview|bookings|clients|reviews|setup
// POST /api/admin { action, ... }
import { db, allRows } from "../lib/supabase.js";
import { route, check, body, toId, HttpError } from "../lib/http.js";
import { requireAdmin } from "../lib/auth.js";
import { getSettings, DEFAULTS } from "../lib/settings.js";
import { nowInTZ, addDays, dayOfWeek, isValidDate, isValidTime, toMinutes, minutesUntil } from "../lib/time.js";
import { sendMail } from "../lib/mail.js";
import { prettyDate, prettyTime } from "../lib/format.js";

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
    allRows(() => db.from("profiles").select("id, full_name, created_at, last_seen_at").order("id")).then((r) => check(r)),
    allRows(() => db.from("bookings").select("id, user_id, booking_date, start_time, end_time, status, location_type, address, approved, total_price, notes, services(name), profiles(full_name, phone, email)")
      .order("booking_date").order("start_time").order("id")).then((r) => check(r)),
    allRows(() => db.from("reviews").select("rating, hidden, created_at").order("id")).then((r) => check(r)),
  ]);

  const minutesAgo = (iso) => (Date.now() - new Date(iso).getTime()) / 60000;
  const active = bookings.filter((b) => b.status !== "cancelled" && b.approved);
  const cancelled = bookings.filter((b) => b.status === "cancelled" && b.approved); // declined requests don't count
  const completed = bookings.filter((b) => b.status === "completed");
  const ahead = bookings.filter((b) => b.status === "booked" && b.booking_date >= today);
  const upcoming = ahead.filter((b) => b.approved);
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

  const finished = bookings.filter((b) => ["completed", "no_show"].includes(b.status)).concat(cancelled);
  return {
    today,
    requests: ahead.filter((b) => !b.approved),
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
      cancelled: cancelled.length,
      noShows: bookings.filter((b) => b.status === "no_show").length,
      cancelRate: finished.length ? Math.round((cancelled.length / finished.length) * 100) : 0,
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
  let q = db.from("bookings").select("id, booking_date, start_time, end_time, status, location_type, address, approved, total_price, notes, created_at, services(name), profiles(full_name, phone, email)");
  q = scope === "past"
    ? q.or(`booking_date.lt.${today},status.neq.booked`).order("booking_date", { ascending: false }).order("start_time", { ascending: false }).limit(200)
    : q.gte("booking_date", today).eq("status", "booked").order("booking_date").order("start_time");
  return { bookings: check(await q, "Could not load bookings") };
}

async function listClients() {
  const [profiles, bookings] = await Promise.all([
    allRows(() => db.from("profiles").select("*").order("id")).then((r) => check(r)),
    allRows(() => db.from("bookings").select("user_id, status, booking_date, total_price").order("id")).then((r) => check(r)),
  ]);
  profiles.sort((a, b) => new Date(b.last_seen_at) - new Date(a.last_seen_at)); // most recently active first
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
    reviews: check(await allRows(() => db.from("reviews")
      .select("id, rating, comment, hidden, created_at, profiles(full_name), bookings(booking_date, services(name))")
      .order("created_at", { ascending: false }).order("id")), "Could not load reviews"),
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
  // Confirms a request. Only now does the client get your address (by email and in My cuts).
  async approve({ id }) {
    const approved = check(await db.from("bookings").update({ approved: true })
      .eq("id", toId(id)).eq("status", "booked").eq("approved", false)
      .select("booking_date, start_time, location_type, address, total_price, services(name), profiles(full_name, email)").maybeSingle(), "Could not approve");
    if (!approved) { // a double tap is fine; a request the client just cancelled isn't
      const now = check(await db.from("bookings").select("status").eq("id", toId(id)).maybeSingle(), "Could not load booking");
      if (now?.status === "booked") return {};
      throw new HttpError(409, "That request was cancelled. Refresh to see what's left.");
    }
    if (minutesUntil(approved.booking_date, approved.start_time) < 0) return {};
    const { shop_address } = await getSettings();
    const what = `${approved.services?.name || "cut"} on ${prettyDate(approved.booking_date)} at ${prettyTime(approved.start_time)}`;
    const where = approved.location_type === "house" ? `House call: ${approved.address}`
      : shop_address ? `At: ${shop_address}` : "At Kobra's place. Kobra will text you the address.";
    const first = (approved.profiles?.full_name || "there").split(" ")[0];
    const emailed = await sendMail(approved.profiles?.email, `You're booked: ${what}`,
      `Hi ${first},\n\nKobra confirmed your ${what}.\n${where}\nTotal: $${approved.total_price} (Cash, Cash App, or Zelle)\n\nNeed to cancel? Open the app and go to My cuts.\n\nKobrakutz`);
    return { emailed };
  },

  async set_status({ id, status }) {
    if (!["booked", "completed", "cancelled", "no_show"].includes(status)) throw new HttpError(400, "Unknown status");
    const before = check(await db.from("bookings").select("status, approved, booking_date, start_time, services(name), profiles(full_name, email)")
      .eq("id", toId(id)).maybeSingle(), "Could not load booking");
    if (!before) throw new HttpError(404, "Booking not found.");
    if (!before.approved && status === "booked" && before.status === "booked") throw new HttpError(400, "Approve this request instead.");
    // Any change except cancelling also approves it: you did the cut, or you put it back on.
    // Matching the old status too means a double tap can't email the client twice
    const result = await db.from("bookings").update(status === "cancelled" ? { status } : { status, approved: true }).eq("id", toId(id)).eq("status", before.status).select("id");
    if (["23P01", "40P01"].includes(result.error?.code)) throw new HttpError(409, "Another booking has that time now.");
    const changed = check(result, "Could not update booking").length > 0 && status !== before.status;

    // Tell the client when their upcoming cut is called off or put back on
    const cancelled = status === "cancelled";
    const restored = before.status === "cancelled" && status === "booked";
    if (!changed || !(cancelled || restored) || minutesUntil(before.booking_date, before.start_time) < 0) return {};
    const what = `${before.services?.name || "cut"} on ${prettyDate(before.booking_date)} at ${prettyTime(before.start_time)}`;
    const first = (before.profiles?.full_name || "there").split(" ")[0];
    const emailed = await sendMail(before.profiles?.email,
      cancelled ? `${before.approved ? "Cancelled" : "Not confirmed"}: your ${what}` : `Back on: your ${what}`,
      cancelled
        ? `Hi ${first},\n\n${before.approved ? `Kobra had to cancel your ${what}.` : `Kobra can't take your ${what}.`} You don't need to do anything.\n\nWant another time? Open the app and book a new one.\n\nKobrakutz`
        : `Hi ${first},\n\nYour ${what} is back on. See you then.\n\nCan't make it? Open the app and go to My cuts.\n\nKobrakutz`);
    return { emailed };
  },

  // One database call, so a failure partway leaves your old hours in place
  async save_hours({ hours }) {
    if (!Array.isArray(hours)) throw new HttpError(400, "Send hours");
    const seen = new Set();
    for (const h of hours) {
      if (!Number.isInteger(h?.day_of_week) || h.day_of_week < 0 || h.day_of_week > 6 || seen.has(h.day_of_week)) throw new HttpError(400, "Send each day once.");
      seen.add(h.day_of_week);
      if (!isValidTime(h.start_time) || !isValidTime(h.end_time) || toMinutes(h.end_time) <= toMinutes(h.start_time)) {
        throw new HttpError(400, `${WEEKDAYS[h.day_of_week]}: closing time must be after opening time.`);
      }
    }
    const rows = hours.map(({ day_of_week, start_time, end_time }) => ({ day_of_week, start_time, end_time }));
    const result = await db.rpc("save_hours", { new_hours: rows });
    if (result.error?.code === "PGRST202") throw new HttpError(500, "Run the newest supabase/update file in Supabase first. Your hours weren't changed.");
    if (result.error?.code === "23505") throw new HttpError(409, "Your hours were just saved somewhere else. Refresh and check them.");
    check(result, "Could not save hours");
  },

  // If people are already booked that day, asks what to do first: existing = "keep" or "cancel"
  async add_time_off({ date, note, existing }) {
    if (!isValidDate(date)) throw new HttpError(400, "Pick a date.");
    const booked = async () => check(await db.from("bookings").select("id, start_time, services(name), profiles(full_name)")
      .eq("booking_date", date).eq("status", "booked").order("start_time"), "Could not check that day");
    if (!["keep", "cancel"].includes(existing)) {
      const list = await booked();
      if (list.length) return { needsChoice: list.map((b) => ({ name: b.profiles?.full_name, start_time: b.start_time, service: b.services?.name })) };
    }
    check(await db.from("time_off").upsert({ off_date: date, note: String(note || "").slice(0, 80) || null }, { onConflict: "off_date" }), "Could not block that day");
    if (existing !== "cancel") return {};

    // The day is blocked first, so nobody can book while these are cancelled
    const notEmailed = [];
    let cancelled = 0;
    for (const b of await booked()) {
      const { emailed } = await actions.set_status({ id: b.id, status: "cancelled" });
      cancelled += 1;
      if (emailed === false) notEmailed.push(b.profiles?.full_name || "Client");
    }
    return { cancelled, notEmailed };
  },

  async remove_time_off({ id }) {
    check(await db.from("time_off").delete().eq("id", toId(id)), "Could not remove that day");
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
    const q = s.id ? db.from("services").update(row).eq("id", toId(s.id)) : db.from("services").insert(row);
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
    check(await db.from("reviews").update({ hidden: Boolean(hidden) }).eq("id", toId(id)), "Could not update review");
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
    if (!Object.hasOwn(actions, input.action)) throw new HttpError(400, "Unknown action");
    return { ok: true, ...(await actions[input.action](input)) };
  },
});
