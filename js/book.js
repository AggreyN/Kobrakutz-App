// Book page: choose a cut, choose where, pick a day and a time, then continue to confirm.html
const $ = (id) => document.getElementById(id);
const state = { services: [], settings: {}, serviceId: null, loc: "shop", date: null, time: null, days: [], page: 0, view: null }; // view = the day whose times are showing
const wide = matchMedia("(min-width: 768px)");
const cols = () => (wide.matches ? 7 : 5);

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
  $("shopHint").classList.toggle("hidden", loc === "house");
  renderPick();
}
document.querySelectorAll("[data-loc]").forEach((btn) => btn.addEventListener("click", () => {
  Haptics.select();
  setLoc(btn.dataset.loc);
  if (btn.dataset.loc === "house") $("address").focus();
}));

/* ---------- 3. day and time ---------- */
let loadId = 0;
async function loadCalendar() {
  const id = ++loadId; // ignore a slow answer for a cut they've since changed
  if (!state.days.length) $("calendar").innerHTML = '<div class="skeleton" style="height:260px"></div>';
  try {
    const { days } = await api(`/api/calendar?service=${state.serviceId}`);
    if (id !== loadId) return;
    state.days = days;
    // Keep the picked time if this cut still fits there
    if (state.time && !day(state.date)?.open.includes(state.time)) {
      state.date = state.time = null;
      toast("That time doesn't fit anymore. Pick another.");
    }
    // Stay on the day they were looking at if it still has times, otherwise jump to the first open one
    if (state.date) state.view = state.date;
    else if (!day(state.view)?.open.length) state.view = days.find((d) => d.open.length)?.date || null;
    showPageOf(state.view);
    renderCalendar();
  } catch (e) {
    if (id !== loadId) return;
    state.days = [];
    state.date = state.time = null;
    $("calendar").innerHTML = `<p class="notice error">${esc(e.message)}</p>`;
    renderPick();
  }
}

function dayLabel(d) {
  if (/day before/.test(d.reason)) return "Holiday eve";
  if (/^Closed for/.test(d.reason)) return "Holiday";
  if (d.closed) return "Closed";
  if (d.open.length) return "Open";
  return /No times left/.test(d.reason) ? "Done" : "Full";
}

function showPageOf(date) {
  state.page = Math.max(0, Math.floor(state.days.findIndex((d) => d.date === date) / cols()));
}

function renderCalendar() {
  if (!state.days.some((d) => d.open.length)) {
    $("calendar").innerHTML = '<p class="notice">No open times right now. Check back soon.</p>';
    return renderPick();
  }
  const n = cols();
  const shown = state.days.slice(state.page * n, state.page * n + n);
  const months = [...new Set([shown[0], shown.at(-1)].map((d) => fmtDate(d.date, { month: "long" })))];
  const today = todayNY();

  $("calendar").innerHTML = `
    <div class="day-nav">
      <strong aria-live="polite">${months.length > 1 ? months.join(" / ") : `${months[0]} ${shown[0].date.slice(0, 4)}`}</strong>
      <span>
        <button type="button" id="prev" aria-label="Earlier days" ${state.page ? "" : "disabled"}>&lsaquo;</button>
        <button type="button" id="next" aria-label="Later days" ${(state.page + 1) * n < state.days.length ? "" : "disabled"}>&rsaquo;</button>
      </span>
    </div>
    <div class="days" role="group" aria-label="Day" style="--n:${n}">
      ${shown.map((d) => `
        <button type="button" class="day" data-date="${d.date}" data-no-haptic="1" aria-pressed="${d.date === state.view}" ${d.open.length ? "" : 'aria-disabled="true"'}
          aria-label="${fmtDate(d.date, { weekday: "long", month: "long", day: "numeric" })}, ${dayLabel(d)}">
          <span>${d.date === today ? "Today" : fmtDate(d.date, { weekday: "short" })}</span><b>${Number(d.date.slice(8))}</b><span>${dayLabel(d)}</span>
        </button>`).join("")}
    </div>
    <div id="times"></div>`;

  $("prev").addEventListener("click", () => turn(-1));
  $("next").addEventListener("click", () => turn(1));
  $("calendar").querySelectorAll(".day").forEach((btn) => btn.addEventListener("click", () => pickDay(btn.dataset.date)));
  renderTimes();
  renderPick();
}

function turn(by) {
  state.page += by;
  renderCalendar();
  const btn = $(by < 0 ? "prev" : "next"); // keep keyboard focus after the redraw
  (btn.disabled ? $(by < 0 ? "next" : "prev") : btn).focus({ preventScroll: true });
}

function pickDay(date) {
  const d = day(date);
  if (!d.open.length) {
    Haptics.warn();
    return toast(`${fmtDate(date)}: ${d.reason || "Fully booked"}`);
  }
  Haptics.select();
  state.view = date;
  $("calendar").querySelectorAll(".day").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.date === date)));
  renderTimes();
}

// Open start times for the chosen day, split into morning, afternoon and evening
function renderTimes() {
  const d = day(state.view);
  if (!d) return;
  const parts = [["Morning", 0, 720], ["Afternoon", 720, 1020], ["Evening", 1020, 1440]]
    .map(([name, from, to]) => [name, d.open.filter((t) => toMin(t) >= from && toMin(t) < to)])
    .filter(([, times]) => times.length);
  $("times").innerHTML = `
    <h3 class="times-title">${fmtDate(d.date, { weekday: "long", month: "long", day: "numeric" })}</h3>
    ${parts.map(([name, times]) => `
      <p class="times-part">${name}</p>
      <div class="times" role="group" aria-label="${name}">
        ${times.map((t) => `<button type="button" class="time" data-time="${t}" data-no-haptic="1" aria-pressed="${d.date === state.date && t === state.time}">${fmtTime(t)}</button>`).join("")}
      </div>`).join("")}`;
  $("times").querySelectorAll(".time").forEach((btn) => btn.addEventListener("click", () => {
    Haptics.select();
    Object.assign(state, { date: d.date, time: btn.dataset.time });
    $("times").querySelectorAll(".time").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
    renderPick();
  }));
}

/* ---------- summary bar ---------- */
function renderPick() {
  $("pickbar").classList.toggle("hidden", !state.time);
  markSteps();
  if (!state.time) return;
  const s = service();
  const total = Number(s.price) + (state.loc === "house" ? Number(state.settings.house_call_fee) : 0);
  $("pickCut").textContent = `${s.name}${state.loc === "house" ? ", house call" : ""}`;
  $("pickWhen").textContent = `${fmtDate(state.date)}, ${fmtTime(state.time)}`;
  $("continueBtn").textContent = `Continue · ${money(total)}`;
}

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

// Rotating the phone or resizing switches between 5 and 7 days
wide.addEventListener("change", () => {
  if (!state.days.length) return;
  showPageOf(state.view);
  renderCalendar();
});
