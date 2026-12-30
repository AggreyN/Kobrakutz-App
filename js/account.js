// My cuts: sign in with an emailed code, finish your profile, manage bookings, leave reviews
const $ = (id) => document.getElementById(id);
const next = new URLSearchParams(location.search).get("next");
let me = null;
let email = "";

renderChrome("cuts");
start();

function show(id) {
  ["signIn", "profileSetup", "dashboard"].forEach((s) => $(s).classList.toggle("hidden", s !== id));
}

async function start() {
  const s = await session();
  if (!s) return show("signIn");
  await loadMe();
}

async function loadMe() {
  try {
    me = await api("/api/me");
  } catch (e) {
    if (e.status === 401) { await sb.auth.signOut(); return show("signIn"); }
    show("dashboard");
    $("upcoming").innerHTML = `<p class="notice error">${esc(e.message)}</p>`;
    return;
  }
  if (!me.complete) {
    $("fullName").value = me.profile.full_name || "";
    $("phone").value = me.profile.phone || "";
    return show("profileSetup");
  }
  if (next === "confirm") { location.replace("confirm.html"); return; }
  renderDashboard();
}

/* ---------- sign in ---------- */
$("emailForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  email = $("email").value.trim().toLowerCase();
  $("emailError").textContent = "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { Haptics.warn(); $("emailError").textContent = "Enter a valid email."; return; }
  $("sendBtn").disabled = true;
  $("sendBtn").textContent = "Sending...";
  const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  $("sendBtn").disabled = false;
  $("sendBtn").textContent = "Email me a code";
  if (error) { Haptics.error(); $("emailError").textContent = error.message; return; }
  Haptics.success();
  $("sentTo").textContent = email;
  $("emailForm").classList.add("hidden");
  $("codeForm").classList.remove("hidden");
  $("code").focus();
});

$("codeForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const token = $("code").value.replace(/\D/g, "");
  $("codeError").textContent = "";
  if (token.length < 6) { Haptics.warn(); $("codeError").textContent = "Enter the code from your email."; return; }
  $("verifyBtn").disabled = true;
  const { error } = await sb.auth.verifyOtp({ email, token, type: "email" });
  $("verifyBtn").disabled = false;
  if (error) { Haptics.error(); $("codeError").textContent = "That code didn't work. Check it, or send a new one."; return; }
  Haptics.success();
  await loadMe();
});

$("backBtn").addEventListener("click", () => {
  $("codeForm").classList.add("hidden");
  $("emailForm").classList.remove("hidden");
  $("code").value = "";
});

/* ---------- profile ---------- */
async function saveProfile(nameEl, phoneEl, errorEl) {
  errorEl.textContent = "";
  try {
    await api("/api/me", { method: "POST", body: { full_name: nameEl.value, phone: phoneEl.value } });
    Haptics.success();
    return true;
  } catch (e) {
    Haptics.error();
    errorEl.textContent = e.message;
    return false;
  }
}

$("profileForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (await saveProfile($("fullName"), $("phone"), $("profileError"))) await loadMe();
});

$("editForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (await saveProfile($("editName"), $("editPhone"), $("editError"))) { toast("Saved"); await loadMe(); }
});

/* ---------- dashboard ---------- */
function statusChip(b) {
  if (b.status === "booked" && !b.approved) return `<span class="chip">${b.upcoming ? "Waiting for Kobra" : "Not confirmed"}</span>`;
  if (b.upcoming) return '<span class="chip gold">Booked</span>';
  return { completed: '<span class="chip ok">Done</span>', cancelled: '<span class="chip">Cancelled</span>', no_show: '<span class="chip bad">Missed</span>', booked: '<span class="chip">Past</span>' }[b.status] || "";
}

function minutesUntil(date, time) {
  const now = new Date();
  const nowNY = new Date(now.toLocaleString("en-US", { timeZone: "America/New_York" }));
  const target = new Date(`${date}T${time.slice(0, 5)}:00`);
  return (target - nowNY) / 60000;
}

