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
      const result = await handler(req, res);
      if (!res.headersSent) res.status(200).json(result ?? { ok: true });
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) console.error(error);
      res.status(status).json({ error: status >= 500 && !error.status ? "Something went wrong. Please try again." : error.message });
    }
  };
}

// Throws on a Supabase error, otherwise returns the data
export function check({ data, error }, message = "Database error") {
  if (error) { console.error(message, error); throw new HttpError(500, message); }
  return data;
}

export function body(req) {
  if (typeof req.body === "string") { try { return JSON.parse(req.body); } catch { return {}; } }
  return req.body || {};
}
