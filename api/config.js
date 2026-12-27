// GET /api/config -> services, public settings, review summary
import { db, allRows } from "../lib/supabase.js";
import { route, check } from "../lib/http.js";
import { getSettings } from "../lib/settings.js";

export default route({
  GET: async (req, res) => {
    const [services, settings, reviews] = await Promise.all([
      db.from("services").select("id, name, description, duration_minutes, price").eq("active", true).order("sort_order"),
      getSettings(),
      allRows(() => db.from("reviews").select("rating").eq("hidden", false).order("id")),
    ]);
    const ratings = check(reviews, "Could not load reviews").map((r) => r.rating);
    res.setHeader("Cache-Control", "s-maxage=60");
    return {
      services: check(services, "Could not load services"),
      settings: {
        house_call_fee: Number(settings.house_call_fee),
        cancel_hours: Number(settings.cancel_hours),
        max_days_ahead: Number(settings.max_days_ahead),
      },
      reviews: {
        count: ratings.length,
        average: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      },
    };
  },
});
