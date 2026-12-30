// Runs the real /api code against a local Supabase. Emails are captured, never sent.
import nodemailer from "nodemailer";
import { createClient } from "@supabase/supabase-js";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, SUPABASE_PUBLISHABLE_KEY } = process.env;
// These tests create and delete data, so never let them touch the live database
if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(SUPABASE_URL || "")) throw new Error("Use `npm run test:api`. These tests only run on a local Supabase.");

export const ADMIN = "owner@example.com";
Object.assign(process.env, { ADMIN_EMAIL: ADMIN, GMAIL_USER: "test@example.com", GMAIL_APP_PASSWORD: "test" });
export const mail = { sent: [], broken: false };
nodemailer.createTransport = () => ({
  sendMail: async (m) => { if (mail.broken) throw new Error("Gmail is down (test)"); mail.sent.push(m); },
});

const load = async (name) => (await import(`../../api/${name}.js`)).default;
const handlers = Object.fromEntries(await Promise.all(
  ["admin", "bookings", "calendar", "config", "me", "reviews"].map(async (n) => [n, await load(n)])));

const client = (key) => createClient(SUPABASE_URL, key, { auth: { persistSession: false, autoRefreshToken: false } });
export const db = client(SUPABASE_SECRET_KEY);
export const browser = () => client(SUPABASE_PUBLISHABLE_KEY); // what anyone on the internet has

export async function call(name, { method = "GET", token, query = {}, body } = {}) {
  const out = { status: 0, body: null, headers: {} };
  const res = { headersSent: false, setHeader(k, v) { out.headers[k.toLowerCase()] = v; }, status(s) { out.status = s; return this; }, json(b) { out.body = b; this.headersSent = true; return this; } };
  await handlers[name]({ method, query, body, headers: token ? { authorization: `Bearer ${token}` } : {} }, res);
  return out;
}

// Sign in with an emailed code, like the app does
export async function signIn(email, name = "Test Client") {
  const link = await db.auth.admin.generateLink({ type: "magiclink", email });
  if (link.error) throw link.error;
  const supabase = browser();
  const { data, error } = await supabase.auth.verifyOtp({ email, token: link.data.properties.email_otp, type: "email" });
  if (error) throw error;
  const token = data.session.access_token;
  await call("me", { token });
  if (name) await call("me", { method: "POST", token, body: { full_name: name, phone: "3015550123" } });
  return { email, token, supabase, id: data.user.id };
}

// Every open start time, spaced so 45-minute cuts don't overlap
export async function openTimes() {
  const { body } = await call("calendar", { query: { service: "1" } });
  return body.days.slice(2).flatMap((d) => d.open.filter((_, i) => i % 3 === 0).map((start_time) => ({ date: d.date, start_time })));
}
export const book = (user, time, extra = {}) =>
  call("bookings", { method: "POST", token: user.token, body: { service_id: 1, location_type: "shop", ...time, ...extra } });
export const admin = (user, body) => call("admin", { method: "POST", token: user.token, body });
export const approve = (owner, id) => admin(owner, { action: "approve", id });
export const emailsTo = (address) => mail.sent.filter((m) => m.to === address);
export async function reset() {
  mail.sent.length = 0;
  mail.broken = false;
  await db.from("bookings").delete().gte("id", 0);
  await db.from("time_off").delete().gte("id", 0);
}
