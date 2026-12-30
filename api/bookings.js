// POST  /api/bookings -> ask for a cut (it waits for Kobra's approval) { service_id, date, start_time, location_type, address, notes }
// PATCH /api/bookings -> cancel your booking { id }
import { db } from "../lib/supabase.js";
import { route, check, body, oneLine, toId, HttpError } from "../lib/http.js";
import { requireUser } from "../lib/auth.js";
import { loadContext, getService, daySlots } from "../lib/schedule.js";
import { isValidDate, isValidTime, toMinutes, toTime, nowInTZ, minutesUntil } from "../lib/time.js";
import { sendMail } from "../lib/mail.js";
import { prettyDate, prettyTime } from "../lib/format.js";

export default route({
  POST: async (req) => {
    const user = await requireUser(req);
    const input = body(req);
    const profile = check(await db.from("profiles").select("*").eq("id", user.id).maybeSingle());
    if (!profile?.full_name || !profile?.phone) throw new HttpError(400, "Add your name and phone number first.");

    const service = await getService(toId(input.service_id));
    if (!service) throw new HttpError(400, "That service isn't available.");
    if (!isValidDate(input.date) || !isValidTime(input.start_time)) throw new HttpError(400, "Pick a day and time.");
    const house = input.location_type === "house";
    const address = oneLine(input.address, 200);
    if (house && address.length < 6) throw new HttpError(400, "Enter the address for your house call.");

    const ctx = await loadContext(input.date, input.date);
    const today = nowInTZ().date;
    const upcoming = check(
      await db.from("bookings").select("id", { count: "exact" }).eq("user_id", user.id).eq("status", "booked").gte("booking_date", today)
    );
    const limit = Number(ctx.settings.max_upcoming_per_client);
    const tooMany = () => new HttpError(400, `You already have ${limit} upcoming cut${limit === 1 ? "" : "s"} booked. Cancel one or wait until after your next cut.`);
    if (upcoming.length >= limit) throw tooMany();

    // Re-check the slot right before saving, so two people can't grab the same time
    const day = daySlots(input.date, service.duration_minutes, ctx, ctx.bookingsByDate[input.date] || []);
    if (!day.slots.some((s) => s.time === input.start_time && s.status === "open")) {
      throw new HttpError(409, "That time was just taken. Please pick another one.");
    }

    const fee = house ? Number(ctx.settings.house_call_fee) : 0;
    const inserted = await db.from("bookings").insert({
      user_id: user.id,
      service_id: service.id,
      booking_date: input.date,
      start_time: input.start_time,
      end_time: toTime(toMinutes(input.start_time) + service.duration_minutes),
      location_type: house ? "house" : "shop",
      address: house ? address : null,
      price: service.price,
      house_call_fee: fee,
      total_price: Number(service.price) + fee,
      notes: String(input.notes || "").trim().slice(0, 300) || null,
    }).select().single();
    // KK001 = the database's own limit check (see schema.sql), for requests sent at the same moment
    if (inserted.error?.code === "KK001") throw tooMany();
    // KK002 = too many bookings in one hour (also checked by the database)
    if (inserted.error?.code === "KK002") throw new HttpError(429, "That's a lot of bookings in one hour. Try again later, or text Kobra.");
    // 23P01 = overlaps another booking that was saved a moment earlier (40P01 = two saves collided)
    if (["23P01", "40P01"].includes(inserted.error?.code)) throw new HttpError(409, "That time was just taken. Please pick another one.");
    const booking = check(inserted, "Could not save your booking");

    const when = `${prettyDate(booking.booking_date)} at ${prettyTime(booking.start_time)}`;
    const where = house ? `House call: ${address}` : "At Kobra's place";
    // The address is private: it's only sent once Kobra approves (see approve in admin.js)
    const next = house ? "You'll get an email when Kobra confirms it." : "You'll get an email with the address when Kobra confirms it.";
    const site = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    await Promise.all([
      sendMail(user.email, `Request sent: ${service.name}, ${when}`,
        `Hi ${profile.full_name.split(" ")[0]},\n\nKobra got your request for a ${service.name} on ${when}. That time is held for you, but it isn't confirmed yet. ${next}\n\n${where}\nTotal: $${booking.total_price} (Cash, Cash App, or Zelle)\n\nNeed to cancel? Open the app and go to My cuts.\n\nKobrakutz`),
      sendMail(process.env.ADMIN_EMAIL, `Approve? ${profile.full_name}, ${when}`,
        `${profile.full_name} wants a ${service.name} on ${when}.\n${where}\nPhone: ${profile.phone}\nEmail: ${user.email}\nTotal: $${booking.total_price}${booking.notes ? `\nNotes: ${booking.notes}` : ""}\n\nThey can't see your address until you approve. Approve or decline: ${site ? `https://${site}/admin.html` : "open the app and go to Admin"}`),
    ]);

    return { booking };
  },

  PATCH: async (req) => {
    const user = await requireUser(req);
    const { id } = body(req);
    const booking = check(await db.from("bookings").select("*, services(name)").eq("id", toId(id)).eq("user_id", user.id).maybeSingle());
    if (!booking || booking.status !== "booked") throw new HttpError(404, "Booking not found.");
    const ctx = await loadContext(booking.booking_date, booking.booking_date);
    // A request Kobra hasn't approved can be taken back any time
    if (booking.approved && minutesUntil(booking.booking_date, booking.start_time) < Number(ctx.settings.cancel_hours) * 60) {
      throw new HttpError(400, `Cuts can't be cancelled in the app less than ${ctx.settings.cancel_hours} hours before. Text Kobra instead.`);
    }
    check(await db.from("bookings").update({ status: "cancelled" }).eq("id", booking.id), "Could not cancel");
    await sendMail(process.env.ADMIN_EMAIL, `Cancelled: ${prettyDate(booking.booking_date)} at ${prettyTime(booking.start_time)}`,
      `A client cancelled their ${booking.services?.name} on ${prettyDate(booking.booking_date)} at ${prettyTime(booking.start_time)}. That time is open again.`);
    return { ok: true };
  },
});
