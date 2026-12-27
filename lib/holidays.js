// US public holidays from Nager.Date. The holiday AND the day before are closed.
import { db } from "./supabase.js";
import { addDays } from "./time.js";

const memory = new Map();
const ONE_DAY = 24 * 60 * 60 * 1000;

export async function getHolidays(year) {
  if (memory.has(year)) return memory.get(year);

  const { data: cached } = await db.from("holiday_cache").select("data, fetched_at").eq("year", year).maybeSingle();
  if (cached && Date.now() - new Date(cached.fetched_at).getTime() < 7 * ONE_DAY) {
    memory.set(year, cached.data);
    return cached.data;
  }

  try {
    const response = await fetch(`https://date.nager.at/api/v3/PublicHolidays/${year}/US`);
    if (!response.ok) throw new Error(`Nager.Date ${response.status}`);
    const holidays = (await response.json())
      .filter((h) => h.global)
      .map((h) => ({ date: h.date, name: h.name }));
    memory.set(year, holidays);
    await db.from("holiday_cache").upsert({ year, data: holidays, fetched_at: new Date().toISOString() });
    return holidays;
  } catch (error) {
    console.error("Holiday lookup failed", error);
    return cached?.data || [];
  }
}

// Map of date -> reason for every holiday-closed date between from and to
export async function getHolidayClosures(from, to) {
  const years = [...new Set([from.slice(0, 4), to.slice(0, 4), addDays(to, 1).slice(0, 4)])].map(Number);
  const all = (await Promise.all(years.map(getHolidays))).flat();
  const closed = {};
  for (const h of all) {
    closed[h.date] = `Closed for ${h.name}`;
    const before = addDays(h.date, -1);
    if (!closed[before]) closed[before] = `Closed the day before ${h.name}`;
  }
  return closed;
}
