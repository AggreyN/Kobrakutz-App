// Shared by every page: sign-in session, API calls, haptics, navigation, helpers.
const KK = window.KK;
const sb = window.supabase.createClient(KK.SUPABASE_URL, KK.SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});

/* ---------------- haptics ----------------
   Android: Vibration API. iPhone (iOS 18+): Safari plays the system haptic when a
   switch-style checkbox is toggled, so we toggle a hidden one during the tap. */
const Haptics = (() => {
  const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const canVibrate = "vibrate" in navigator;
  let label = null;

  function iosTick() {
    if (!label) {
      const wrap = document.createElement("div");
      wrap.setAttribute("aria-hidden", "true");
      wrap.style.cssText = "position:fixed;left:-200px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.id = "kk-haptic";
      input.tabIndex = -1;
      label = document.createElement("label");
      label.htmlFor = "kk-haptic";
      wrap.append(input, label);
      document.body.appendChild(wrap);
    }
    label.click();
  }

  function enabled() {
    try { return localStorage.getItem("kk-haptics") !== "off"; } catch { return true; }
  }

  function play(pattern, iosTaps) {
    if (!enabled()) return;
    if (isIOS) {
      iosTick();
      for (let i = 1; i < iosTaps; i++) setTimeout(iosTick, i * 110);
    } else if (canVibrate) {
      navigator.vibrate(pattern);
    }
  }

  return {
    tap: () => play(8, 1),           // any button
    select: () => play(14, 1),       // picking a service, day or time
    success: () => play([18, 70, 28], 2), // booking confirmed
    warn: () => play([30, 60, 30], 2),
    error: () => play([50, 40, 50, 40, 50], 3),
    enabled,
    set(on) { try { localStorage.setItem("kk-haptics", on ? "on" : "off"); } catch {} },
  };
})();

// A light tap on every button and link press
document.addEventListener("click", (e) => {
  const el = e.target.closest("button, a, [role='button']");
  if (el && !el.disabled && !el.dataset.noHaptic) Haptics.tap();
}, { capture: true });

/* ---------------- API ---------------- */
async function session() {
  const { data } = await sb.auth.getSession();
  return data.session;
}

async function api(path, { method = "GET", body } = {}) {
  const s = await session();
  const headers = { "Content-Type": "application/json" };
  if (s) headers.Authorization = `Bearer ${s.access_token}`;
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function isAdminEmail(email) {
  return Boolean(email && email.toLowerCase() === KK.ADMIN_EMAIL.toLowerCase());
}

/* ---------------- formatting ---------------- */
function todayNY() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
}
function addDays(date, n) {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function fmtDate(date, opts = { weekday: "short", month: "short", day: "numeric" }) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { ...opts, timeZone: "UTC" });
}
function fmtTime(time) {
  const [h, m] = time.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h >= 12 ? "PM" : "AM"}`;
}
function fmtLength(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? (m ? `${h} hr ${m} min` : `${h} hr`) : `${m} min`;
}
function money(n) {
  const v = Number(n);
  return `$${Number.isInteger(v) ? v : v.toFixed(2)}`;
}
function stars(n) {
  const r = Math.round(n);
  return "★".repeat(r) + "☆".repeat(5 - r);
}
function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function phoneLink(digits) { return `+1${String(digits).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "")}`; }
function prettyPhone(digits) {
  const d = String(digits).replace(/\D/g, "").slice(-10);
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

/* ---------------- payments + calendar ---------------- */
function cashAppUrl(amount) {
  return `https://cash.app/$${KK.CASHAPP}${amount ? `/${Number(amount)}` : ""}`;
}

async function copyText(text, message = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(message); }
  catch { toast(text); }
}