function renderDashboard() {
  show("dashboard");
  const p = me.profile;
  $("who").textContent = p.email;
  $("hello").textContent = `Hey ${p.full_name.split(" ")[0]}`;
  $("editName").value = p.full_name;
  $("editPhone").value = p.phone;
  $("adminBtn").classList.toggle("hidden", !me.isAdmin);
  $("hapticsToggle").checked = Haptics.enabled();

  const upcoming = me.bookings.filter((b) => b.upcoming).reverse();
  const past = me.bookings.filter((b) => !b.upcoming);

  $("upcoming").innerHTML = upcoming.length ? upcoming.map((b) => {
    const canCancel = !b.approved || minutesUntil(b.booking_date, b.start_time) >= me.cancel_hours * 60;
    const where = b.location_type === "house" ? `House call · ${esc(b.address)}` : !b.approved ? "Kobra's place. You'll get the address once he confirms." : (me.shop_address ? esc(me.shop_address) : "Kobra's place (he'll text the address)");
    return `<div class="item">
      <div class="spread"><span class="when">${fmtDate(b.booking_date, { weekday: "long", month: "short", day: "numeric" })} · ${fmtTime(b.start_time)}</span>${statusChip(b)}</div>
      <p>${esc(b.service)} · <strong>${money(b.total_price)}</strong></p>
      <p class="muted small">${where}</p>
      <div class="actions">
        ${b.approved ? `<button class="btn ghost small" type="button" data-cal="${b.id}">Add to calendar</button>
        <a class="btn gold small" href="${cashAppUrl(b.total_price)}" target="_blank" rel="noopener">Cash App</a>
        <button class="btn ghost small" type="button" data-zelle>Zelle</button>` : ""}
        ${canCancel
          ? `<button class="btn danger small" type="button" data-cancel="${b.id}">Cancel</button>`
          : `<a class="btn ghost small" href="sms:${phoneLink(KK.PHONE)}">Text Kobra to change</a>`}
      </div>
    </div>`;
  }).join("") : '<p class="notice info">No cuts booked. <a href="index.html">Book one</a>.</p>';

  $("past").innerHTML = past.length ? past.map((b) => `
    <div class="item">
      <div class="spread"><span class="when">${fmtDate(b.booking_date, { month: "short", day: "numeric", year: "numeric" })}</span>${statusChip(b)}</div>
      <p>${esc(b.service)} · ${money(b.total_price)}</p>
      ${b.status === "completed"
        ? (b.review ? `<p class="small" style="margin-top:6px"><span class="stars">${stars(b.review)}</span> You reviewed this cut</p>`
          : `<div class="actions"><button class="btn gold small" type="button" data-review="${b.id}">Leave a review</button></div>`)
        : ""}
    </div>`).join("") : '<p class="muted small">Your finished cuts show up here.</p>';

  document.querySelectorAll("[data-cal]").forEach((btn) => btn.addEventListener("click", () => {
    const b = me.bookings.find((x) => x.id === Number(btn.dataset.cal));
    addToCalendar({ ...b, shop_address: me.shop_address });
  }));
  document.querySelectorAll("[data-cancel]").forEach((btn) => btn.addEventListener("click", () => openCancel(Number(btn.dataset.cancel))));
  document.querySelectorAll("[data-review]").forEach((btn) => btn.addEventListener("click", () => openReview(Number(btn.dataset.review))));
}

$("hapticsToggle").addEventListener("change", (e) => {
  Haptics.set(e.target.checked);
  if (e.target.checked) Haptics.success();
});

$("signOut").addEventListener("click", async () => {
  await sb.auth.signOut();
  location.href = "index.html";
});

/* ---------- cancel ---------- */
let cancelId = null;
function openCancel(id) {
  cancelId = id;
  const b = me.bookings.find((x) => x.id === id);
  $("cancelWhat").textContent = `${b.service} on ${fmtDate(b.booking_date, { weekday: "long", month: "long", day: "numeric" })} at ${fmtTime(b.start_time)}.`;
  $("cancelError").textContent = "";
  Haptics.warn();
  $("cancelDialog").showModal();
}
$("keepIt").addEventListener("click", () => $("cancelDialog").close());
$("confirmCancel").addEventListener("click", async () => {
  try {
    await api("/api/bookings", { method: "PATCH", body: { id: cancelId } });
    Haptics.success();
    $("cancelDialog").close();
    toast("Cancelled. That time is open again.");
    await loadMe();
  } catch (e) {
    Haptics.error();
    $("cancelError").textContent = e.message;
  }
});

/* ---------- reviews ---------- */
let reviewId = null;
let rating = 0;
function drawStars() {
  $("starInput").innerHTML = [1, 2, 3, 4, 5].map((n) =>
    `<button type="button" role="radio" aria-checked="${n === rating}" aria-label="${n} star${n > 1 ? "s" : ""}" class="${n <= rating ? "on" : ""}" data-n="${n}">★</button>`).join("");
  $("starInput").querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
    rating = Number(b.dataset.n);
    Haptics.select();
    drawStars();
  }));
}
function openReview(id) {
  reviewId = id;
  rating = 0;
  const b = me.bookings.find((x) => x.id === id);
  $("reviewFor").textContent = `${b.service} on ${fmtDate(b.booking_date, { month: "long", day: "numeric" })}`;
  $("reviewText").value = "";
  $("reviewError").textContent = "";
  drawStars();
  $("reviewDialog").showModal();
}
$("submitReview").addEventListener("click", async () => {
  if (!rating) { Haptics.warn(); $("reviewError").textContent = "Tap the stars to rate."; return; }
  try {
    await api("/api/reviews", { method: "POST", body: { booking_id: reviewId, rating, comment: $("reviewText").value } });
    Haptics.success();
    $("reviewDialog").close();
    toast("Thanks for the review!");
    await loadMe();
  } catch (e) {
    Haptics.error();
    $("reviewError").textContent = e.message;
  }
});
