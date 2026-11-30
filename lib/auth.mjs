/**
 * Autentikasi LamanKeuangan tanpa dependensi.
 *
 * - Password disimpan sebagai `scrypt:<salt>:<hash>` (scrypt bawaan Node).
 * - Sesi berupa cookie bertanda tangan HMAC-SHA256, jadi tidak perlu penyimpanan
 *   sesi di memori — penting karena Vercel menjalankan banyak instans terpisah.
 */

import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "lk_session";
export const SESSION_TTL = 60 * 60 * 24 * 7; // 7 hari

export function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== "string") return false;
  const [scheme, salt, hash] = stored.split(":");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (!expected.length) return false;
  const actual = scryptSync(String(password), salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

export function newSecret() {
  return randomBytes(32).toString("hex");
}

function macOf(payload, secret) {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Token sesi: `<id>.<exp>.<hmac>`; exp dalam detik epoch. */
export function signSession(userId, secret, ttl = SESSION_TTL) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const payload = `${userId}.${exp}`;
  return `${payload}.${macOf(payload, secret)}`;
}

/** Mengembalikan id pengguna, atau null bila tanda tangan/kedaluwarsa tidak sah. */
export function readSession(token, secret) {
  if (!token || !secret) return null;
  const [id, exp, mac] = String(token).split(".");
  if (!id || !exp || !mac) return null;
  const payload = `${id}.${exp}`;
  const expected = Buffer.from(macOf(payload, secret));
  const given = Buffer.from(mac);
  if (expected.length !== given.length) return null;
  if (!timingSafeEqual(expected, given)) return null;
  if (Number(exp) * 1000 < Date.now()) return null;
  return Number(id) || null;
}

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || "").split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    out[name] = decodeURIComponent(part.slice(index + 1).trim());
  }
  return out;
}

export function sessionCookie(token, { secure = false, maxAge = SESSION_TTL } = {}) {
  const base = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
  return secure ? `${base}; Secure` : base;
}

export function clearSessionCookie({ secure = false } = {}) {
  return sessionCookie("", { secure, maxAge: 0 });
}
