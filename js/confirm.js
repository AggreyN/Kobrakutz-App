// Confirm page: review the cut, add a note, book it
const $ = (id) => document.getElementById(id);
const pending = Pending.get();

renderChrome("book");
if (pending?.time) init();
else location.replace("index.html");

async function init() {
  $("notes").value = pending.notes || "";
  $("notes").addEventListener("input", () => Pending.set({ ...pending, notes: $("notes").value }));
  $("bookBtn").disabled = true;
  try {
    const { services, settings } = await api("/api/config");
    const s = services.find((x) => x.id === pending.serviceId);
    if (!s) { Pending.clear(); location.replace("index.html"); return; }
    const house = pending.loc === "house";
    const fee = house ? Number(settings.house_call_fee) : 0;
    const end = fromMin(toMin(pending.time) + s.duration_minutes);
    $("when").innerHTML = `<div class="d">${fmtDate(pending.date, { weekday: "long", month: "long", day: "numeric" })}</div><div class="t">${fmtTime(pending.time)} – ${fmtTime(end)}</div>`;
    $("summary").innerHTML = `
      <div class="line"><span class="muted">Where</span><strong style="text-align:right">${house ? `House call<br><span class="small muted">${esc(pending.address)}</span>` : "Kobra's place"}</strong></div>
      <div class="line"><span>${esc(s.name)}</span><span>${money(s.price)}</span></div>
      ${fee ? `<div class="line"><span>House call fee</span><span>${money(fee)}</span></div>` : ""}
      <div class="line total"><span>Total</span><span>${money(Number(s.price) + fee)}</span></div>`;
    $("bookBtn").disabled = false;
    if (!(await session())) $("bookBtn").textContent = "Sign in to request";
  } catch (e) {
    $("bookError").textContent = e.message;
  }
}

$("bookBtn").addEventListener("click", async () => {
  const btn = $("bookBtn");
  $("bookError").textContent = "";
  if (!(await session())) { location.href = "account.html?next=confirm"; return; }
  btn.disabled = true;
  btn.textContent = "Sending...";
  try {
    const { booking } = await api("/api/bookings", {
      method: "POST",
      body: {
        service_id: pending.serviceId, date: pending.date, start_time: pending.time,
        location_type: pending.loc, address: pending.address, notes: $("notes").value,
      },
    });
    Haptics.success();
    Pending.clear();
    setTimeout(() => location.replace(`booked.html?id=${booking.id}`), 250); // let the buzz finish
  } catch (e) {
    if (e.status === 401 || /name and phone/.test(e.message)) { location.href = "account.html?next=confirm"; return; }
    Haptics.error();
    $("bookError").textContent = e.message;
    btn.textContent = "Request this time";
    btn.disabled = false;
    if (e.status === 409) { // taken: the only way forward is a new time
      btn.disabled = true;
      Pending.set({ ...pending, date: null, time: null, notes: $("notes").value });
      $("bookError").insertAdjacentHTML("beforeend", ' <a href="index.html">Pick a new time</a>');
    }
  }
});
