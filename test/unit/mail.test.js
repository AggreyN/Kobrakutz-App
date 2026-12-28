import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import nodemailer from "nodemailer";

Object.assign(process.env, { GMAIL_USER: "Shop@example.com", GMAIL_APP_PASSWORD: "test", ADMIN_EMAIL: "owner@example.com" });
const sent = [];
nodemailer.createTransport = () => ({ sendMail: async (m) => { sent.push(m); } });
const { sendMail } = await import("../../lib/mail.js");
const root = new URL("../../", import.meta.url);
beforeEach(() => { sent.length = 0; });

test("clients get the signature, once, with the picture inside the email", async () => {
  assert.equal(await sendMail("client@example.com", "Hi", "Hi Jo,\n\nSee you then.\n\nKobrakutz"), true);
  const [m] = sent;
  assert.match(m.text, /^Hi Jo,\n\nSee you then\.\n\n--\nKobra\n/);
  assert.match(m.html, /src="cid:kobrakutz-signature"/);
  assert.doesNotMatch(m.html, /<br>Kobrakutz/);
  assert.equal(m.attachments[0].cid, "kobrakutz-signature");
  assert.deepEqual(m.attachments[0].content, fs.readFileSync(new URL("lib/signature.png", root)));
  const contact = fs.readFileSync(new URL("js/config.js", root), "utf8").match(/[\w.]+@gmail\.com/)[0];
  assert.ok(m.html.includes(`mailto:${contact}`), "same email as the rest of the site");
  for (const link of ["https://www.instagram.com/kobrakutz/", "https://www.tiktok.com/@kobraaaklips"]) {
    assert.ok(m.html.includes(`href="${link}"`) && m.text.includes(link), link);
  }
});

test("emails to the owner stay plain", async () => {
  for (const to of ["owner@example.com", "OWNER@example.com", "shop@example.com"]) await sendMail(to, "New booking", "Jo booked a cut.");
  for (const m of sent) assert.deepEqual([m.text, m.html, m.attachments], ["Jo booked a cut.", undefined, undefined]);
});

test("a client's name can't add code to the email", async () => {
  await sendMail("client@example.com", "Hi", 'Hi <img src=x onerror="alert(1)">,\n\nBye');
  assert.ok(sent[0].html.includes("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;"));
});

test("Vercel uploads the picture with the server code", () => {
  const { functions } = JSON.parse(fs.readFileSync(new URL("vercel.json", root), "utf8"));
  assert.equal(functions["api/*.js"].includeFiles, "lib/signature.png");
});
