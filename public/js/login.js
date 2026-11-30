/* LamanKeuangan Web — formulir masuk */

import { revealGoogle, showGoogleError } from "./google.js";

const form = document.getElementById("login-form");
const error = document.getElementById("login-error");
const submit = document.getElementById("login-submit");

/* Akun Google yang sudah terdaftar bisa langsung masuk dari halaman ini. */
showGoogleError(error);
revealGoogle();

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  submit.disabled = false;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.hidden = true;
  submit.disabled = true;

  const data = new FormData(form);
  try {
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: data.get("username"),
        password: data.get("password"),
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || "Tidak bisa masuk. Coba lagi.");
    location.replace("/");
  } catch (err) {
    showError(err.message || "Tidak bisa masuk. Coba lagi.");
  }
});
