// GET  /api/reviews -> public reviews
// POST /api/reviews -> review a completed cut { booking_id, rating, comment }
import { db } from "../lib/supabase.js";
import { route, check, body, toId, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { shortName } from "../lib/format.js";

export default route({
  GET: async () => {
    const rows = check(await db.from("reviews")
      .select("id, rating, comment, created_at, profiles(full_name), bookings(services(name))")
      .eq("hidden", false).order("created_at", { ascending: false }).limit(100), "Could not load reviews");
    return {
      reviews: rows.map((r) => ({
        id: r.id, rating: r.rating, comment: r.comment, created_at: r.created_at,
        name: shortName(r.profiles?.full_name), service: r.bookings?.services?.name,
      })),
    };
  },

  POST: async (req) => {
    const user = await requireUser(req);
    const { booking_id, rating, comment } = body(req);
    const stars = Number(rating);
    if (!Number.isInteger(stars) || stars < 1 || stars > 5) throw new HttpError(400, "Pick 1 to 5 stars.");
    const booking = check(await db.from("bookings").select("id, status").eq("id", toId(booking_id)).eq("user_id", user.id).maybeSingle());
    if (!booking) throw new HttpError(404, "Booking not found.");
    if (booking.status !== "completed") throw new HttpError(400, "You can review a cut after it's done.");
    const { error } = await db.from("reviews").insert({
      booking_id: booking.id, user_id: user.id, rating: stars, comment: String(comment || "").trim().slice(0, 600) || null,
    });
    if (error?.code === "23505") throw new HttpError(400, "You already reviewed this cut.");
    if (error) throw error;
    return { ok: true };
  },
});
