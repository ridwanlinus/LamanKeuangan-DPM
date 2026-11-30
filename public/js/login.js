/* LamanKeuangan Web — formulir masuk */

const form = document.getElementById("login-form");
const error = document.getElementById("login-error");
const submit = document.getElementById("login-submit");

/* Pesan dari alur masuk Google (/api/auth/google/callback). */
const GOOGLE_ERRORS = {
  google_config:
    "Masuk dengan Google belum aktif. Pemilik akun perlu memasang GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET.",
  google_state: "Sesi masuk Google sudah kedaluwarsa. Silakan coba lagi.",
  google_denied: "Masuk dengan Google dibatalkan.",
  google_email: "Email akun Google itu sudah terhubung ke akun lain.",
  google_pending: "Akun Google ini masih menunggu persetujuan pemilik.",
  google_failed: "Google tidak bisa memverifikasi akun. Silakan coba lagi.",
};

const failedCode = new URLSearchParams(location.search).get("error");
if (failedCode && GOOGLE_ERRORS[failedCode]) {
  error.textContent = GOOGLE_ERRORS[failedCode];
  error.hidden = false;
  history.replaceState(null, "", location.pathname);
}

function showError(message) {
  error.textContent = message;
  error.hidden = false;
  submit.disabled = false;
}

/* Tombol Google hanya tampil bila server punya kredensial OAuth. */
fetch("/api/auth/status")
  .then((res) => (res.ok ? res.json() : null))
  .then((payload) => {
    if (!payload?.google) return;
    for (const el of document.querySelectorAll("[data-google]")) el.hidden = false;
  })
  .catch(() => {});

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
