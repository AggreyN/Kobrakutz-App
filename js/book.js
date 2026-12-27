// Book page: choose a cut, choose where, tap a time on the calendar, then continue to confirm.html
const $ = (id) => document.getElementById(id);
const HOUR = 72; // px per hour, matches --hour in style.css
const state = { services: [], settings: {}, serviceId: null, loc: "shop", date: null, time: null, days: [], page: 0 };
const wide = matchMedia("(min-width: 768px)");
const cols = () => (wide.matches ? 7 : 3);

renderChrome("book");
init();

async function init() {
  try {
    const cfg = await api("/api/config");
    state.services = cfg.services;
    state.settings = cfg.settings;
    $("houseBtn").textContent = `House call (+${money(cfg.settings.house_call_fee)})`;
    $("houseHint").textContent = `Kobra comes to you for an extra ${money(cfg.settings.house_call_fee)}.`;
    if (cfg.reviews.count) {
      $("ratingPill").innerHTML = `<span class="stars">${stars(cfg.reviews.average)}</span> ${cfg.reviews.average} from ${cfg.reviews.count} review${cfg.reviews.count === 1 ? "" : "s"}`;
      $("ratingPill").classList.remove("hidden");
    }
    // Coming back from the confirm page keeps what was picked
    const p = Pending.get();
    if (p && state.services.some((s) => s.id === p.serviceId)) {
      Object.assign(state, { serviceId: p.serviceId, date: p.date, time: p.time });
      $("address").value = p.address || "";
      setLoc(p.loc);
    }
    renderServices();
    if (state.serviceId) loadCalendar();
  } catch (e) {
    $("services").innerHTML = `<p class="notice error">Couldn't load services: ${esc(e.message)}</p>`;
  }
}

const service = () => state.services.find((s) => s.id === state.serviceId);
const day = (date) => state.days.find((d) => d.date === date);

function markSteps() {
  $("step1").classList.toggle("done", Boolean(state.serviceId));
  $("step2").classList.toggle("done", Boolean(state.serviceId));
  $("step3").classList.toggle("done", Boolean(state.time));
}

/* ---------- 1. cut ---------- */
function renderServices() {
  $("services").innerHTML = state.services.map((s) => `
    <button type="button" class="choice" data-id="${s.id}" aria-pressed="${s.id === state.serviceId}">
      <span><span class="name">${esc(s.name)}</span><br>
      <span class="meta">${fmtLength(s.duration_minutes)}${s.description ? " · " + esc(s.description) : ""}</span></span>
      <span class="price">${money(s.price)}</span>
    </button>`).join("");
  $("services").querySelectorAll(".choice").forEach((btn) => btn.addEventListener("click", () => {
    Haptics.select();
    state.serviceId = Number(btn.dataset.id);
    $("services").querySelectorAll(".choice").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    loadCalendar();
  }));
  markSteps();
}

