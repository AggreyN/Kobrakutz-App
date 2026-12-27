renderChrome("faq");
document.getElementById("payBox").innerHTML = payButtons();
document.getElementById("textLink").href = `sms:${phoneLink(KK.PHONE)}`;
document.getElementById("mailLink").href = `mailto:${KK.CONTACT_EMAIL}`;
document.getElementById("contactForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const name = document.getElementById("cName").value.trim();
  const msg = document.getElementById("cMsg").value.trim();
  if (!msg) { Haptics.warn(); document.getElementById("cError").textContent = "Write a message first."; return; }
  const subject = `Kobrakutz: ${document.getElementById("cTopic").value}${name ? " from " + name : ""}`;
  location.href = `mailto:${KK.CONTACT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(msg + (name ? "\n\n- " + name : ""))}`;
});
api("/api/config").then(({ services, settings }) => {
  document.getElementById("priceList").innerHTML = services.map((s) => `<li><strong>${esc(s.name)}</strong>: ${money(s.price)} (about ${fmtLength(s.duration_minutes)})</li>`).join("")
    + `<li><strong>House call</strong>: +${money(settings.house_call_fee)}</li>`;
  document.getElementById("houseAnswer").textContent = `Yes, +${money(settings.house_call_fee)}. Pick "House call" when you book and add your address.`;
  document.getElementById("cancelAnswer").innerHTML = `Go to <a href="account.html">My cuts</a> and tap Cancel, up to ${settings.cancel_hours} hours before your cut. To reschedule, cancel and book a new time. Closer than that? Text Kobra.`;
}).catch(() => {});
