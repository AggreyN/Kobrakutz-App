// GET  /api/me -> your profile and bookings
// POST /api/me -> save your name and phone { full_name, phone }
import { db } from "../lib/supabase.js";
import { route, check, body, oneLine, HttpError } from "../lib/http.js";
import { requireUser, isAdmin } from "../lib/auth.js";
import { getSettings } from "../lib/settings.js";
import { nowInTZ } from "../lib/time.js";

async function ensureProfile(user) {
  const existing = check(await db.from("profiles").select("*").eq("id", user.id).maybeSingle(), "Could not load profile");
  if (existing) return existing;
  return check(await db.from("profiles").insert({ id: user.id, email: user.email }).select().single(), "Could not create profile");
}

export default route({
  GET: async (req) => {
    const user = await requireUser(req);
    const profile = await ensureProfile(user);
    const [bookings, reviews, settings] = await Promise.all([
      db.from("bookings").select("id, booking_date, start_time, end_time, status, location_type, address, approved, total_price, notes, services(name)")
        .eq("user_id", user.id).order("booking_date", { ascending: false }).order("start_time", { ascending: false }),
      db.from("reviews").select("booking_id, rating").eq("user_id", user.id),
      getSettings(),
    ]);
    const reviewed = new Map(check(reviews).map((r) => [r.booking_id, r.rating]));
    const today = nowInTZ().date;
    const mine = check(bookings, "Could not load bookings").map((b) => ({
      ...b,
      service: b.services?.name,
      upcoming: b.status === "booked" && b.booking_date >= today,
      review: reviewed.get(b.id) ?? null,
    }));
    // This is a home address: only send it to someone with an approved cut coming up there
    const visiting = mine.some((b) => b.upcoming && b.approved && b.location_type === "shop");
    return {
      profile,
      isAdmin: isAdmin(user),
      complete: Boolean(profile.full_name && profile.phone),
      shop_address: visiting ? settings.shop_address || "" : "",
      cancel_hours: Number(settings.cancel_hours),
      bookings: mine,
    };
  },

  POST: async (req) => {
    const user = await requireUser(req);
    await ensureProfile(user);
    const { full_name, phone } = body(req);
    const name = oneLine(full_name, 80);
    const digits = String(phone || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (name.length < 2) throw new HttpError(400, "Enter your name.");
    if (digits.length !== 10) throw new HttpError(400, "Enter a 10-digit US phone number.");
    const formatted = `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
    const profile = check(
      await db.from("profiles").update({ full_name: name, phone: formatted, email: user.email }).eq("id", user.id).select().single(),
      "Could not save profile"
    );
    return { profile };
  },
});
