/**
 * Masuk dengan Google (OAuth 2.0 Authorization Code) tanpa dependensi.
 *
 * Alur: pengunjung diarahkan ke accounts.google.com, kembali ke
 * /api/auth/google/callback dengan `code`, kode itu ditukar menjadi token di
 * server, lalu ID token diverifikasi memakai kunci publik Google (JWKS).
 * Client secret tidak pernah dikirim ke peramban.
 */

import { createPublicKey, randomBytes, verify as verifySignature } from "node:crypto";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const SCOPE = "openid email profile";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);

/** Kredensial dari Google Cloud Console; fitur mati bila salah satu kosong. */
export function googleConfig() {
  const clientId = (process.env.GOOGLE_CLIENT_ID || "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || "").trim();
  return { clientId, clientSecret, enabled: Boolean(clientId && clientSecret) };
}

/** Nilai `state` sekali pakai untuk mencegah permintaan silang (CSRF). */
export function newOAuthState() {
  return randomBytes(24).toString("base64url");
}

export function googleAuthUrl({ clientId, redirectUri, state }) {
  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    state,
    prompt: "select_account",
    access_type: "online",
    include_granted_scopes: "true",
  }).toString();
  return url.toString();
}

function networkSignal() {
  return typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
    ? AbortSignal.timeout(10000)
    : undefined;
}

/** Menukar `code` menjadi token; hanya server yang memegang client secret. */
export async function exchangeGoogleCode({ code, clientId, clientSecret, redirectUri }) {
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({
      code: String(code),
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: networkSignal(),
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload || !payload.id_token) {
    const reason = payload?.error_description || payload?.error || `HTTP ${res.status}`;
    throw new Error(`Penukaran kode Google gagal: ${reason}`);
  }
  return payload;
}

const keyCache = { keys: new Map(), expires: 0 };

async function googleKeys(force = false) {
  if (!force && keyCache.keys.size && keyCache.expires > Date.now()) return keyCache.keys;
  const res = await fetch(CERTS_URL, {
    headers: { Accept: "application/json" },
    signal: networkSignal(),
  });
  if (!res.ok) throw new Error(`Kunci Google tidak bisa diambil (HTTP ${res.status}).`);
  const body = await res.json().catch(() => null);
  const keys = new Map();
  for (const jwk of Array.isArray(body?.keys) ? body.keys : []) {
    if (jwk && jwk.kid) keys.set(jwk.kid, jwk);
  }
  if (!keys.size) throw new Error("Google tidak mengirim kunci verifikasi.");
  const maxAge = Number((res.headers.get("cache-control") || "").match(/max-age=(\d+)/)?.[1]) || 3600;
  keyCache.keys = keys;
  keyCache.expires = Date.now() + maxAge * 1000;
  return keys;
}

function decodeJson(part) {
  try {
    return JSON.parse(Buffer.from(String(part), "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

/**
 * Memverifikasi tanda tangan dan klaim ID token Google, lalu mengembalikan
 * klaimnya (sub, email, email_verified, name, picture).
 */
export async function verifyGoogleIdToken(idToken, clientId) {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new Error("ID token Google tidak lengkap.");
  const [headerPart, payloadPart, signaturePart] = parts;

  const header = decodeJson(headerPart);
  if (!header || header.alg !== "RS256" || !header.kid) {
    throw new Error("ID token Google memakai algoritma yang tidak didukung.");
  }
  let jwk = (await googleKeys()).get(header.kid);
  // Kunci bisa berganti; ambil ulang sekali bila kid belum dikenal.
  if (!jwk) jwk = (await googleKeys(true)).get(header.kid);
  if (!jwk) throw new Error("Kunci tanda tangan ID token Google tidak ditemukan.");

  const key = createPublicKey({ key: jwk, format: "jwk" });
  const valid = verifySignature(
    "RSA-SHA256",
    Buffer.from(`${headerPart}.${payloadPart}`),
    key,
    Buffer.from(signaturePart, "base64url"),
  );
  if (!valid) throw new Error("Tanda tangan ID token Google tidak sah.");

  const claims = decodeJson(payloadPart);
  if (!claims) throw new Error("Isi ID token Google tidak bisa dibaca.");
  if (!ISSUERS.has(String(claims.iss))) throw new Error("Penerbit ID token bukan Google.");
  if (String(claims.aud) !== String(clientId)) throw new Error("ID token ditujukan untuk aplikasi lain.");
  if (!(Number(claims.exp) * 1000 > Date.now())) throw new Error("ID token Google sudah kedaluwarsa.");
  if (!claims.sub) throw new Error("ID token Google tidak memuat identitas akun.");
  if (claims.email_verified !== undefined && String(claims.email_verified) !== "true") {
    throw new Error("Email akun Google belum diverifikasi.");
  }
  return claims;
}