/* ---------- 2. where ---------- */
function setLoc(loc) {
  state.loc = loc;
  document.querySelectorAll("[data-loc]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.loc === loc)));
  $("addressBox").classList.toggle("hidden", loc !== "house");
  renderPick();
}
document.querySelectorAll("[data-loc]").forEach((btn) => btn.addEventListener("click", () => {
  Haptics.select();
  setLoc(btn.dataset.loc);
  if (btn.dataset.loc === "house") $("address").focus();
}));

/* ---------- 3. calendar ---------- */
let loadId = 0;
async function loadCalendar() {
  const id = ++loadId; // ignore a slow answer for a cut they've since changed
  if (!state.days.length) $("calendar").innerHTML = '<div class="skeleton" style="height:420px"></div>';
  try {
    const { days } = await api(`/api/calendar?service=${state.serviceId}`);
    if (id !== loadId) return;
    state.days = days;
    // Keep the picked time if this cut still fits there
    if (state.time && !day(state.date)?.open.includes(state.time)) {
      state.date = state.time = null;
      toast("That time doesn't fit anymore. Pick another.");
    }
    const show = state.date || days.find((d) => d.open.length)?.date;
    state.page = show ? Math.floor(days.findIndex((d) => d.date === show) / cols()) : 0;
    renderCalendar();
  } catch (e) {
    if (id !== loadId) return;
    state.days = [];
    state.date = state.time = null;
    $("calendar").innerHTML = `<p class="notice error">${esc(e.message)}</p>`;
    renderPick();
  }
}

function closedLabel(d) {
  if (/day before/.test(d.reason)) return "Holiday eve";
  if (/^Closed for/.test(d.reason)) return "Holiday";
  if (d.reason === "Closed this day") return "Closed";
  return d.reason;
}

function renderCalendar() {
  const n = cols();
  const shown = state.days.slice(state.page * n, state.page * n + n);
  const withHours = state.days.filter((d) => d.hours);
  if (!withHours.length) {
    $("calendar").innerHTML = '<p class="notice">No open days right now. Check back soon.</p>';
    return renderPick();
  }
  // Start and end the grid at the opening hours of the days on screen
  const span = shown.some((d) => d.hours) ? shown.filter((d) => d.hours) : withHours;
  const first = Math.floor(Math.min(...span.map((d) => toMin(d.hours.start))) / 60);
  const last = Math.ceil(Math.max(...span.map((d) => toMin(d.hours.end))) / 60);
  const y = (min) => ((min - first * 60) / 60) * HOUR;
  const today = todayNY();
  const length = service().duration_minutes;

  const heads = shown.map((d) => `
    <div class="cal-day${d.date === today ? " today" : ""}${d.closed ? " closed" : ""}${d.date === state.date ? " picked" : ""}" data-head="${d.date}">
      <span class="dow">${fmtDate(d.date, { weekday: "short" })}</span><span class="num">${Number(d.date.slice(8))}</span></div>`).join("");

  const columns = shown.map((d, i) => {
    const place = `style="grid-column:${i + 2}" data-date="${d.date}"`;
    if (d.closed) {
      const holiday = /^Closed (for|the day before)/.test(d.reason);
      return `<div class="cal-col closed${holiday ? " holiday" : ""}" ${place}><p class="cal-reason">${esc(closedLabel(d))}</p></div>`;
    }
    const start = toMin(d.hours.start), end = toMin(d.hours.end);
    const off = (a, b) => (b > a ? `<div class="cal-off" style="top:${y(a)}px;height:${y(b) - y(a)}px"></div>` : "");
    // Today: shade what's already gone
    const goneUntil = d.date === today ? Math.min(d.open.length ? toMin(d.open[0]) : end, d.busy.length ? Math.min(...d.busy.map((b) => toMin(b.start))) : end) : start;
    return `<div class="cal-col" ${place}>
      ${off(first * 60, Math.max(start, goneUntil))}${off(end, last * 60)}
      ${d.open.map((t) => `<button type="button" class="cal-slot" data-time="${t}" data-no-haptic="1" aria-label="${fmtDate(d.date)}, ${fmtTime(t)}" style="top:${y(toMin(t))}px;height:${HOUR / 4}px"></button>`).join("")}
      ${d.busy.map((b) => { const h = y(toMin(b.end)) - y(toMin(b.start)); return `<div class="cal-event busy${h < 30 ? " short" : ""}" style="top:${y(toMin(b.start)) + 1}px;height:${h - 2}px">Booked</div>`; }).join("")}
    </div>`;
  }).join("");

  const range = `${fmtDate(shown[0].date, { month: "short", day: "numeric" })} – ${fmtDate(shown.at(-1).date, { month: "short", day: "numeric" })}`;
  $("calendar").innerHTML = `
    <div class="cal" style="--cols:${n};--hours:${last - first}">
      <div class="cal-nav">
        <button type="button" id="prev" aria-label="Earlier days" ${state.page ? "" : "disabled"}>&lsaquo;</button>
        <strong aria-live="polite">${range}</strong>
        <button type="button" id="next" aria-label="Later days" ${(state.page + 1) * n < state.days.length ? "" : "disabled"}>&rsaquo;</button>
      </div>
      <div class="cal-head"><span></span>${heads}</div>
      <div class="cal-body">
        ${Array.from({ length: last - first + 1 }, (_, i) => `<span class="cal-hour" style="top:${i * HOUR}px">${fmtTime(`${(first + i) % 24}:00`).replace(":00", "")}</span>`).join("")}
        ${columns}
      </div>
    </div>
    <p class="cal-hint">Tap an open spot. Your ${esc(service().name)} takes ${fmtLength(length)}.</p>`;

  $("prev").addEventListener("click", () => turn(-1));
  $("next").addEventListener("click", () => turn(1));
  $("calendar").querySelectorAll(".cal-col").forEach((col) => col.addEventListener("click", (e) => tapColumn(col, e, first)));
  drawPick(first);
  renderPick();
}

function turn(by) { state.page += by; renderCalendar(); }

function tapColumn(col, e, first) {
  const d = day(col.dataset.date);
  if (d.closed) { Haptics.warn(); return toast(`${fmtDate(d.date)}: ${d.reason}`); }
  if (e.target.closest(".busy")) { Haptics.warn(); return toast("That time is booked. Tap an open spot."); }
  const slot = e.target.closest(".cal-slot");
  if (slot) return pick(d.date, slot.dataset.time, first);
  // Tapped a gap where the cut wouldn't fit: snap to the closest start that does
  const minute = first * 60 + ((e.clientY - col.getBoundingClientRect().top) / HOUR) * 60;
  const near = [...d.open].sort((a, b) => Math.abs(toMin(a) - minute) - Math.abs(toMin(b) - minute))[0];
  if (near && Math.abs(toMin(near) - minute) <= 60) return pick(d.date, near, first);
  Haptics.warn();
  toast("That spot isn't open.");
}

function pick(date, time, first) {
  Haptics.select();
  Object.assign(state, { date, time });
  drawPick(first);
  renderPick();
}

// The gold block showing the client's own cut
function drawPick(first) {
  $("calendar").querySelector(".mine")?.remove();
  $("calendar").querySelectorAll("[data-head]").forEach((h) => h.classList.toggle("picked", h.dataset.head === state.date));
  const col = state.time && $("calendar").querySelector(`.cal-col[data-date="${state.date}"]`);
  if (!col) return;
  const height = (service().duration_minutes / 60) * HOUR;
  const el = document.createElement("div");
  el.className = `cal-event mine${height < 30 ? " short" : ""}`;
  el.style.cssText = `top:${((toMin(state.time) - first * 60) / 60) * HOUR + 1}px;height:${height - 2}px`;
  el.textContent = height < 30 ? fmtTime(state.time) : `${fmtTime(state.time)} ${service().name}`;
  col.append(el);
}

/* ---------- time bar ---------- */
function renderPick() {
  $("pickbar").classList.toggle("hidden", !state.time);
  markSteps();
  if (!state.time) return;
  const open = day(state.date)?.open || [];
  const i = open.indexOf(state.time);
  const s = service();
  const total = Number(s.price) + (state.loc === "house" ? Number(state.settings.house_call_fee) : 0);
  $("pickDay").textContent = fmtDate(state.date, { weekday: "long", month: "short", day: "numeric" });
  $("pickTime").textContent = `${fmtTime(state.time)} – ${fmtTime(fromMin(toMin(state.time) + s.duration_minutes))}`;
  $("earlier").disabled = i <= 0;
  $("later").disabled = i < 0 || i === open.length - 1;
  $("continueBtn").textContent = `Continue · ${money(total)}`;
}
function nudge(by) {
  const open = day(state.date).open;
  state.time = open[open.indexOf(state.time) + by];
  renderCalendar();
}
$("earlier").addEventListener("click", () => nudge(-1));
$("later").addEventListener("click", () => nudge(1));

$("continueBtn").addEventListener("click", () => {
  if (state.loc === "house" && $("address").value.trim().length < 6) {
    Haptics.warn();
    toast("Add the address for your house call.");
    $("address").focus();
    return;
  }
  Pending.set({ ...Pending.get(), serviceId: state.serviceId, loc: state.loc, date: state.date, time: state.time, address: $("address").value.trim() });
  location.href = "confirm.html";
});

// Rotating the phone or resizing switches between 3 and 7 days
wide.addEventListener("change", () => {
  if (!state.days.length) return;
  const show = state.date || state.days.find((d) => d.open.length)?.date;
  state.page = show ? Math.floor(state.days.findIndex((d) => d.date === show) / cols()) : 0;
  renderCalendar();
});
