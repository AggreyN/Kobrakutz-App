// The real request, booked, cancelled and back-on emails carry the signature. The owner's don't.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADMIN, admin, approve, book, mail, openTimes, reset, signIn } from "./helpers.js";

test("client emails are signed, the owner's are plain", async () => {
  await reset();
  const owner = await signIn(ADMIN, "Kobra");
  const user = await signIn("signature@example.com", "Sam Lee");
  mail.sent.length = 0;
  const { body } = await book(user, (await openTimes())[0]);
  await approve(owner, body.booking.id);
  for (const status of ["cancelled", "booked"]) await admin(owner, { action: "set_status", id: body.booking.id, status });
  const client = mail.sent.filter((m) => m.to === user.email);
  assert.deepEqual(client.map((m) => m.subject.split(":")[0]), ["Request sent", "You're booked", "Cancelled", "Back on"]);
  for (const m of client) {
    assert.match(m.html, /cid:kobrakutz-signature/, m.subject);
    assert.equal(m.attachments.length, 1);
    assert.equal(m.text.match(/\n--\nKobra\n/g).length, 1);
    assert.doesNotMatch(m.text, /\nKobrakutz\s*(\n|$)/, "the old sign-off is gone");
  }
  const toOwner = mail.sent.filter((m) => m.to === ADMIN);
  assert.equal(toOwner.length, 1);
  assert.deepEqual([toOwner[0].html, toOwner[0].attachments], [undefined, undefined]);
});
