// Who counts as admin?
import test from "node:test";
import assert from "node:assert/strict";
import { isAdmin, signedInWithCode } from "../../lib/auth.js";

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
