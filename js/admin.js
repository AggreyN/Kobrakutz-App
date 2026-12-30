// Admin dashboard: only works for ADMIN_EMAIL (the server checks every request)
const $ = (id) => document.getElementById(id);
const panel = $("panel");
let tab = "overview";
let charts = [];

renderChrome("admin");
guard();

async function guard() {
  const s = await session();
  const gate = $("gate");
  if (!s) {
    gate.classList.remove("hidden");
    gate.innerHTML = `<h2>Admin sign-in</h2><p class="muted">Sign in with ${esc(KK.ADMIN_EMAIL)} to open the dashboard.</p><a class="btn gold" href="account.html">Sign in</a>`;
    return;
  }
  try {
    await api("/api/admin?view=overview"); // throws 403 for anyone else
  } catch (e) {
    gate.classList.remove("hidden");
    gate.innerHTML = e.message === "Admins only."
      ? `<h2>Admins only</h2><p class="muted">You're signed in as ${esc(s.user.email)}. Only ${esc(KK.ADMIN_EMAIL)} can open this page.</p><a class="btn ghost" href="index.html">Back to booking</a>`
      : `<h2>Couldn't load the dashboard</h2><p class="notice error">${esc(e.message)}</p>`;
    return;
  }
  $("adminApp").classList.remove("hidden");
  $("adminDate").textContent = fmtDate(todayNY(), { weekday: "long", month: "long", day: "numeric" });
  openTab("overview");
}

document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => openTab(b.dataset.tab)));
$("refresh").addEventListener("click", () => { openTab(tab); toast("Updated"); });

function openTab(name) {
  tab = name;
  document.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === name)));
  charts.forEach((c) => c.destroy());
  charts = [];
  panel.innerHTML = '<div class="skeleton" style="height:240px"></div>';
  ({ overview, bookings, clients, reviews, setup })[name]().catch((e) => {
    panel.innerHTML = `<p class="notice error">${esc(e.message)}</p>`;
  });
}

async function act(body, message) {
  try {
    const result = await api("/api/admin", { method: "POST", body });
    if (result.needsChoice) return result; // nothing changed yet
    Haptics.success();
    if (message) toast(typeof message === "function" ? message(result) : message);
    return result;
  } catch (e) {
    Haptics.error();
    toast(e.message);
    return false;
  }
}

