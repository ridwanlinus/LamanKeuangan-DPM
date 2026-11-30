/* LamanKeuangan Web — pendaftaran akun baru (menunggu persetujuan pemilik) */

const form = document.getElementById("register-form");
const error = document.getElementById("register-error");
const note = document.getElementById("register-note");
const submit = document.getElementById("register-submit");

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
