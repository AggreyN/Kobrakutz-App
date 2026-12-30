// The six launch blockers from the December 2026 review (the third is in test/unit/deploy.test.js)
import { test, describe, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, admin, approve, book, browser, call, db, emailsTo, mail, openTimes, reset, signIn } from "./helpers.js";

const HOME = "123 Secret Home St";
let owner, intruder, times;

before(async () => {
  // The worst case: someone already has a working password account on the admin email,
  // which can happen if "Confirm email" was ever off.
  await db.auth.admin.createUser({ email: ADMIN, password: "Attacker1!", email_confirm: true });
  const { data, error } = await browser().auth.signInWithPassword({ email: ADMIN, password: "Attacker1!" });
  assert.ifError(error);
  assert.ok(data.session, "the attack needs a session to be a real test");
  intruder = { token: data.session.access_token };
  owner = await signIn(ADMIN, "Kobra");
  await admin(owner, { action: "save_settings", shop_address: HOME, max_upcoming_per_client: 2 });
});
beforeEach(async () => { await reset(); times = await openTimes(); });

const address = async (user) => (await call("me", { token: user.token })).body.shop_address;

describe("1. home address", () => {
  test("hidden until Kobra approves a cut there, and hidden again after cancelling", async () => {
    const user = await signIn("address@example.com");
    assert.equal(await address(user), "");
    const { body } = await book(user, times[0]);
    assert.equal(await address(user), "");
    assert.equal((await approve(owner, body.booking.id)).status, 200);
    assert.equal(await address(user), HOME);
    assert.equal((await call("bookings", { method: "PATCH", token: user.token, body: { id: body.booking.id } })).status, 200);
    assert.equal(await address(user), "");
  });
  test("hidden from house-call clients, and once the cut is done", async () => {
    const user = await signIn("address2@example.com");
    const house = await book(user, times[0], { location_type: "house", address: "9 Elm Street" });
    assert.equal(house.status, 200);
    await approve(owner, house.body.booking.id);
    assert.equal(await address(user), "");
    const shop = await book(user, times[1]);
    await admin(owner, { action: "set_status", id: shop.body.booking.id, status: "completed" });
    assert.equal(await address(user), "");
  });
  test("not in anything a signed-out visitor can load", async () => {
    for (const [name, query] of [["config"], ["calendar", { service: "1" }], ["reviews"]]) {
      assert.doesNotMatch(JSON.stringify((await call(name, { query })).body), /Secret Home/);
    }
  });
});

test("2. day-off reasons stay private", async () => {
  const { date } = times[0];
  assert.equal((await admin(owner, { action: "add_time_off", date, note: "Out of town, Miami" })).status, 200);
  const { body } = await call("calendar", { query: { service: "1" } });
  assert.doesNotMatch(JSON.stringify(body), /Miami/);
  assert.equal(body.days.find((d) => d.date === date).reason, "Kobra is off this day");
  const setup = await call("admin", { token: owner.token, query: { view: "setup" } });
  assert.equal(setup.body.timeOff[0].note, "Out of town, Miami"); // Kobra still sees it
});

describe("4. admin takeover", () => {
  test("a password account on the admin email gets nothing", async () => {
    for (const view of ["overview", "bookings", "clients", "reviews", "setup"]) {
      assert.equal((await call("admin", { token: intruder.token, query: { view } })).status, 403, view);
    }
    assert.equal((await admin(intruder, { action: "save_settings", shop_address: "hacked" })).status, 403);
    assert.equal((await call("me", { token: intruder.token })).body.isAdmin, false);
  });
  test("the owner gets in with an emailed code; clients and visitors don't", async () => {
    const user = await signIn("client@example.com");
    const view = { view: "overview" };
    assert.equal((await call("admin", { token: owner.token, query: view })).status, 200);
    assert.equal((await call("admin", { token: user.token, query: view })).status, 403);
    assert.equal((await call("admin", { query: view })).status, 401);
  });
});

