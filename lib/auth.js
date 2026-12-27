// Who is calling? Reads the Supabase session token the browser sends.
import { db } from "./supabase.js";
import { HttpError } from "./http.js";

export async function getUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
  // A Supabase outage isn't the same as being signed out
  if (error && ![400, 401, 403, 404].includes(error.status)) {
    console.error("Sign-in check failed", error);
    throw new HttpError(503, "Can't check your sign-in right now. Please try again in a minute.");
  }
  if (error || !data?.user) return null;
  // Track activity for the admin "who's active" view
  await db.from("profiles").update({ last_seen_at: new Date().toISOString() }).eq("id", data.user.id);
  return { ...data.user, provedInbox: signedInWithCode(token) };
}

// True if this session began with an emailed code. Supabase also lets anyone create a
// password account, and with "Confirm email" off that never proves they own the address.
// Only call this on a token Supabase has already accepted: it reads the token, it doesn't verify it.
export function signedInWithCode(token) {
  try {
    const { amr } = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString());
    return Array.isArray(amr) && amr.some((a) => (a?.method ?? a) === "otp");
  } catch {
    return false;
  }
}

export function isAdmin(user) {
  const admin = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const email = user?.email || "";
  // Allow only plain text, so look-alike letters can't match
  if (!admin || !/^[\x21-\x7e]+$/.test(email) || email.toLowerCase() !== admin) return false;
  return Boolean(user.provedInbox);
}

// If "Confirm email" is off in Supabase, an email address proves nothing, so admin stays locked.
let confirmCheckedAt = 0;
export async function requireConfirmEmailOn() {
  if (Date.now() - confirmCheckedAt < 60_000) return;
  let settings;
  try {
    const res = await fetch(`${process.env.SUPABASE_URL}/auth/v1/settings`, {
      headers: { apikey: process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY },
    });
    if (!res.ok) throw new Error(`Supabase settings ${res.status}`);
    settings = await res.json();
  } catch (error) {
    console.error("Couldn't check the Confirm email setting", error);
    throw new HttpError(503, "Can't check your sign-in settings right now. Please try again in a minute.");
  }
  if (settings.mailer_autoconfirm !== false) {
    throw new HttpError(403, "Admin is locked because \"Confirm email\" is off in Supabase. Turn it on under Authentication → Sign In / Providers → Email.");
  }
  confirmCheckedAt = Date.now();
}

export async function requireUser(req) {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, "Please sign in first.");
  return user;
}

export async function requireAdmin(req) {
  const user = await requireUser(req);
  if (!isAdmin(user)) throw new HttpError(403, "Admins only.");
  await requireConfirmEmailOn();
  return user;
}
