/* LamanKeuangan Web — tombol dan pesan Google untuk halaman masuk/daftar */

/* Pesan dari alur Google (/api/auth/google/callback). */
export const GOOGLE_ERRORS = {
  google_config:
    "Google belum aktif. Pemilik akun perlu memasang GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET.",
  google_state: "Sesi Google sudah kedaluwarsa. Silakan coba lagi.",
  google_denied: "Pilihan akun Google dibatalkan.",
  google_email: "Email akun Google itu sudah terhubung ke akun lain.",
  google_unregistered:
    "Akun Google ini belum terdaftar. Daftar dulu dengan Google di halaman Daftar.",
  google_pending: "Akun Google ini masih menunggu persetujuan pemilik.",
  google_failed: "Google tidak bisa memverifikasi akun. Silakan coba lagi.",
};

/** Menampilkan pesan dari ?error= alur Google, lalu membersihkan URL. */
export function showGoogleError(el) {
  const code = new URLSearchParams(location.search).get("error");
  if (!code || !GOOGLE_ERRORS[code] || !el) return false;
  el.textContent = GOOGLE_ERRORS[code];
  el.hidden = false;
  history.replaceState(null, "", location.pathname);
  return true;
}

/** Tombol Google hanya tampil bila server punya kredensial OAuth. */
export function revealGoogle() {
  return fetch("/api/auth/status")
    .then((res) => (res.ok ? res.json() : null))
    .then((payload) => {
      if (!payload?.google) return;
      for (const el of document.querySelectorAll("[data-google]")) el.hidden = false;
    })
    .catch(() => {});
}
