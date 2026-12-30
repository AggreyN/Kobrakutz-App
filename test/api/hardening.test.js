// From the full security update, December 27 2026
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, admin, approve, book, browser, call, db, openTimes, reset, signIn } from "./helpers.js";

let owner, user, times;
before(async () => {
  owner = await signIn(ADMIN, "Kobra");
  user = await signIn("hardening@example.com", "Harper Dee");
});
beforeEach(async () => { await reset(); times = await openTimes(); });

test("bad input is a 400, never a 500", async () => {
  const send = (name, method, body, who = user) => call(name, { method, token: who.token, body });
  const results = {
    calendar: await call("calendar", { query: { service: "abc" } }),
    calendarEmpty: await call("calendar"),
    cancel: await send("bookings", "PATCH", { id: "abc" }),
    service: await send("bookings", "POST", { service_id: "x" }),
    feb30: await send("bookings", "POST", { service_id: 1, date: "2027-02-30", start_time: "15:00" }),
    dateList: await send("bookings", "POST", { service_id: 1, date: ["2027-01-04"], start_time: "15:00" }),
    review: await send("reviews", "POST", { booking_id: "x", rating: 5 }),
    json: await send("me", "POST", "{oops"),
    list: await send("me", "POST", "[1]"),
    minutes: await admin(owner, { action: "save_service", name: "x", duration_minutes: 22.5, price: 1 }),
    action: await admin(owner, { action: "constructor" }),
  };
  for (const [name, r] of Object.entries(results)) assert.equal(r.status, 400, `${name}: ${JSON.stringify(r.body)}`);
});

test("names and addresses are kept to one line, and odd characters don't break saving", async () => {
  const saved = await call("me", { method: "POST", token: user.token, body: { full_name: "Harper\r\nDee\u0000", phone: "3015550123" } });
  assert.equal(saved.body.profile.full_name, "Harper Dee");
  const { body } = await book(user, times[0], { location_type: "house", address: "9 Elm St\nATTENDEE:x" });
  assert.equal(body.booking.address, "9 Elm St ATTENDEE:x");
});

test("personal data is never cached; public settings still are", async () => {
  assert.equal((await call("me", { token: user.token })).headers["cache-control"], "private, no-store");
  assert.equal((await call("config")).headers["cache-control"], "s-maxage=60");
});

test("a Supabase outage says try again instead of signing people out", async (t) => {
  t.mock.method(console, "error", () => {});
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", (url, options) => (String(url?.url ?? url).includes("/auth/v1/user") ? Promise.resolve(new Response("{}", { status: 503 })) : real(url, options)));
  assert.equal((await call("me", { token: user.token })).status, 503);
  t.mock.restoreAll();
  assert.equal((await call("me", { token: "garbage" })).status, 401);
});

test("weekly hours save all at once, or not at all", async () => {
  const hours = async () => (await db.from("availability").select("*").order("day_of_week")).data;
  const before = await hours();
  assert.ok(before.length);
  const day = (day_of_week, start_time = "10:00", end_time = "18:00") => ({ day_of_week, start_time, end_time });
  for (const bad of [[day(1), day(1)], [day(9)], [day("1")], [day(1, "18:00", "10:00")], [null], "x"]) {
    assert.equal((await admin(owner, { action: "save_hours", hours: bad })).status, 400, JSON.stringify(bad));
  }
  // Even if the app's checks were skipped, a failure partway changes nothing
  assert.ok((await db.rpc("save_hours", { new_hours: [day(1), day(9)] })).error);
  assert.deepEqual(await hours(), before);

  assert.equal((await admin(owner, { action: "save_hours", hours: [day(2), day(4)] })).status, 200);
  assert.deepEqual((await hours()).map((h) => [h.day_of_week, h.start_time]), [[2, "10:00:00"], [4, "10:00:00"]]);
  assert.equal((await admin(owner, { action: "save_hours", hours: before.map((h) => day(h.day_of_week, h.start_time.slice(0, 5), h.end_time.slice(0, 5))) })).status, 200);
  assert.deepEqual(await hours(), before);
});

test("two saves of the hours at once never leave them empty", async () => {
  const hours = [1, 2, 3, 4, 5, 6].map((day_of_week) => ({ day_of_week, start_time: "15:00", end_time: "21:00" }));
  const results = await Promise.all([1, 2, 3, 4].map(() => admin(owner, { action: "save_hours", hours })));
  for (const r of results) assert.ok([200, 409].includes(r.status), JSON.stringify(r.body));
  assert.equal((await db.from("availability").select("day_of_week")).data.length, 6);
});

test("the public key can't change the hours through the database function", async () => {
  for (const who of [browser(), user.supabase]) assert.ok((await who.rpc("save_hours", { new_hours: [] })).error);
  assert.ok((await db.from("availability").select("day_of_week")).data.length > 0);
});

test("booking and cancelling over and over stops at 10 an hour", async () => {
  for (let i = 0; i < 10; i++) {
    const r = await book(user, times[0]);
    assert.equal(r.status, 200, `booking ${i + 1}: ${JSON.stringify(r.body)}`);
    await call("bookings", { method: "PATCH", token: user.token, body: { id: r.body.booking.id } });
  }
  assert.equal((await book(user, times[0])).status, 429);
});

test("the dashboard is right past 1,000 bookings", async () => {
  await approve(owner, (await book(user, times[0])).body.booking.id);
  const cut = (i) => ({
    user_id: user.id, service_id: 1, price: 25, total_price: 25, status: "completed",
    booking_date: new Date(Date.UTC(2024, 0, 1 + Math.floor(i / 10))).toISOString().slice(0, 10), start_time: `${10 + (i % 10)}:00`, end_time: `${10 + (i % 10)}:45`,
  });
  const stats = async () => (await call("admin", { token: owner.token, query: { view: "overview" } })).body.stats;
  assert.ifError((await db.from("bookings").insert(Array.from({ length: 999 }, (_, i) => cut(i)))).error);
  let s = await stats(); // exactly 1,000 rows
  assert.deepEqual([s.upcoming, s.completed, s.revenueEarned], [1, 999, 999 * 25]);
  assert.ifError((await db.from("bookings").insert(Array.from({ length: 201 }, (_, i) => cut(999 + i)))).error);
  s = await stats();
  assert.deepEqual([s.upcoming, s.completed, s.revenueEarned], [1, 1200, 1200 * 25]);
  const { clients } = (await call("admin", { token: owner.token, query: { view: "clients" } })).body;
  assert.equal(clients.find((c) => c.id === user.id).completed, 1200);
});
