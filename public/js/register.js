/* LamanKeuangan Web — pendaftaran akun baru */

import { revealGoogle, showGoogleError } from "./google.js";

const form = document.getElementById("register-form");
const error = document.getElementById("register-error");
const note = document.getElementById("register-note");
const submit = document.getElementById("register-submit");
const company = document.getElementById("company");
const google = document.querySelector("[data-google].btn.google");

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  submit.disabled = false;
}

showGoogleError(error);
revealGoogle();

/*
 * Daftar dengan Google memakai nama perusahaan dari formulir di atas; nama itu
 * ikut dikirim ke server lewat cookie state OAuth, bukan lewat URL Google.
 */
google?.addEventListener("click", (event) => {
  const value = company.value.trim();
  if (!value) {
    event.preventDefault();
    showError("Isi nama perusahaan dulu, lalu daftar dengan Google.");
    return;
  }
  google.href = `/api/auth/google?mode=signup&company=${encodeURIComponent(value)}`;
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.hidden = true;
  note.hidden = true;

  const data = new FormData(form);
  const password = String(data.get("password") || "");
  const confirm = String(data.get("confirm") || "");

  if (password !== confirm) return showError("Ulangi password dengan isian yang sama.");
  if (password.length < 6) return showError("Password minimal 6 karakter.");

  submit.disabled = true;
  try {
    const res = await fetch("/api/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: data.get("username"),
        company: data.get("company"),
        password,
      }),
    });
    const payload = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(payload.error || "Pendaftaran gagal. Coba lagi.");

    form.hidden = true;
    note.textContent =
      payload.message || "Pendaftaran diterima. Akun bisa dipakai setelah disetujui pemilik.";
    note.hidden = false;
  } catch (err) {
    showError(err.message || "Pendaftaran gagal. Coba lagi.");
  }
});
