// Who is calling? Reads the Supabase session token the browser sends.
import { db } from "./supabase.js";
import { HttpError } from "./http.js";

export async function getUser(req) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : null;
  if (!token) return null;
  const { data, error } = await db.auth.getUser(token);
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
  return Boolean(user?.provedInbox && admin && user.email && user.email.toLowerCase() === admin);
}

export async function requireUser(req) {
  const user = await getUser(req);
  if (!user) throw new HttpError(401, "Please sign in first.");
  return user;
}

export async function requireAdmin(req) {
  const user = await requireUser(req);
  if (!isAdmin(user)) throw new HttpError(403, "Admins only.");
  return user;
}
