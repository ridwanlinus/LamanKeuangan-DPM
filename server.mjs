#!/usr/bin/env node
/**
 * LamanKeuangan Web — server HTTP tanpa dependensi.
 *
 * Menyajikan aplikasi web (public/) dan API JSON untuk proyek, kategori,
 * transaksi, serta ekspor laporan Excel.
 *
 *   node web/server.mjs
 *   PORT=9000 LK_DATA_DIR=/srv/lamankeuangan node web/server.mjs
 */

import { createServer } from "node:http";
import { timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createReadStream, existsSync, statSync } from "node:fs";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  HttpError,
  GROUPS,
  KINDS,
  STATUSES,
  ASSET_CATEGORIES,
  ASSET_STATUSES,
  CASHFLOW_CATEGORIES,
  CASHFLOW_KINDS,
  createAsset,
  createCashflow,
  createCategory,
  createProject,
  createTransaction,
  createUser,
  currentAccount,
  deleteAsset,
  deleteCashflow,
  deleteCategory,
  deleteProject,
  deleteTransaction,
  deleteUser,
  findUser,
  isOwner,
  listUsers,
  loginWithGoogle,
  openStore,
  readAll,
  registerUser,
  sessionSecret,
  signupWithGoogle,
  storageInfo,
  updateAsset,
  updateCashflow,
  updateCategory,
  updateProject,
  updatePhoto,
  updateTransaction,
  updateUser,
  userById,
} from "./lib/store.mjs";
import {
  SESSION_COOKIE,
  clearSessionCookie,
  parseCookies,
  readSession,
  sessionCookie,
  signSession,
} from "./lib/auth.mjs";
import {
  exchangeGoogleCode,
  googleAuthUrl,
  googleConfig,
  newOAuthState,
  verifyGoogleIdToken,
} from "./lib/google.mjs";
import { reportXlsx } from "./lib/xlsx.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, "public");
const HOST = process.env.HOST || "0.0.0.0";
const DEFAULT_PORT = 8090;
const REQUESTED_PORT = Number(process.env.PORT || process.env.LK_PORT || DEFAULT_PORT);
// Port yang diminta eksplisit tidak digeser; tanpa PORT, port sibuk dicari berikutnya.
const PORT_IS_FIXED = Boolean(process.env.PORT || process.env.LK_PORT);
const MAX_BODY = 2 * 1024 * 1024;
const OAUTH_COOKIE = "lk_oauth";
const OAUTH_TTL = 600; // 10 menit untuk menyelesaikan pilihan akun Google

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(body);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store" });
  res.end();
}

function redirectWithCookies(res, location, cookies = []) {
  const headers = { Location: location, "Cache-Control": "no-store" };
  if (cookies.length) headers["Set-Cookie"] = cookies;
  res.writeHead(302, headers);
  res.end();
}

/* Alamat asli aplikasi, dipakai sebagai redirect_uri Google. */
function requestOrigin(req) {
  const fixed = (process.env.LK_BASE_URL || "").trim().replace(/\/+$/, "");
  if (fixed) return fixed;
  return `${isHttps(req) ? "https" : "http"}://${req.headers.host || "localhost"}`;
}

function oauthStateCookie(value, { secure = false, maxAge = OAUTH_TTL } = {}) {
  const base = `${OAUTH_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`;
  return secure ? `${base}; Secure` : base;
}

/** Cookie OAuth: state sekali pakai + tujuan alur (masuk/daftar) + perusahaan. */
function oauthPendingCookie(pending, { secure = false, maxAge = OAUTH_TTL } = {}) {
  const value = Buffer.from(JSON.stringify(pending), "utf8").toString("base64url");
  return oauthStateCookie(value, { secure, maxAge });
}

function readOAuthPending(value) {
  try {
    const payload = JSON.parse(Buffer.from(String(value || ""), "base64url").toString("utf8"));
    return payload && typeof payload === "object" ? payload : null;
  } catch {
    return null;
  }
}

/** Perbandingan token state tanpa membocorkan waktu. */
function sameToken(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length > 0 && left.length === right.length && timingSafeEqual(left, right);
}

function isHttps(req) {
  const proto = String(req.headers["x-forwarded-proto"] || "").split(",")[0].trim();
  return proto === "https" || Boolean(req.socket && req.socket.encrypted);
}

/** Pengguna dari cookie sesi bertanda tangan, atau null bila belum masuk. */
async function currentActor(req) {
  const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
  if (!token) return null;
  await openStore();
  const id = readSession(token, sessionSecret());
  return id ? userById(id) : null;
}

