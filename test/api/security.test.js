// Things that already worked in the review and must keep working
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, admin, book, browser, call, openTimes, reset, signIn } from "./helpers.js";

let owner, alice, bob, times;
before(async () => {
  owner = await signIn(ADMIN, "Kobra");
  alice = await signIn("alice@example.com", "Alice Ames");
  bob = await signIn("bob@example.com", "Bob Bell");
});
beforeEach(async () => { await reset(); times = await openTimes(); });

test("two people can't get the same time", async () => {
  for (const time of times.slice(0, 2)) {
    const results = await Promise.all([alice, bob, owner].map((u) => book(u, time)));
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
  }
});

test("clients can't touch or see each other's bookings", async () => {
  const { id } = (await book(alice, times[0], { notes: "private note" })).body.booking;
  assert.equal((await call("bookings", { method: "PATCH", token: bob.token, body: { id } })).status, 404);
  assert.equal((await call("reviews", { method: "POST", token: bob.token, body: { booking_id: id, rating: 1 } })).status, 404);
  assert.equal((await call("me", { token: bob.token })).body.bookings.length, 0);
  assert.doesNotMatch(JSON.stringify((await call("calendar", { query: { service: "1" } })).body), /Alice|private note|example\.com/);
});

test("price, owner and status come from the server, not the request", async () => {
  const { booking } = (await book(alice, times[0], { price: 0, total_price: 0, user_id: bob.id, status: "completed" })).body;
  assert.deepEqual([booking.total_price, booking.user_id, booking.status], [25, alice.id, "booked"]);
  assert.equal((await book(alice, times[1], { location_type: "house", address: "9 Elm Street" })).body.booking.total_price, 35);
});

test("times outside the rules are refused", async () => {
  const { date } = times[0];
  for (const bad of [{ date: "2025-01-06", start_time: "15:00" }, { date, start_time: "03:00" }, { date, start_time: "15:07" }, { date: "2099-01-05", start_time: "15:00" }]) {
    assert.equal((await book(alice, bad)).status, 409, JSON.stringify(bad));
  }
  assert.equal((await call("bookings", { method: "POST", body: { service_id: 1, ...times[0] } })).status, 401);
});

test("one review per cut, only after it's done", async () => {
  const { id } = (await book(alice, times[0])).body.booking;
  const review = (rating = 5) => call("reviews", { method: "POST", token: alice.token, body: { booking_id: id, rating, comment: "Clean" } });
  assert.equal((await review()).status, 400);
  await admin(owner, { action: "set_status", id, status: "completed" });
  assert.equal((await review(6)).status, 400);
  assert.equal((await review()).status, 200);
  assert.equal((await review()).status, 400);
  assert.equal((await call("reviews")).body.reviews[0].name, "Alice A.");
});

test("the public key can't read or write any table directly", async () => {
  await book(alice, times[0]);
  for (const who of [browser(), alice.supabase]) {
    for (const table of ["profiles", "services", "availability", "time_off", "bookings", "reviews", "settings", "holiday_cache"]) {
      const read = await who.from(table).select("*");
      assert.ok(read.error || read.data.length === 0, `${table} can be read`);
      assert.ok((await who.from(table).insert({})).error, `${table} can be written`);
    }
  }
});
