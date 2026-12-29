// Your haircut photos. Put the pictures in images/cuts/, then list them here.
// Best shape: tall (4:5), at least 800px wide. Leave the list empty and the photo row stays hidden.
const CUT_PHOTOS = [
  // { file: "1.jpg", label: "Low taper" },
  // { file: "2.jpg", label: "Mid taper" },
  // { file: "3.jpg", label: "Lineup" },
  // { file: "4.jpg", label: "Shape-up" },
];

document.querySelectorAll("[data-cuts]").forEach((box) => {
  if (!CUT_PHOTOS.length) return box.remove();
  box.innerHTML = `<h2>Recent cuts</h2><div class="cuts-row" tabindex="0" role="region" aria-label="Recent cuts">${CUT_PHOTOS.map((c) =>
    `<figure><img src="/images/cuts/${encodeURIComponent(c.file)}" alt="${esc(c.label)} by Kobra" loading="lazy" width="800" height="1000"><figcaption>${esc(c.label)}</figcaption></figure>`).join("")}</div>`;
  // A photo that's missing hides itself instead of showing a broken picture
  box.querySelectorAll("img").forEach((img) => img.addEventListener("error", () => {
    img.closest("figure").remove();
    if (!box.querySelector("figure")) box.remove();
  }));
});
