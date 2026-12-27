// GET /api/calendar?service=1 -> every bookable day: hours, booked blocks (times only), and open start times
import { route, toId, HttpError } from "../lib/http.js";
import { loadContext, getService, daySlots, dayRange } from "../lib/schedule.js";
import { getSettings } from "../lib/settings.js";
import { nowInTZ, addDays } from "../lib/time.js";

export default route({
  GET: async (req) => {
    const service = await getService(toId(req.query.service));
    if (!service) throw new HttpError(404, "Choose your cut first.");
    const { max_days_ahead } = await getSettings();
    const count = Math.min(Math.max(Number(max_days_ahead) || 21, 1), 90) + 1;
    const from = nowInTZ().date;
    const ctx = await loadContext(from, addDays(from, count - 1));
    return {
      days: dayRange(from, count).map((date) => {
        const d = daySlots(date, service.duration_minutes, ctx, ctx.bookingsByDate[date] || []);
        return {
          date, closed: d.closed, reason: d.reason, hours: d.hours, busy: d.busy,
          open: d.slots.filter((s) => s.status === "open").map((s) => s.time),
        };
      }),
    };
  },
});
