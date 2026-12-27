renderChrome("reviews");
(async () => {
  try {
    const { reviews } = await api("/api/reviews");
    if (!reviews.length) {
      document.getElementById("scoreCard").innerHTML = '<p class="muted">No reviews yet. After your cut, you can leave one from <a href="account.html">My cuts</a>.</p>';
      return;
    }
    const avg = reviews.reduce((n, r) => n + r.rating, 0) / reviews.length;
    const counts = [5, 4, 3, 2, 1].map((s) => reviews.filter((r) => r.rating === s).length);
    document.getElementById("scoreCard").innerHTML = `
      <div class="score">
        <div style="text-align:center"><div class="big">${avg.toFixed(1)}</div><div class="stars">${stars(avg)}</div>
          <div class="muted small">${reviews.length} review${reviews.length === 1 ? "" : "s"}</div></div>
        <div class="bars">${counts.map((c, i) => `<div class="bar"><span>${5 - i}</span><div class="track"><div class="fill" style="width:${(c / reviews.length) * 100}%"></div></div><span>${c}</span></div>`).join("")}</div>
      </div>`;
    document.getElementById("reviewList").innerHTML = reviews.map((r) => `
      <article class="item">
        <div class="spread"><strong>${esc(r.name)}</strong><span class="stars" aria-label="${r.rating} out of 5">${stars(r.rating)}</span></div>
        ${r.comment ? `<p style="margin-top:6px">${esc(r.comment)}</p>` : ""}
        <p class="muted small" style="margin-top:6px">${esc(r.service || "")} · ${new Date(r.created_at).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</p>
      </article>`).join("");
  } catch (e) {
    document.getElementById("scoreCard").innerHTML = `<p class="notice error">${esc(e.message)}</p>`;
  }
})();
