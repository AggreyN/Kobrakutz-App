// After booking: "request sent" until Kobra approves, then details, calendar file and payment buttons
const $ = (id) => document.getElementById(id);
const id = Number(new URLSearchParams(location.search).get("id"));
renderChrome("cuts");
load();

async function load() {
  try {
    const me = await api("/api/me");
    const b = me.bookings.find((x) => x.id === id);
    if (!b || b.status !== "booked") { location.replace("account.html"); return; }
    const where = b.location_type === "house" ? `House call at ${esc(b.address)}` : (esc(me.shop_address) || "Kobra will text you the address.");
    if (!b.approved) {
      $("done").innerHTML = `
        <div class="card success stack">
          <h1 class="title">Request sent</h1>
          <p><strong>${esc(b.service)}</strong><br>${fmtDate(b.booking_date, { weekday: "long", month: "long", day: "numeric" })} at ${fmtTime(b.start_time)}</p>
          <p class="notice info">Kobra has to confirm this cut. That time is held for you, and you'll get an email${b.location_type === "house" ? "" : " with the address"} once it's confirmed.</p>
          <a class="btn block" href="account.html">See my cuts</a>
        </div>`;
      return;
    }
    document.title = "You're booked | Kobrakutz";
    $("done").innerHTML = `
      <div class="card success stack">
        <svg class="check" viewBox="0 0 84 84" aria-hidden="true"><circle cx="42" cy="42" r="38"/><path d="M26 43l11 11 21-23"/></svg>
        <h1 class="title">You're booked</h1>
        <p><strong>${esc(b.service)}</strong><br>${fmtDate(b.booking_date, { weekday: "long", month: "long", day: "numeric" })} at ${fmtTime(b.start_time)}</p>
        <p class="notice info">${where}</p>
        <button type="button" class="btn ghost block" id="calBtn">Add to my calendar</button>
        <h2 style="margin-top:8px">Pay after your cut: ${money(b.total_price)}</h2>
        <div class="pay-grid">${payButtons(b.total_price)}</div>
        <a class="btn block" href="account.html">See my cuts</a>
      </div>`;
    $("calBtn").addEventListener("click", () => addToCalendar({ ...b, shop_address: me.shop_address }));
  } catch (e) {
    if (e.status === 401) { location.replace("account.html"); return; }
    $("done").innerHTML = `<p class="notice error">${esc(e.message)}</p><a class="btn block" style="margin-top:12px" href="account.html">See my cuts</a>`;
  }
}
