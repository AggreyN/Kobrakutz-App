// New bookings are requests: the client can't see Kobra's address until Kobra approves
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, admin, approve, book, call, db, emailsTo, mail, openTimes, reset, signIn } from "./helpers.js";

const HOME = "123 Secret Home St";
let owner, user, other, times;
before(async () => {
  owner = await signIn(ADMIN, "Kobra");
  user = await signIn("request@example.com", "Riley Fox");
  other = await signIn("other@example.com", "Omar Gill");
  await admin(owner, { action: "save_settings", shop_address: HOME });
});
beforeEach(async () => { await reset(); times = await openTimes(); });

const me = async (who = user) => (await call("me", { token: who.token })).body;
const request = async (extra) => (await book(user, times[0], extra)).body.booking.id;
const overview = async () => (await call("admin", { token: owner.token, query: { view: "overview" } })).body;

test("a request never carries the address: not in the reply, the emails or My cuts", async () => {
  const { status, body } = await book(user, times[0]);
  assert.deepEqual([status, body.booking.approved], [200, false]);
  assert.doesNotMatch(JSON.stringify([body, await me(), mail.sent]), /Secret Home/);
  assert.match(emailsTo(user.email)[0].subject, /^Request sent/);
  assert.match(emailsTo(ADMIN)[0].subject, /^Approve\? Riley Fox/);
});

test("clients can't approve themselves", async () => {
  const { body } = await book(user, times[0], { approved: true });
  assert.equal(body.booking.approved, false);
  assert.equal((await approve(user, body.booking.id)).status, 403);
  assert.equal((await call("admin", { method: "POST", body: { action: "approve", id: body.booking.id } })).status, 401);
  assert.equal((await me()).shop_address, "");
});

test("approving shows and emails the address once, even on a double tap", async () => {
  const id = await request();
  mail.sent.length = 0;
  const results = await Promise.all([approve(owner, id), approve(owner, id)]);
  assert.deepEqual(results.map((r) => r.status), [200, 200]);
  assert.equal(emailsTo(user.email).length, 1);
  assert.match(emailsTo(user.email)[0].text, /Secret Home/);
  assert.equal((await me()).shop_address, HOME);
  assert.equal((await me(other)).shop_address, "");
});

test("declining frees the time, emails the client, and never shows the address", async () => {
  const id = await request();
  mail.sent.length = 0;
  assert.equal((await admin(owner, { action: "set_status", id, status: "cancelled" })).body.emailed, true);
  assert.match(emailsTo(user.email)[0].subject, /^Not confirmed/);
  assert.doesNotMatch(JSON.stringify([await me(), mail.sent]), /Secret Home/);
  assert.equal((await approve(owner, id)).status, 409);
  assert.equal((await book(other, times[0])).status, 200);
});

test("a waiting request holds its time", async () => {
  await request();
  assert.equal((await book(other, times[0])).status, 409);
});

test("a house call waits too, and its approval email has no home address in it", async () => {
  const id = await request({ location_type: "house", address: "9 Elm Street" });
  await approve(owner, id);
  assert.match(emailsTo(user.email)[1].text, /9 Elm Street/);
  assert.doesNotMatch(JSON.stringify([await me(), mail.sent]), /Secret Home/);
});

test("a client can take back a request inside the cancel window, but not an approved cut", async () => {
  await admin(owner, { action: "save_settings", cancel_hours: 9999 });
  const id = await request();
  const cancel = (n) => call("bookings", { method: "PATCH", token: user.token, body: { id: n } });
  assert.equal((await cancel(id)).status, 200);
  const second = await request();
  await approve(owner, second);
  assert.equal((await cancel(second)).status, 400);
  await admin(owner, { action: "save_settings", cancel_hours: 2 });
});

test("the dashboard lists requests apart from booked cuts, and declining isn't a cancellation", async () => {
  const id = await request();
  let d = await overview();
  assert.deepEqual([d.requests.map((r) => r.id), d.stats.upcoming, d.stats.revenueBooked], [[id], 0, 0]);
  assert.equal((await admin(owner, { action: "set_status", id, status: "booked" })).status, 400);
  await approve(owner, id);
  d = await overview();
  assert.deepEqual([d.requests.length, d.stats.upcoming], [0, 1]);
  await reset();
  await admin(owner, { action: "set_status", id: await request(), status: "cancelled" });
  assert.equal((await overview()).stats.cancelled, 0);
});

test("the database itself starts every booking as a request", async () => {
  const t = times[0];
  const { data, error } = await db.from("bookings").insert({ user_id: user.id, service_id: 1, booking_date: t.date, start_time: t.start_time, end_time: `${t.start_time.slice(0, 4)}9`, price: 1, total_price: 1 }).select().single();
  assert.ifError(error);
  assert.equal(data.approved, false);
});
