// Who counts as admin?
import test from "node:test";
import assert from "node:assert/strict";
import { isAdmin, requireConfirmEmailOn, signedInWithCode } from "../../lib/auth.js";

process.env.ADMIN_EMAIL = "Owner@Example.com";
const token = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.x`;

test("only a session that began with an emailed code counts as proof of the inbox", () => {
  assert.equal(signedInWithCode(token({ amr: [{ method: "otp", timestamp: 1 }] })), true);
  assert.equal(signedInWithCode(token({ amr: ["otp"] })), true);
  assert.equal(signedInWithCode(token({ amr: [{ method: "password", timestamp: 1 }] })), false);
  assert.equal(signedInWithCode(token({})), false);
  assert.equal(signedInWithCode("not-a-token"), false);
});

test("admin needs the right email AND proof of the inbox", () => {
  assert.equal(isAdmin({ email: "owner@example.com", provedInbox: true }), true);
  assert.equal(isAdmin({ email: "owner@example.com", provedInbox: false }), false);
  assert.equal(isAdmin({ email: "owner@example.com" }), false);
  assert.equal(isAdmin({ email: "client@example.com", provedInbox: true }), false);
  assert.equal(isAdmin(null), false);
});

test("nobody is admin if ADMIN_EMAIL isn't set", () => {
  const saved = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = "";
  assert.equal(isAdmin({ email: "", provedInbox: true }), false);
  assert.equal(isAdmin({ email: "owner@example.com", provedInbox: true }), false);
  process.env.ADMIN_EMAIL = saved;
});

test("look-alike letters don't pass as the admin email", () => {
  const saved = process.env.ADMIN_EMAIL;
  process.env.ADMIN_EMAIL = "kobra@example.com";
  const lookalike = "\u212Aobra@example.com"; // the kelvin sign, which lowercases to a plain k
  assert.equal(lookalike.toLowerCase(), "kobra@example.com");
  assert.equal(isAdmin({ email: lookalike, provedInbox: true }), false);
  assert.equal(isAdmin({ email: "Kobra@example.com", provedInbox: true }), true);
  process.env.ADMIN_EMAIL = saved;
});

test("admin locks if Confirm email is off or can't be checked, and rechecks every minute", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  t.mock.method(console, "error", () => {});
  let reply = () => Response.json({ mailer_autoconfirm: true });
  const fetched = t.mock.method(globalThis, "fetch", async () => reply());
  await assert.rejects(requireConfirmEmailOn(), { status: 403, message: /Admin is locked/ });
  reply = () => Response.json({});
  await assert.rejects(requireConfirmEmailOn(), { status: 403 });
  reply = () => new Response("", { status: 500 });
  await assert.rejects(requireConfirmEmailOn(), { status: 503 });
  reply = () => { throw new TypeError("network"); };
  await assert.rejects(requireConfirmEmailOn(), { status: 503 });

  reply = () => Response.json({ mailer_autoconfirm: false });
  await requireConfirmEmailOn();
  const calls = fetched.mock.callCount();
  await requireConfirmEmailOn();
  assert.equal(fetched.mock.callCount(), calls, "a good answer is remembered");
  t.mock.timers.tick(61_000);
  reply = () => Response.json({ mailer_autoconfirm: true });
  await assert.rejects(requireConfirmEmailOn(), { status: 403 });
});
