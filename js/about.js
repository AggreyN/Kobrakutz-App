renderChrome("about");

// Drops the photo if images/kobra.jpg isn't there
const photo = document.getElementById("photo");
if (photo) {
  photo.addEventListener("error", () => photo.remove());
  if (photo.complete && !photo.naturalWidth) photo.remove();
}