describe("5. clients hear about cancellations", () => {
  const status = (id, to) => admin(owner, { action: "set_status", id, status: to });
  let user, id;
  beforeEach(async () => {
    user = await signIn("cancelled@example.com", "Jordan Smith");
    id = (await book(user, times[0])).body.booking.id;
    await approve(owner, id);
    mail.sent.length = 0;
  });

  test("cancelling emails the client once, even on a double tap", async () => {
    const results = await Promise.all([status(id, "cancelled"), status(id, "cancelled")]);
    assert.ok(results.some((r) => r.body.emailed === true));
    assert.equal(emailsTo(user.email).length, 1);
    assert.match(emailsTo(user.email)[0].subject, /^Cancelled: your Haircut/);
    assert.match(emailsTo(user.email)[0].text, /Hi Jordan,/);
  });
  test("reopening tells them it's back on", async () => {
    await status(id, "cancelled");
    await status(id, "booked");
    assert.match(emailsTo(user.email)[1].subject, /^Back on/);
  });
  test("done, no-show and past cuts don't email", async () => {
    await status(id, "completed");
    await status(id, "no_show");
    await db.from("bookings").update({ status: "booked", booking_date: "2025-01-06" }).eq("id", id);
    await status(id, "cancelled");
    assert.equal(emailsTo(user.email).length, 0);
  });
  test("if Gmail fails, the cut is still cancelled and Kobra is told to text", async () => {
    mail.broken = true;
    const r = await status(id, "cancelled");
    assert.deepEqual([r.status, r.body.emailed], [200, false]);
    assert.equal((await db.from("bookings").select("status").eq("id", id).single()).data.status, "cancelled");
  });
  test("a booking that doesn't exist is an error", async () => {
    assert.equal((await status(999999, "cancelled")).status, 404);
    assert.equal((await status("abc", "cancelled")).status, 400);
  });
  describe("blocking a day that has cuts on it", () => {
    const block = (extra) => admin(owner, { action: "add_time_off", date: times[0].date, note: "", ...extra });
    const saved = async () => (await db.from("bookings").select("status").eq("id", id).single()).data.status;
    const blocked = async () => (await db.from("time_off").select("id")).data.length;

    test("asks first and changes nothing", async () => {
      const { body } = await block();
      assert.deepEqual(body.needsChoice.map((c) => [c.name, c.service]), [["Jordan Smith", "Haircut / Taper"]]);
      assert.deepEqual([await blocked(), await saved()], [0, "booked"]);
    });
    test("keep: blocks the day, the cut stays on", async () => {
      await block({ existing: "keep" });
      assert.deepEqual([await blocked(), await saved(), emailsTo(user.email).length], [1, "booked", 0]);
    });
    test("cancel: blocks the day, cancels and emails", async () => {
      const { body } = await block({ existing: "cancel" });
      assert.deepEqual([body.cancelled, body.notEmailed], [1, []]);
      assert.deepEqual([await blocked(), await saved(), emailsTo(user.email).length], [1, "cancelled", 1]);
    });
    test("cancel with Gmail down says who to text", async () => {
      mail.broken = true;
      assert.deepEqual((await block({ existing: "cancel" })).body.notEmailed, ["Jordan Smith"]);
    });
  });
});

describe("6. booking limit", () => {
  test("many requests at once still only get 2 cuts", async () => {
    const user = await signIn("greedy@example.com");
    // Several rounds, because one lucky round can hide the problem
    for (const count of [20, 4, 4, 4, 4, 4]) {
      await reset();
      const results = await Promise.all(times.slice(0, count).map((t) => book(user, t)));
      assert.equal(results.length, count);
      assert.equal(results.filter((r) => r.status === 200).length, 2, `${count} at once`);
      for (const r of results.filter((x) => x.status !== 200)) assert.match(r.body.error, /already have 2 upcoming cuts/);
    }
  });
  test("cancelling frees a spot, and changing the limit in admin works", async () => {
    const user = await signIn("limit@example.com");
    const first = await book(user, times[0]);
    assert.equal((await book(user, times[1])).status, 200);
    assert.equal((await book(user, times[2])).status, 400);
    await call("bookings", { method: "PATCH", token: user.token, body: { id: first.body.booking.id } });
    assert.equal((await book(user, times[2])).status, 200);
    await admin(owner, { action: "save_settings", max_upcoming_per_client: 3 });
    assert.equal((await book(user, times[3])).status, 200);
    assert.equal((await book(user, times[4])).status, 400);
    await admin(owner, { action: "save_settings", max_upcoming_per_client: 2 });
  });
  test("the database refuses too, even if the app's check is skipped", async () => {
    const user = await signIn("direct@example.com");
    const row = (t) => ({ user_id: user.id, service_id: 1, booking_date: t.date, start_time: t.start_time, end_time: `${t.start_time.slice(0, 4)}9`, price: 1, total_price: 1 });
    for (const t of times.slice(0, 2)) assert.ifError((await db.from("bookings").insert(row(t))).error);
    assert.equal((await db.from("bookings").insert(row(times[2]))).error?.code, "KK001");
  });
});