/* ---------- shared bits ---------- */
function ago(iso) {
  const m = (Date.now() - new Date(iso).getTime()) / 60000;
  if (m < 15) return '<span class="dot-live" aria-hidden="true"></span> Active now';
  if (m < 60) return `${Math.round(m)} min ago`;
  if (m < 1440) return `${Math.round(m / 60)} hr ago`;
  const d = Math.round(m / 1440);
  return d < 30 ? `${d} day${d === 1 ? "" : "s"} ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function statusChip({ status, approved }) {
  if (status === "booked" && !approved) return '<span class="chip bad">Needs your OK</span>';
  return { booked: '<span class="chip gold">Booked</span>', completed: '<span class="chip ok">Done</span>', cancelled: '<span class="chip">Cancelled</span>', no_show: '<span class="chip bad">No-show</span>' }[status];
}

function contactButtons(p) {
  if (!p) return "";
  return `${p.phone ? `<a class="btn ghost small" href="tel:${phoneLink(p.phone)}">Call</a><a class="btn ghost small" href="sms:${phoneLink(p.phone)}">Text</a>` : ""}
    ${p.email ? `<a class="btn ghost small" href="mailto:${esc(p.email)}">Email</a>` : ""}`;
}

function bookingCard(b) {
  const p = b.profiles || {};
  const where = b.location_type === "house"
    ? `House call · <a href="https://maps.google.com/?q=${encodeURIComponent(b.address || "")}" target="_blank" rel="noopener">${esc(b.address)}</a>`
    : "At your place";
  const actions = b.status === "booked" && !b.approved
    ? `<button class="btn gold small" data-approve="${b.id}">Approve</button>
       <button class="btn danger small" data-status="cancelled" data-request="1" data-id="${b.id}">Decline</button>`
    : b.status === "booked"
    ? `<button class="btn small" data-status="completed" data-id="${b.id}">Done</button>
       <button class="btn ghost small" data-status="no_show" data-id="${b.id}">No-show</button>
       <button class="btn danger small" data-status="cancelled" data-id="${b.id}">Cancel</button>`
    : `<button class="btn ghost small" data-status="booked" data-id="${b.id}">Reopen</button>`;
  return `<div class="item">
    <div class="spread"><span class="when">${fmtDate(b.booking_date)} · ${fmtTime(b.start_time)}–${fmtTime(b.end_time)}</span>${statusChip(b)}</div>
    <p style="margin-top:4px"><strong>${esc(p.full_name || "Client")}</strong> · ${esc(b.services?.name)} · <strong>${money(b.total_price)}</strong></p>
    <p class="muted small">${where}${p.phone ? ` · ${esc(p.phone)}` : ""}</p>
    ${b.notes ? `<p class="small" style="margin-top:6px">“${esc(b.notes)}”</p>` : ""}
    <div class="actions">${contactButtons(p)}${actions}</div>
  </div>`;
}

// ". Client emailed." or a nudge to text them if the email didn't go out
const emailNote = ({ emailed }) => (emailed === true ? ". Client emailed." : emailed === false ? ". Email didn't send, so text them." : "");

function wireStatusButtons(reload) {
  panel.querySelectorAll("[data-approve]").forEach((btn) => btn.addEventListener("click", async () => {
    btn.disabled = true;
    await act({ action: "approve", id: Number(btn.dataset.approve) }, (r) => `Approved${emailNote(r)}`);
    reload();
  }));
  panel.querySelectorAll("[data-status]").forEach((btn) => btn.addEventListener("click", async () => {
    const labels = { completed: "Marked done", no_show: "Marked no-show", cancelled: "Cancelled", booked: "Reopened" };
    const status = btn.dataset.status;
    if (status === "cancelled" && !confirm(btn.dataset.request ? "Decline this request? The client gets an email." : "Cancel this cut? If it's still coming up, the client gets an email.")) return;
    const message = (r) => (btn.dataset.request ? "Declined" : labels[status]) + emailNote(r);
    if (await act({ action: "set_status", id: Number(btn.dataset.id), status }, message)) reload();
  }));
}

function barChart(canvasId, labels, data, colors) {
  if (!window.Chart) return;
  charts.push(new Chart($(canvasId), {
    type: "bar",
    data: { labels, datasets: [{ data, backgroundColor: colors || "#5f7a59", borderRadius: 6, maxBarThickness: 36 }] },
    options: {
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: "#e4ece0" } }, x: { grid: { display: false } } },
    },
  }));
}

/* ---------- overview ---------- */
async function overview() {
  const d = await api("/api/admin?view=overview");
  const s = d.stats;
  const hourLabel = s.busiestHour == null ? "–" : fmtTime(`${s.busiestHour}:00`).replace(":00", "");
  panel.innerHTML = `
    ${d.requests.length ? `<div class="card" style="margin-bottom:16px"><h2>Waiting for your OK</h2>
      <p class="muted small" style="margin:4px 0 10px">They can't see your address until you approve.</p>
      <div class="list">${d.requests.map(bookingCard).join("")}</div></div>` : ""}
    <div class="tiles">
      <div class="tile feature"><div class="num">${s.upcoming}</div><div class="lbl">Upcoming cuts</div></div>
      <div class="tile"><div class="num">${money(s.revenueThisMonth)}</div><div class="lbl">Earned this month · ${money(s.revenueBooked)} booked ahead</div></div>
      <div class="tile"><div class="num">${s.clients}</div><div class="lbl">Clients signed up · +${s.newThisWeek} this week</div></div>
      <div class="tile"><div class="num">${s.activeNow} <span class="small muted">/ ${s.activeToday}</span></div><div class="lbl">Active now / today</div></div>
      <div class="tile"><div class="num">${s.rating ?? "–"} <span class="stars small">★</span></div><div class="lbl">${s.reviews} review${s.reviews === 1 ? "" : "s"}</div></div>
      <div class="tile"><div class="num">${s.completed}</div><div class="lbl">Cuts done · ${money(s.revenueEarned)} total</div></div>
      <div class="tile"><div class="num">${s.noShows}</div><div class="lbl">No-shows</div></div>
      <div class="tile"><div class="num">${s.cancelRate}%</div><div class="lbl">Cancel rate</div></div>
    </div>

    <div class="grid-2 section">
      <div class="card"><div class="spread" style="margin-bottom:10px"><h2>Today</h2><span class="chip">${d.todayBookings.length} cut${d.todayBookings.length === 1 ? "" : "s"}</span></div>
        <div class="list" id="todayList">${d.todayBookings.length ? d.todayBookings.map(bookingCard).join("") : '<p class="muted">Nothing booked today.</p>'}</div></div>
      <div class="card"><h2 style="margin-bottom:10px">Next up</h2>
        <div class="list">${d.nextBookings.length ? d.nextBookings.map((b) => `
          <div class="spread small" style="padding:8px 0;border-bottom:1px solid var(--line)">
            <span><strong>${fmtDate(b.booking_date)} · ${fmtTime(b.start_time)}</strong><br><span class="muted">${esc(b.profiles?.full_name)} · ${esc(b.services?.name)}${b.location_type === "house" ? " · House call" : ""}</span></span>
            <span>${money(b.total_price)}</span></div>`).join("") : '<p class="muted">No upcoming bookings yet.</p>'}</div></div>
    </div>

    <div class="card section"><h2>Insights</h2>
      <p style="margin-top:8px">Busiest day: <strong>${s.busiestDay || "–"}</strong> · Busiest hour: <strong>${hourLabel}</strong> · Top service: <strong>${esc(s.topService || "–")}</strong> · Repeat clients: <strong>${s.repeatClients}</strong> · House calls: <strong>${s.houseCalls}</strong> · New this month: <strong>${s.newThisMonth}</strong></p></div>

    <div class="grid-2 section">
      <div class="card"><h2>Bookings per week</h2><p class="muted small">Last 8 weeks and the next 2 (lighter)</p><div class="chart-box"><canvas id="cWeeks"></canvas></div></div>
      <div class="card"><h2>New sign-ups per week</h2><p class="muted small">Last 8 weeks</p><div class="chart-box"><canvas id="cSignups"></canvas></div></div>
      <div class="card"><h2>Busiest days</h2><p class="muted small">All bookings, by weekday</p><div class="chart-box"><canvas id="cDays"></canvas></div></div>
      <div class="card"><h2>Bookings by service</h2><p class="muted small">All bookings</p><div class="chart-box"><canvas id="cServices"></canvas></div></div>
    </div>`;

  const weekLabel = (w) => fmtDate(w, { month: "short", day: "numeric" });
  barChart("cWeeks", d.charts.weeks.map(weekLabel), d.charts.perWeek, d.charts.weeks.map((_, i) => (i >= 8 ? "#c9d8c3" : "#5f7a59")));
  barChart("cSignups", d.charts.signupWeeks.map(weekLabel), d.charts.signups, "#c29b3e");
  barChart("cDays", d.charts.weekdays, d.charts.byWeekday);
  barChart("cServices", Object.keys(d.charts.byService), Object.values(d.charts.byService), "#c29b3e");
  wireStatusButtons(overview);
}

/* ---------- bookings ---------- */
let scope = "upcoming";
async function bookings() {
  const { bookings: list } = await api(`/api/admin?view=bookings&scope=${scope}`);
  panel.innerHTML = `
    <div class="segmented" style="max-width:320px" role="group" aria-label="Which bookings">
      <button type="button" data-scope="upcoming" aria-pressed="${scope === "upcoming"}">Upcoming</button>
      <button type="button" data-scope="past" aria-pressed="${scope === "past"}">Past & closed</button>
    </div>
    <div class="list section">${list.length ? list.map(bookingCard).join("") : '<p class="muted">Nothing here yet.</p>'}</div>`;
  panel.querySelectorAll("[data-scope]").forEach((b) => b.addEventListener("click", () => { scope = b.dataset.scope; bookings(); }));
  wireStatusButtons(bookings);
}

/* ---------- clients ---------- */
async function clients() {
  const { clients: list } = await api("/api/admin?view=clients");
  const render = (q) => {
    const rows = list.filter((c) => `${c.full_name} ${c.email} ${c.phone}`.toLowerCase().includes(q.toLowerCase()));
    $("clientList").innerHTML = rows.length ? rows.map((c) => `
      <div class="item">
        <div class="spread"><strong>${esc(c.full_name || "(no name yet)")}</strong><span class="small muted">${ago(c.last_seen_at)}</span></div>
        <p class="muted small">${esc(c.phone || "No phone yet")} · ${esc(c.email || "")}</p>
        <p class="small" style="margin-top:6px">${c.completed} cut${c.completed === 1 ? "" : "s"} done · ${money(c.spent)} spent${c.noShows ? ` · <span class="chip bad">${c.noShows} no-show${c.noShows === 1 ? "" : "s"}</span>` : ""}
          · Joined ${new Date(c.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}${c.lastCut ? ` · Last cut ${fmtDate(c.lastCut, { month: "short", day: "numeric" })}` : ""}</p>
        <div class="actions">${contactButtons(c)}</div>
      </div>`).join("") : '<p class="muted">No clients match.</p>';
  };
  panel.innerHTML = `
    <div class="spread"><h2>${list.length} client${list.length === 1 ? "" : "s"}</h2>
      <input id="clientSearch" type="search" placeholder="Search name, phone, email" style="max-width:320px"></div>
    <div class="list section" id="clientList"></div>`;
  render("");
  $("clientSearch").addEventListener("input", (e) => render(e.target.value));
}

/* ---------- reviews ---------- */
async function reviews() {
  const { reviews: list } = await api("/api/admin?view=reviews");
  const avg = list.length ? (list.reduce((n, r) => n + r.rating, 0) / list.length).toFixed(1) : "–";
  panel.innerHTML = `
    <h2>${list.length} review${list.length === 1 ? "" : "s"} · ${avg} average</h2>
    <p class="muted small">Hidden reviews don't show on the public page or count in the rating.</p>
    <div class="list section">${list.length ? list.map((r) => `
      <div class="item">
        <div class="spread"><strong>${esc(r.profiles?.full_name || "Client")}</strong><span class="stars">${stars(r.rating)}</span></div>
        ${r.comment ? `<p style="margin-top:6px">${esc(r.comment)}</p>` : ""}
        <p class="muted small" style="margin-top:6px">${esc(r.bookings?.services?.name || "")} · ${r.bookings ? fmtDate(r.bookings.booking_date) : ""} ${r.hidden ? '· <span class="chip">Hidden</span>' : ""}</p>
        <div class="actions"><button class="btn ghost small" data-review="${r.id}" data-hidden="${!r.hidden}">${r.hidden ? "Show publicly" : "Hide"}</button></div>
      </div>`).join("") : '<p class="muted">No reviews yet. Mark cuts as Done so clients can review them.</p>'}</div>`;
  panel.querySelectorAll("[data-review]").forEach((b) => b.addEventListener("click", async () => {
    if (await act({ action: "hide_review", id: Number(b.dataset.review), hidden: b.dataset.hidden === "true" }, "Updated")) reviews();
  }));
}

/* ---------- setup ---------- */
// Blocks a day. If people are already booked, shows who and asks what to do with their cuts.
async function blockDay(body) {
  const result = await act(body, ({ cancelled, notEmailed }) => {
    if (!cancelled) return "Day blocked";
    const n = `${cancelled} cut${cancelled === 1 ? "" : "s"} cancelled`;
    return notEmailed.length ? `Day blocked, ${n}` : `Day blocked, ${n}, and we emailed them`;
  });
  if (!result) return;
  if (result.needsChoice) {
    const n = result.needsChoice.length;
    Haptics.warn();
    $("offChoice").innerHTML = `<div class="notice warn stack">
      <p><strong>${n} ${n === 1 ? "client is" : "clients are"} already booked on ${fmtDate(body.date)}:</strong></p>
      <ul style="margin:0;padding-left:18px">${result.needsChoice.map((b) => `<li>${fmtTime(b.start_time)} · ${esc(b.name || "Client")} · ${esc(b.service)}</li>`).join("")}</ul>
      <button class="btn danger small" type="button" data-existing="cancel">Block and cancel ${n === 1 ? "that cut" : "those cuts"}</button>
      <button class="btn ghost small" type="button" data-existing="keep">Block, but keep ${n === 1 ? "that cut" : "those cuts"}</button>
      <p class="small">Cancelling emails ${n === 1 ? "the client" : "each client"}.</p></div>`;
    $("offChoice").querySelectorAll("[data-existing]").forEach((b) => b.addEventListener("click", () => {
      $("offChoice").querySelectorAll("button").forEach((x) => { x.disabled = true; });
      blockDay({ ...body, existing: b.dataset.existing });
    }));
    return;
  }
  await setup();
  if (result.notEmailed?.length) {
    $("offChoice").innerHTML = `<p class="notice error">The email didn't send to: ${result.notEmailed.map(esc).join(", ")}. Text them so they don't show up.</p>`;
  }
}

async function setup() {
  const { hours, timeOff, services, settings } = await api("/api/admin?view=setup");
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const byDay = Object.fromEntries(hours.map((h) => [h.day_of_week, h]));
  const t5 = (t) => (t ? t.slice(0, 5) : "");
  const link = location.origin;

  panel.innerHTML = `
    <div class="grid-2">
      <section class="card stack" aria-labelledby="hoursTitle">
        <h2 id="hoursTitle">Weekly hours</h2>
        <p class="muted small">Clients can only book inside these hours. Holidays and the day before are closed automatically.</p>
        <div>${days.map((name, i) => `
          <div class="hours-row">
            <strong>${name.slice(0, 3)}</strong>
            <input type="checkbox" class="switch" data-open="${i}" ${byDay[i] ? "checked" : ""} aria-label="Open on ${name}">
            <input type="time" data-start="${i}" value="${t5(byDay[i]?.start_time) || "12:00"}" aria-label="${name} opens" step="900">
            <input type="time" data-end="${i}" value="${t5(byDay[i]?.end_time) || "20:00"}" aria-label="${name} closes" step="900">
          </div>`).join("")}</div>
        <button class="btn gold" type="button" id="saveHours">Save hours</button>
      </section>

      <section class="card stack" aria-labelledby="offTitle">
        <h2 id="offTitle">Days off</h2>
        <p class="muted small">Block a whole day, like a trip or an event.</p>
        <div class="row"><input type="date" id="offDate" min="${todayNY()}" style="flex:1;min-width:150px" aria-label="Day off">
          <input id="offNote" placeholder="Reason (only you see this)" style="flex:1;min-width:150px" aria-label="Reason, only you see this"></div>
        <button class="btn ghost" type="button" id="addOff">Block this day</button>
        <div id="offChoice" role="alert"></div>
        <div class="list">${timeOff.length ? timeOff.map((t) => `
          <div class="spread small" style="padding:8px 0;border-bottom:1px solid var(--line)"><span><strong>${fmtDate(t.off_date, { weekday: "short", month: "short", day: "numeric" })}</strong>${t.note ? ` · ${esc(t.note)}` : ""}</span>
            <button class="btn ghost small" data-unblock="${t.id}">Unblock</button></div>`).join("") : '<p class="muted small">No days blocked.</p>'}</div>
      </section>
    </div>

    <section class="card stack section" aria-labelledby="svcTitle">
      <h2 id="svcTitle">Services & prices</h2>
      <div class="list" id="svcList">${[...services, { id: "", name: "", description: "", duration_minutes: 30, price: 0, active: true, sort_order: services.length + 1 }].map((s) => `
        <form class="item stack" data-svc="${s.id}">
          <strong>${s.id ? esc(s.name) : "Add a new service"}</strong>
          <div class="row">
            <div style="flex:2;min-width:160px"><label>Name</label><input name="name" value="${esc(s.name)}"></div>
            <div style="flex:1;min-width:90px"><label>Minutes</label><input name="duration_minutes" type="number" min="5" step="5" value="${s.duration_minutes}"></div>
            <div style="flex:1;min-width:90px"><label>Price ($)</label><input name="price" type="number" min="0" step="1" value="${Number(s.price)}"></div>
          </div>
          <div><label>Description</label><input name="description" value="${esc(s.description || "")}"></div>
          <div class="spread"><label class="row" style="margin:0"><input type="checkbox" class="switch" name="active" ${s.active ? "checked" : ""}> Shown to clients</label>
            <input type="hidden" name="sort_order" value="${s.sort_order}">
            <button class="btn ${s.id ? "ghost" : "gold"} small" type="submit">${s.id ? "Save" : "Add service"}</button></div>
        </form>`).join("")}</div>
    </section>

    <section class="card stack section" aria-labelledby="setTitle">
      <h2 id="setTitle">Booking rules</h2>
      <form id="settingsForm" class="stack">
        <div><label for="sAddr">Your address (only shown to clients after you approve their cut)</label><input id="sAddr" name="shop_address" value="${esc(settings.shop_address || "")}" placeholder="Street, apt, city"></div>
        <div class="row">
          <div style="flex:1;min-width:150px"><label for="sFee">House call fee ($)</label><input id="sFee" name="house_call_fee" type="number" min="0" value="${settings.house_call_fee}"></div>
          <div style="flex:1;min-width:150px"><label for="sCancel">Cancel up to (hours before)</label><input id="sCancel" name="cancel_hours" type="number" min="0" value="${settings.cancel_hours}"></div>
          <div style="flex:1;min-width:150px"><label for="sNotice">Same-day notice (minutes)</label><input id="sNotice" name="min_notice_minutes" type="number" min="0" step="15" value="${settings.min_notice_minutes}"></div>
          <div style="flex:1;min-width:150px"><label for="sAhead">Book up to (days ahead)</label><input id="sAhead" name="max_days_ahead" type="number" min="1" value="${settings.max_days_ahead}"></div>
          <div style="flex:1;min-width:150px"><label for="sMax">Max upcoming cuts per client</label><input id="sMax" name="max_upcoming_per_client" type="number" min="1" value="${settings.max_upcoming_per_client}"></div>
        </div>
        <button class="btn gold" type="submit">Save rules</button>
      </form>
    </section>

    <section class="card stack section">
      <h2>Your booking link</h2>
      <p class="muted small">Put this on your Linktree, Instagram, and TikTok.</p>
      <div class="row"><input readonly value="${link}" aria-label="Booking link" style="flex:1;min-width:200px"><button class="btn ghost" type="button" id="copyLink">Copy</button></div>
    </section>`;

  $("copyLink").addEventListener("click", () => copyText(link, "Link copied"));

  $("saveHours").addEventListener("click", async () => {
    const list = days.map((_, i) => ({
      day_of_week: i, open: panel.querySelector(`[data-open="${i}"]`).checked,
      start_time: panel.querySelector(`[data-start="${i}"]`).value, end_time: panel.querySelector(`[data-end="${i}"]`).value,
    })).filter((h) => h.open);
    if (await act({ action: "save_hours", hours: list }, "Hours saved")) setup();
  });

  $("addOff").addEventListener("click", async () => {
    if (!$("offDate").value) { Haptics.warn(); toast("Pick a date first"); return; }
    blockDay({ action: "add_time_off", date: $("offDate").value, note: $("offNote").value });
  });
  panel.querySelectorAll("[data-unblock]").forEach((b) => b.addEventListener("click", async () => {
    if (await act({ action: "remove_time_off", id: Number(b.dataset.unblock) }, "Day unblocked")) setup();
  }));

  panel.querySelectorAll("[data-svc]").forEach((form) => form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const body = {
      action: "save_service", id: form.dataset.svc ? Number(form.dataset.svc) : null,
      name: f.get("name"), description: f.get("description"), duration_minutes: Number(f.get("duration_minutes")),
      price: Number(f.get("price")), active: form.querySelector('[name="active"]').checked, sort_order: Number(f.get("sort_order")),
    };
    if (await act(body, "Service saved")) setup();
  }));

  $("settingsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    if (await act({ action: "save_settings", ...body }, "Rules saved")) setup();
  });
}
