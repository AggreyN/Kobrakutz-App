// Optional booking emails through Gmail. Skipped quietly if GMAIL_* isn't set.
// Returns true if the email was sent, so the admin page can say when it wasn't.
import nodemailer from "nodemailer";

const user = process.env.GMAIL_USER;
const pass = process.env.GMAIL_APP_PASSWORD;
const transport = user && pass
  ? nodemailer.createTransport({ service: "gmail", auth: { user, pass: pass.replace(/\s+/g, "") } })
  : null;

export async function sendMail(to, subject, text) {
  if (!transport || !to) return false;
  try {
    await transport.sendMail({ from: `Kobrakutz <${user}>`, to, subject, text });
    return true;
  } catch (error) {
    console.error("Email failed", error.message);
    return false;
  }
}
