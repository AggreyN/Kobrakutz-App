// Optional booking emails through Gmail. Skipped quietly if GMAIL_* isn't set.
// Returns true if the email was sent, so the admin page can say when it wasn't.
import nodemailer from "nodemailer";
import { attachments, withSignatureHtml, withSignatureText } from "./signature.js";

const user = process.env.GMAIL_USER;
const pass = process.env.GMAIL_APP_PASSWORD;
const transport = user && pass
  ? nodemailer.createTransport({ service: "gmail", auth: { user, pass: pass.replace(/\s+/g, "") } })
  : null;

export async function sendMail(to, subject, text) {
  if (!transport || !to) return false;
  try {
    const mail = { from: `Kobrakutz <${user}>`, to, subject, text };
    // Clients get the signature. Emails to you stay plain.
    const toOwner = [user, process.env.ADMIN_EMAIL].some((e) => e && e.toLowerCase() === to.toLowerCase());
    if (!toOwner) {
      const message = text.replace(/\s*\n\s*Kobrakutz\s*$/, ""); // the signature replaces the old sign-off
      Object.assign(mail, { text: withSignatureText(message), html: withSignatureHtml(message), attachments });
    }
    await transport.sendMail(mail);
    return true;
  } catch (error) {
    console.error("Email failed", error.message);
    return false;
  }
}
