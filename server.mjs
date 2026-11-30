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
  CASHFLOW_CATEGORIES,
  CASHFLOW_KINDS,
  createCashflow,
  createCategory,
  createProject,
  createTransaction,
  dbPath,
  deleteCashflow,
  deleteCategory,
  deleteProject,
  deleteTransaction,
  readAll,
  updateCashflow,
  updateCategory,
  updateProject,
  updateTransaction,
} from "./lib/store.mjs";
import { reportXlsx } from "./lib/xlsx.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, "public");
const HOST = process.env.HOST || "0.0.0.0";
const DEFAULT_PORT = 8090;
const REQUESTED_PORT = Number(process.env.PORT || process.env.LK_PORT || DEFAULT_PORT);
// Port yang diminta eksplisit tidak digeser; tanpa PORT, port sibuk dicari berikutnya.
const PORT_IS_FIXED = Boolean(process.env.PORT || process.env.LK_PORT);
const MAX_BODY = 2 * 1024 * 1024;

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

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store",
  });
  res.end(body);
}

function sendError(res, error) {
  const status = error instanceof HttpError ? error.status : 500;
  if (status >= 500) console.error("[lamankeungan]", error);
  sendJson(res, status, { error: status >= 500 ? "Terjadi kesalahan pada server." : error.message });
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

  if (resource === "health") {
    return sendJson(res, 200, { ok: true, data: dbPath() });
  }

  if (resource === "meta") {
    return sendJson(res, 200, {
      groups: GROUPS,
      kinds: KINDS,
      statuses: STATUSES,
      cashflowKinds: CASHFLOW_KINDS,
      cashflowCategories: CASHFLOW_CATEGORIES,
    });
  }

  if (resource === "data" && method === "GET") {
    return sendJson(res, 200, readAll());
  }

  if (resource === "projects") {
    if (!id && method === "POST") return sendJson(res, 201, createProject(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, updateProject(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, deleteProject(id));
    throw new HttpError(405, "Metode tidak didukung untuk proyek.");
  }

  if (resource === "categories") {
    if (!id && method === "POST") return sendJson(res, 201, createCategory(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, updateCategory(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, deleteCategory(id));
    throw new HttpError(405, "Metode tidak didukung untuk kategori.");
  }

  if (resource === "transactions") {
    if (!id && method === "POST") return sendJson(res, 201, createTransaction(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, updateTransaction(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, deleteTransaction(id));
    throw new HttpError(405, "Metode tidak didukung untuk transaksi.");
  }

  if (resource === "cashflow") {
    if (!id && method === "GET") return sendJson(res, 200, readAll().cashflow);
    if (!id && method === "POST") return sendJson(res, 201, createCashflow(await readJson(req)));
    if (id && method === "PUT") return sendJson(res, 200, updateCashflow(id, await readJson(req)));
    if (id && method === "DELETE") return sendJson(res, 200, deleteCashflow(id));
    throw new HttpError(405, "Metode tidak didukung untuk cashflow.");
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

async function serveStatic(req, res, url) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    throw new HttpError(405, "Metode tidak didukung.");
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

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/api" || url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(req, res, url);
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
  console.log(`Data: ${dbPath()}`);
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
