// The signature at the bottom of every email a client gets. Edit your details here.
import { readFileSync } from "node:fs";

const SIGNATURE = {
  name: "Kobra",
  title: "Barber, owner of Kobrakutz",
  services: "Haircuts, tapers, shape-ups & lineups",
  location: "College Park, MD · House calls available",
  email: "kobrakutzzz@gmail.com",
  socials: [
    ["Instagram", "https://www.instagram.com/kobrakutz/"],
    ["TikTok", "https://www.tiktok.com/@kobraaaklips"],
  ],
};

// Email apps can't load the cursive font, so the name is a small picture sent inside the email.
// If the file is ever missing, the signature shows plain gold text instead of breaking the email.
let picture = null;
try { picture = readFileSync(new URL("./signature.png", import.meta.url)); } catch { console.error("lib/signature.png is missing"); }

export const attachments = picture
  ? [{ filename: "kobrakutz.png", content: picture, cid: "kobrakutz-signature", contentDisposition: "inline" }]
  : [];

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export function withSignatureText(text) {
  const s = SIGNATURE;
  return `${text}\n\n--\n${s.name}\n${s.title}\n${s.services}\n${s.location}\n${s.email}\n${s.socials.map(([n, url]) => `${n}: ${url}`).join("\n")}`;
}

export function withSignatureHtml(text) {
  const s = SIGNATURE;
  const font = "font-family:Helvetica,Arial,sans-serif;";
  const message = escapeHtml(text)
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#85651b">${url}</a>`)
    .replace(/\n/g, "<br>");
  const script = "font-family:'Snell Roundhand','Brush Script MT',cursive;font-size:36px;line-height:46px;color:#e3bf68;";
  const name = picture
    ? `<img src="cid:kobrakutz-signature" alt="Kobrakutz" width="230" height="68" style="display:block;border:0;margin:6px 0 14px;${script}">`
    : `<span style="${script}">Kobrakutz</span>`;
  const gold = "color:#e3bf68;text-decoration:none;font-weight:bold;";
  return `<div style="${font}font-size:16px;line-height:24px;color:#1d261b;">${message}</div>
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:440px;margin-top:28px;border-collapse:separate;">
<tr><td bgcolor="#34472f" style="background-color:#34472f;border-radius:14px;padding:18px 24px 22px;${font}">
${name}
<div style="border-top:1px solid #c29b3e;margin:8px 0 14px;font-size:0;line-height:0;">&nbsp;</div>
<div style="font-size:18px;line-height:24px;font-weight:bold;color:#f1f4ee;">${escapeHtml(s.name)}</div>
<div style="font-size:14px;line-height:21px;color:#e3bf68;">${escapeHtml(s.title)}</div>
<div style="font-size:14px;line-height:21px;color:#dfe7db;padding-top:8px;">${escapeHtml(s.services)}<br>${escapeHtml(s.location)}</div>
<div style="font-size:14px;line-height:26px;padding-top:8px;"><a href="mailto:${s.email}" style="${gold}">${s.email}</a><br>${s.socials.map(([n, url]) => `<a href="${url}" style="${gold}">${n}</a>`).join('<span style="color:#dfe7db;">&nbsp; · &nbsp;</span>')}</div>
</td></tr></table>`;
}
