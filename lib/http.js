// Small helpers shared by every endpoint.
import { db } from "./supabase.js";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Wraps a handler: checks the database is configured and turns thrown errors into JSON.
export function route(handlers) {
  return async (req, res) => {
    try {
      if (!db) throw new HttpError(500, "Server isn't configured. Add SUPABASE_URL and SUPABASE_SECRET_KEY in Vercel.");
      const handler = handlers[req.method];
      if (!handler) throw new HttpError(405, `Use ${Object.keys(handlers).join(" or ")}`);
      res.setHeader("Cache-Control", "private, no-store"); // personal data is never kept by caches
      const result = await handler(req, res);
      if (!res.headersSent) res.status(200).json(result ?? { ok: true });
    } catch (error) {
      const status = error.status || (badInput(error) ? 400 : 500);
      if (status === 400 && !error.status) error = new HttpError(400, "Something in that request isn't valid.");
      if (status >= 500) console.error(error);
      res.status(status).json({ error: status >= 500 && !error.status ? "Something went wrong. Please try again." : error.message });
    }
  };
}

// Postgres codes that mean "the value sent was wrong", not "the server broke"
function badInput(error) {
  return /^22/.test(error?.code || "") || ["23502", "23503", "23514"].includes(error?.code);
}

// Throws on a Supabase error, otherwise returns the data
export function check({ data, error }, message = "Database error") {
  if (error) {
    if (badInput(error)) throw new HttpError(400, "Something in that request isn't valid.");
    console.error(message, error);
    throw new HttpError(500, message);
  }
  return data;
}

export function body(req) {
  let data;
  // Vercel parses req.body when it's read, and throws if the JSON is broken
  try { data = typeof req.body === "string" ? JSON.parse(req.body) : req.body; } catch { throw new HttpError(400, "Send valid JSON."); }
  if (data == null || data === "") return {};
  if (typeof data !== "object" || Array.isArray(data)) throw new HttpError(400, "Send a JSON object.");
  return clean(data);
}

// Postgres can't store null characters or broken emoji halves
function clean(v) {
  if (typeof v === "string") return v.replace(/\0/g, "").toWellFormed();
  if (Array.isArray(v)) return v.map(clean);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clean(x)]));
  return v;
}

// Text for a single-line field: no line breaks or hidden characters
export function oneLine(value, max) {
  return String(value || "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, max);
}

// A database id, or a 400 if it isn't one
export function toId(value) {
  const id = typeof value === "string" ? Number(value) : value;
  if (!Number.isSafeInteger(id) || id < 1) throw new HttpError(400, "That id isn't valid.");
  return id;
}