function sendError(res, error) {
  const known = error instanceof HttpError;
  const status = known ? error.status : 500;
  if (!known || status >= 500) console.error("[lamankeungan]", error);
  // Pesan HttpError selalu ditampilkan agar masalah penyimpanan/kredensial jelas.
  sendJson(res, status, { error: known ? error.message : "Terjadi kesalahan pada server." });
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new HttpError(413, "Data yang dikirim terlalu besar.");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "Format JSON tidak valid.");
  }
}

function sanitizeFilename(name, fallback = "LamanKeuangan.xlsx") {
  const base = String(name || "")
    .replace(/[\\/:*?"<>|\r\n]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  if (!base) return fallback;
  return base.toLowerCase().endsWith(".xlsx") ? base : `${base}.xlsx`;
}

/* --------------------------------------------------------------------- API */

async function handleApi(req, res, url) {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", ...]
  const [, resource, id] = parts;
  const method = req.method || "GET";
  const secure = isHttps(req);

  if (resource === "health") {
    const storage = storageInfo();
    return sendJson(res, 200, { ok: true, data: storage.target, storage: storage.mode });
  }

  if (resource === "login") {
    if (method !== "POST") throw new HttpError(405, "Gunakan POST untuk masuk.");
    const body = await readJson(req);
    await openStore();
    const user = findUser(body.username, body.password);
    if (!user) {
      // Jeda kecil memperlambat tebakan password beruntun.
      await new Promise((resolve) => setTimeout(resolve, 400));
      throw new HttpError(401, "Username atau password salah.");
    }
    if (user.status === "pending") {
      throw new HttpError(
        403,
        "Akun ini masih menunggu persetujuan pemilik. Coba lagi setelah disetujui.",
      );
    }
    const token = signSession(user.id, sessionSecret());
    return sendJson(
      res,
      200,
      { ok: true, user: currentAccount(user) },
      { "Set-Cookie": sessionCookie(token, { secure }) },
    );
  }

  if (resource === "logout") {
    return sendJson(res, 200, { ok: true }, { "Set-Cookie": clearSessionCookie({ secure }) });
  }

  /* Halaman masuk menanyakan apakah tombol Google perlu ditampilkan. */
  if (resource === "auth" && id === "status" && method === "GET") {
    return sendJson(res, 200, { google: googleConfig().enabled });
  }

  /*
   * Google sebagai jalur daftar (/api/auth/google?mode=signup, dari halaman
   * Daftar) dan jalur masuk (?mode=login, dari halaman Masuk). Halaman awal
   * diarahkan ke accounts.google.com, lalu kembali ke /callback.
   */
  if (resource === "auth" && id === "google") {
    if (method !== "GET") throw new HttpError(405, "Gunakan GET untuk autentikasi Google.");
    const step = parts[3];
    if (step && step !== "callback") throw new HttpError(404, "Endpoint autentikasi tidak ditemukan.");

    const signup = url.searchParams.get("mode") === "signup";
    const company = signup ? (url.searchParams.get("company") || "").trim().slice(0, 120) : "";
    const mode = signup ? "signup" : "login";
    let landing = signup ? "/register" : "/login";

    const { clientId, clientSecret, enabled } = googleConfig();
    if (!enabled) return redirect(res, `${landing}?error=google_config`);

    const redirectUri = `${requestOrigin(req)}/api/auth/google/callback`;
    if (!step) {
      const state = newOAuthState();
      return redirectWithCookies(
        res,
        googleAuthUrl({ clientId, redirectUri, state }),
        [oauthPendingCookie({ s: state, m: mode, c: company }, { secure })],
      );
    }

    const clearState = oauthStateCookie("", { secure, maxAge: 0 });
    const pending = readOAuthPending(parseCookies(req.headers.cookie)[OAUTH_COOKIE]);
    if (pending?.m === "signup") landing = "/register";
    const failed = (code) => redirectWithCookies(res, `${landing}?error=${code}`, [clearState]);
    if (url.searchParams.get("error")) return failed("google_denied");

    const state = url.searchParams.get("state") || "";
    if (!sameToken(state, pending?.s || "")) return failed("google_state");
    const code = url.searchParams.get("code");
    if (!code) return failed("google_failed");

    let profile;
    try {
      const tokens = await exchangeGoogleCode({ code, clientId, clientSecret, redirectUri });
      profile = await verifyGoogleIdToken(tokens.id_token, clientId);
    } catch (error) {
      console.error("[lamankeungan] Autentikasi Google gagal:", error.message);
      return failed("google_failed");
    }

    const account = {
      sub: profile.sub,
      email: profile.email,
      name: profile.name,
      picture: profile.picture,
    };
    await openStore();
    let user;
    try {
      user =
        pending.m === "signup"
          ? await signupWithGoogle(account, { company: pending.c })
          : await loginWithGoogle(account);
    } catch (error) {
      console.error("[lamankeungan] Akun Google tidak bisa dipakai:", error.message);
      if (error instanceof HttpError && error.status === 409) return failed("google_email");
      if (error instanceof HttpError && error.status === 404) return failed("google_unregistered");
      return failed("google_failed");
    }
    if (user.status === "pending") return failed("google_pending");

    const token = signSession(user.id, sessionSecret());
    return redirectWithCookies(res, "/", [sessionCookie(token, { secure }), clearState]);
  }

  if (resource === "register") {
    if (method !== "POST") throw new HttpError(405, "Gunakan POST untuk mendaftar.");
    const body = await readJson(req);
    await openStore();
    const user = await registerUser(body);
    return sendJson(res, 201, {
      ok: true,
      user: { username: user.username, company: user.company, status: user.status },
      message: "Pendaftaran diterima. Akun bisa dipakai setelah disetujui pemilik.",
    });
  }

  // Semua endpoint di bawah ini wajib punya sesi yang sah.
  const actor = await currentActor(req);
  if (!actor) throw new HttpError(401, "Sesi Anda berakhir. Silakan masuk kembali.");

  if (resource === "me") {
    if (method === "PUT") {
      const body = await readJson(req);
      if (body.photo !== undefined) await updatePhoto(actor, body.photo);
      return sendJson(res, 200, currentAccount(userById(actor.id)));
    }
    return sendJson(res, 200, currentAccount(actor));
  }

  if (resource === "users") {
    if (!isOwner(actor)) {
      throw new HttpError(403, "Hanya pemilik akun yang bisa mengelola pengguna.");
    }
    if (!id && method === "GET") return sendJson(res, 200, listUsers());
    if (!id && method === "POST") return sendJson(res, 201, await createUser(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateUser(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteUser(id));
    throw new HttpError(405, "Metode tidak didukung untuk pengguna.");
  }

  if (resource === "meta") {
    return sendJson(res, 200, {
      groups: GROUPS,
      kinds: KINDS,
      statuses: STATUSES,
      cashflowKinds: CASHFLOW_KINDS,
      cashflowCategories: CASHFLOW_CATEGORIES,
      assetCategories: ASSET_CATEGORIES,
      assetStatuses: ASSET_STATUSES,
    });
  }

  // Muat data terbaru; pada backend Supabase dibaca ulang tiap permintaan.
  await openStore();

  if (resource === "data" && method === "GET") {
    return sendJson(res, 200, readAll(actor));
  }

  if (resource === "projects") {
    if (!id && method === "POST") return sendJson(res, 201, await createProject(actor, await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateProject(actor, id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteProject(actor, id));
    throw new HttpError(405, "Metode tidak didukung untuk proyek.");
  }

  if (resource === "categories") {
    if (!id && method === "POST") return sendJson(res, 201, await createCategory(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateCategory(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteCategory(id));
    throw new HttpError(405, "Metode tidak didukung untuk kategori.");
  }

  if (resource === "transactions") {
    if (!id && method === "POST") return sendJson(res, 201, await createTransaction(actor, await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateTransaction(actor, id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteTransaction(actor, id));
    throw new HttpError(405, "Metode tidak didukung untuk transaksi.");
  }

  if (resource === "cashflow") {
    if (!id && method === "GET") return sendJson(res, 200, readAll(actor).cashflow);
    if (!id && method === "POST") return sendJson(res, 201, await createCashflow(actor, await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateCashflow(actor, id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteCashflow(actor, id));
    throw new HttpError(405, "Metode tidak didukung untuk cashflow.");
  }

  if (resource === "assets") {
    if (!id && method === "POST") return sendJson(res, 201, await createAsset(actor, await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, await updateAsset(actor, id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, await deleteAsset(actor, id));
    throw new HttpError(405, "Metode tidak didukung untuk aset perusahaan.");
  }

  if (resource === "export" && method === "POST") {
    const body = await readJson(req);
    if (!body.title) throw new HttpError(400, "Judul laporan wajib diisi.");
    const buffer = reportXlsx({
      title: String(body.title),
      headers: Array.isArray(body.headers) ? body.headers : [],
      rows: Array.isArray(body.rows) ? body.rows : [],
      summary: Array.isArray(body.summary) ? body.summary : [],
      moneyCols: Array.isArray(body.moneyCols) ? body.moneyCols : [],
      meta: String(body.meta || ""),
      sheetTitle: String(body.sheetTitle || "Laporan"),
    });
    const filename = sanitizeFilename(body.filename);
    res.writeHead(200, {
      "Content-Type": MIME[".xlsx"],
      "Content-Length": buffer.length,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    });
    return res.end(buffer);
  }

  throw new HttpError(404, "Endpoint tidak ditemukan.");
}

/* ---------------------------------------------------------------- statics */

function safeJoin(root, requestPath) {
  const decoded = decodeURIComponent(requestPath);
  const target = path.normalize(path.join(root, decoded));
  if (!target.startsWith(root + path.sep) && target !== root) return null;
  return target;
}

function sendFile(req, res, filePath) {
  const stats = statSync(filePath);
  const type = MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Content-Length": stats.size,
    /* Aplikasi lokal: jangan simpan cache agar HTML, CSS, dan JS selalu seversi. */
    "Cache-Control": "no-store",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(filePath).pipe(res);
}

async function serveStatic(req, res, url, actor) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new HttpError(405, "Metode tidak didukung.");
  }

  if (url.pathname === "/login" || url.pathname === "/login.html") {
    if (actor) return redirect(res, "/");
    return sendFile(req, res, path.join(PUBLIC_DIR, "login.html"));
  }
  if (url.pathname === "/register" || url.pathname === "/register.html") {
    if (actor) return redirect(res, "/");
    return sendFile(req, res, path.join(PUBLIC_DIR, "register.html"));
  }
  if ((url.pathname === "/" || url.pathname === "/index.html") && !actor) {
    return redirect(res, "/login");
  }

  let filePath = safeJoin(PUBLIC_DIR, url.pathname);
  if (!filePath) throw new HttpError(403, "Akses ditolak.");

  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, "index.html");
  }
  // Route SPA: path tanpa ekstensi dilayani index.html.
  if (!existsSync(filePath)) {
    if (path.extname(url.pathname)) throw new HttpError(404, "Berkas tidak ditemukan.");
    filePath = path.join(PUBLIC_DIR, "index.html");
  }
  if (!existsSync(filePath)) throw new HttpError(404, "Berkas tidak ditemukan.");

  sendFile(req, res, filePath);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      /* Halaman tetap bisa dilayani walau penyimpanan sedang bermasalah. */
      let actor = null;
      try {
        actor = await currentActor(req);
      } catch (error) {
        console.error("[lamankeungan] Sesi tidak bisa dibaca:", error.message);
      }
      await serveStatic(req, res, url, actor);
    }
  } catch (error) {
    if (res.headersSent) {
      res.end();
      return;
    }
    sendError(res, error);
  }
});

/* ----------------------------------------------------------------- start */

function listenOn(port) {
  return new Promise((resolve, reject) => {
    function onError(error) {
      server.off("listening", onListening);
      reject(error);
    }
    function onListening() {
      server.off("error", onError);
      resolve();
    }
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen(port, HOST);
  });
}

function openBrowser(url) {
  if (/^(1|true|yes)$/i.test(process.env.LK_NO_OPEN || "")) return;
  const desktop = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (!desktop && process.platform !== "darwin" && process.platform !== "win32") return;
  const command = process.platform === "darwin" ? "open" : process.platform === "win32" ? "cmd" : "xdg-open";
  const args = process.platform === "win32" ? ["/c", "start", "", url] : [url];
  try {
    const child = spawn(command, args, { detached: true, stdio: "ignore" });
    child.on("error", () => {});
    child.unref();
  } catch {
    // Membuka peramban hanya kemudahan; server tetap berjalan tanpanya.
  }
}

async function start() {
  let port = Number.isInteger(REQUESTED_PORT) && REQUESTED_PORT > 0 ? REQUESTED_PORT : DEFAULT_PORT;

  for (let attempt = 0; ; attempt += 1) {
    try {
      await listenOn(port);
      break;
    } catch (error) {
      const busy = error && error.code === "EADDRINUSE";
      if (busy && !PORT_IS_FIXED && attempt < 9) {
        console.warn(`[lamankeungan] Port ${port} sedang dipakai, mencoba ${port + 1}…`);
        port += 1;
        continue;
      }
      if (busy) {
        console.error(
          `\n[lamankeungan] Port ${port} sudah dipakai proses lain.\n` +
            `Jalankan dengan port lain, misalnya:\n` +
            `  PORT=${port + 1} ./LamanKeuangan-web\n` +
            `atau tutup dahulu aplikasi yang memakai port itu.`,
        );
      } else if (error && error.code === "EACCES") {
        console.error(`\n[lamankeungan] Tidak punya izin memakai port ${port}; pilih port di atas 1024.`);
      } else {
        console.error("\n[lamankeungan] Gagal menyalakan server:", error);
      }
      process.exitCode = 1;
      return;
    }
  }

  const shown = HOST === "0.0.0.0" || HOST === "::" ? "localhost" : HOST;
  const url = `http://${shown}:${port}`;
  console.log(`LamanKeuangan Web berjalan di ${url}`);
  const storage = storageInfo();
  console.log(`Data: ${storage.target} (${storage.mode})`);
  console.log("Biarkan terminal ini tetap terbuka; tekan Ctrl+C untuk menghentikan.");
  openBrowser(url);
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    console.log("\nLamanKeuangan Web dihentikan.");
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  });
}

start();
