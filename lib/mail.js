// Optional booking emails through Gmail. Skipped quietly if GMAIL_* isn't set.
import nodemailer from "nodemailer";

const user = process.env.GMAIL_USER;
const pass = process.env.GMAIL_APP_PASSWORD;
const transport = user && pass
  ? nodemailer.createTransport({ service: "gmail", auth: { user, pass: pass.replace(/\s+/g, "") } })
  : null;

export async function sendMail(to, subject, text) {
  if (!transport || !to) return;
  try {
    await transport.sendMail({ from: `Kobrakutz <${user}>`, to, subject, text });
  } catch (error) {
    console.error("Email failed", error.message);
  }
}
