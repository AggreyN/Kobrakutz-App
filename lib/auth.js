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
  return data.user;
}

export function isAdmin(user) {
  const admin = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  return Boolean(user && admin && user.email && user.email.toLowerCase() === admin);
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