function payButtons(amount) {
  return `
    <a class="btn gold block" href="${cashAppUrl(amount)}" target="_blank" rel="noopener">Pay ${amount ? money(amount) + " " : ""}with Cash App</a>
    <button type="button" class="btn ghost block" data-zelle>Zelle: ${prettyPhone(KK.PHONE)} <span class="small muted">(tap to copy)</span></button>
    <p class="hint" style="text-align:center">Cash is good too. For Zelle, send to this number from your bank's app.</p>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-zelle]")) copyText(prettyPhone(KK.PHONE), "Zelle number copied. Open your bank app to send.");
});

// Downloads an .ics file so the cut lands in the client's calendar
function addToCalendar(b) {
  const stamp = (d, t) => d.replaceAll("-", "") + "T" + t.slice(0, 5).replace(":", "") + "00";
  const where = b.location_type === "house" ? b.address : (b.shop_address || `${KK.OWNER}'s place`);
  const ics = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Kobrakutz//Booking//EN", "BEGIN:VEVENT",
    `UID:kobrakutz-${b.id}@kobrakutz`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;TZID=America/New_York:${stamp(b.booking_date, b.start_time)}`,
    `DTEND;TZID=America/New_York:${stamp(b.booking_date, b.end_time)}`,
    `SUMMARY:${b.service} with ${KK.OWNER} (${KK.BUSINESS})`,
    `LOCATION:${String(where).replace(/[,;]/g, "\\$&")}`,
    `DESCRIPTION:Total ${money(b.total_price)}. Pay with cash\\, Cash App ($${KK.CASHAPP}) or Zelle.`,
    "BEGIN:VALARM", "TRIGGER:-PT2H", "ACTION:DISPLAY", "DESCRIPTION:Haircut in 2 hours", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: "kobrakutz-appointment.ics" });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/* ---------------- UI helpers ---------------- */
let toastTimer;
function toast(text) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
}

const ICONS = {
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M8 2v4M16 2v4M3 10h18M9 15l2 2 4-4"/></svg>',
  cuts: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.1 15.9M14.5 14.5 20 20M8.1 8.1 12 12"/></svg>',
  reviews: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
};

// Header, desktop nav, phone tab bar and "More" sheet
async function renderChrome(active) {
  const links = [
    ["book", "index.html", "Book"],
    ["cuts", "account.html", "My cuts"],
    ["reviews", "reviews.html", "Reviews"],
  ];
  const more = [["about.html", "About Kobra"], ["faq.html", "FAQ & contact"], ["privacy.html", "Privacy policy"]];
  const cur = (k) => (k === active ? ' aria-current="page"' : "");

  const header = document.createElement("header");
  header.className = "topbar";
  header.innerHTML = `
    <a class="brand" href="index.html" aria-label="${KK.BUSINESS} home"><span class="script">${KK.BUSINESS}</span><span class="dot"></span></a>
    <nav class="topnav" aria-label="Main">
      ${links.map(([k, href, t]) => `<a href="${href}"${cur(k)}>${t}</a>`).join("")}
      <a href="about.html"${cur("about")}>About</a>
      <a href="faq.html"${cur("faq")}>FAQ</a>
      <a href="admin.html" class="admin-link hidden"${cur("admin")}>Admin</a>
    </nav>`;
  document.body.prepend(header);

  const tabbar = document.createElement("nav");
  tabbar.className = "tabbar";
  tabbar.setAttribute("aria-label", "Main");
  tabbar.innerHTML = links.map(([k, href, t]) => `<a href="${href}"${cur(k)}>${ICONS[k]}<span>${t}</span></a>`).join("") +
    `<button type="button" data-more${["about", "faq", "privacy", "admin"].includes(active) ? ' aria-current="page"' : ""}>${ICONS.more}<span>More</span></button>`;
  document.body.appendChild(tabbar);

  const backdrop = document.createElement("div");
  backdrop.className = "sheet-backdrop";
  const sheet = document.createElement("div");
  sheet.className = "sheet";
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-label", "More");
  sheet.innerHTML = `<div class="grabber"></div>` +
    more.map(([href, t]) => `<a href="${href}">${t}<span class="gold">›</span></a>`).join("") +
    `<a href="admin.html" class="admin-link hidden">Admin dashboard<span class="gold">›</span></a>`;
  document.body.append(backdrop, sheet);
  const toggle = (open) => { sheet.classList.toggle("open", open); backdrop.classList.toggle("open", open); };
  tabbar.querySelector("[data-more]").addEventListener("click", () => toggle(true));
  backdrop.addEventListener("click", () => toggle(false));

  const footer = document.createElement("footer");
  footer.className = "site";
  footer.innerHTML = `${KK.BUSINESS} · <a href="privacy.html">Privacy</a> · <a href="faq.html">Contact</a>`;
  document.querySelector("main")?.after(footer);

  const s = await session();
  if (s && isAdminEmail(s.user.email)) document.querySelectorAll(".admin-link").forEach((a) => a.classList.remove("hidden"));
}

// Installable app: cache the shell so it opens fast
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

/* ---------------- the cut being booked (carried from calendar -> confirm) ---------------- */
const Pending = {
  get() { try { return JSON.parse(sessionStorage.getItem("kk-pending") || "null"); } catch { return null; } },
  set(p) { try { sessionStorage.setItem("kk-pending", JSON.stringify(p)); } catch {} },
  clear() { try { sessionStorage.removeItem("kk-pending"); } catch {} },
};
function toMin(time) { const [h, m] = time.split(":").map(Number); return h * 60 + m; }
function fromMin(n) { return `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`; }
