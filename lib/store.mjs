/**
 * Penyimpanan LamanKeuangan versi web: satu berkas JSON, tanpa dependensi.
 *
 * Skema data sama dengan aplikasi desktop (projects, categories, transactions),
 * sehingga data dari SQLite bisa dipindahkan apa adanya lewat data/seed.json.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { hashPassword, newSecret, verifyPassword } from "./auth.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.dirname(HERE);

export const DATA_DIR = process.env.LK_DATA_DIR
  ? path.resolve(process.env.LK_DATA_DIR)
  : path.join(WEB_DIR, "data");

const DB_FILE = path.join(DATA_DIR, "lamankeungan.json");
const SEED_FILE = path.join(DATA_DIR, "seed.json");

/*
 * Dua backend penyimpanan:
 * - "file"     : satu berkas JSON di DATA_DIR (pemakaian lokal, seperti sebelumnya).
 * - "supabase" : satu objek JSON di bucket privat Supabase Storage, karena
 *                filesystem serverless (Vercel) read-only dan memorinya tidak
 *                bertahan antar-instans. Backend ini aktif bila integrasi
 *                Supabase Vercel menyetel SUPABASE_URL beserta kunci server.
 */
const SUPABASE_URL = (process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_KEY =
  process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const SUPABASE_BUCKET = process.env.LK_SUPABASE_BUCKET || "lamankeungan";
const SUPABASE_OBJECT = process.env.LK_SUPABASE_OBJECT || "lamankeungan.json";
const SUPABASE_ON = Boolean(SUPABASE_URL && SUPABASE_KEY);
export const STORAGE_MODE = SUPABASE_ON ? "supabase" : "file";

export const GROUPS = ["Operasional", "Investasi", "Pendanaan"];
export const KINDS = ["pengeluaran", "pemasukan"];
export const STATUSES = ["Berjalan", "Perencanaan", "Selesai", "Ditunda", "Dibatalkan"];

// name, group, kind, color — sama dengan master kategori aplikasi desktop
export const DEFAULT_CATEGORIES = [
  ["Material & subkontraktor", "Operasional", "pengeluaran", "#2A3565"],
  ["Upah & tenaga kerja", "Operasional", "pengeluaran", "#EF7424"],
  ["BBM, perawatan & sewa alat", "Operasional", "pengeluaran", "#1F8A70"],
  ["Beban proyek (K3, perizinan)", "Operasional", "pengeluaran", "#D8A31A"],
  ["Gaji & beban kantor", "Operasional", "pengeluaran", "#3C8DBC"],
  ["Pembelian peralatan", "Investasi", "pengeluaran", "#6C5CE7"],
  ["Prive pemilik", "Pendanaan", "pengeluaran", "#B56137"],
  ["Penerimaan termin proyek", "Operasional", "pemasukan", "#0E9F6E"],
  ["Penerimaan lain-lain", "Operasional", "pemasukan", "#57B894"],
  ["Setoran modal pemilik", "Pendanaan", "pemasukan", "#8E7CF0"],
  ["Penerimaan pinjaman bank", "Pendanaan", "pemasukan", "#5A6ACF"],
];

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function defaultData() {
  return {
    projects: [],
    categories: DEFAULT_CATEGORIES.map(([name, grp, kind, color], index) => ({
      id: index + 1, name, grp, kind, color, sort: index,
    })),
    transactions: [],
    cashflow: [],
    assets: [],
    users: [],
    secret: "",
    next: {
      projects: 1,
      categories: DEFAULT_CATEGORIES.length + 1,
      transactions: 1,
      cashflow: 1,
      assets: 1,
      users: 1,
    },
  };
}

/*
 * Akun bawaan saat penyimpanan belum punya pengguna sama sekali. Pemilik (owner)
 * mengelola akun dan batas proyek; pekerjaan yang sudah ada menjadi milik akun
 * DPM agar data lama tidak hilang saat aplikasi beralih ke mode berlogin.
 */
const BOOTSTRAP_USERS = [
  {
    username: "Ridwan",
    password: "Muhammadd1",
    name: "Ridwan",
    role: "owner",
    company: "Laman Keuangan",
    maxProjects: 0,
    photo: "",
  },
  {
    username: "DPM",
    password: "Password123",
    name: "Operator DPM",
    role: "member",
    company: "PT. Diande Putra Mandiri",
    maxProjects: 5,
    /* Foto profil awal akun DPM memakai logo DPM yang sudah dipakai. */
    photo: "/assets/logo-dpm.png",
  },
];

async function ensureAuthSeed() {
  const data = load();
  let changed = false;
  if (!data.secret) {
    data.secret = newSecret();
    changed = true;
  }
  if (!data.users.length) {
    for (const seed of BOOTSTRAP_USERS) {
      data.users.push({
        id: data.next.users++,
        username: seed.username,
        name: seed.name,
        role: seed.role,
        company: seed.company,
        pass: hashPassword(seed.password),
        maxProjects: seed.maxProjects,
        photo: seed.photo || "",
        created_at: new Date().toISOString(),
      });
    }
    const dpm = data.users.find((u) => u.username.toLowerCase() === "dpm");
    for (const project of data.projects) if (!project.owner_id && dpm) project.owner_id = dpm.id;
    for (const row of data.cashflow) if (!row.owner_id && dpm) row.owner_id = dpm.id;
    for (const row of data.assets) if (!row.owner_id && dpm) row.owner_id = dpm.id;
    changed = true;
  } else {
    /* Akun yang dibuat sebelum foto profil ada: lengkapi foto bawaan DPM. */
    const dpm = data.users.find((u) => u.username.toLowerCase() === "dpm");
    if (dpm && dpm.photo === undefined) {
      dpm.photo = "/assets/logo-dpm.png";
      changed = true;
    }
  }
  if (changed) {
    await persist().catch((error) =>
      console.warn("[lamankeungan] Akun bawaan belum bisa disimpan:", error.message),
    );
  }
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function normalize(data) {
  const out = {
    projects: Array.isArray(data.projects) ? data.projects : [],
    categories: Array.isArray(data.categories) ? data.categories : [],
    transactions: Array.isArray(data.transactions) ? data.transactions : [],
    // Berkas data lama belum punya cashflow; modul itu mulai dari kosong.
    cashflow: Array.isArray(data.cashflow) ? data.cashflow : [],
    // Modul aset perusahaan juga ditambahkan belakangan; berkas lama mulai kosong.
    assets: Array.isArray(data.assets) ? data.assets : [],
    // Akun dan rahasia sesi ditambahkan belakangan; berkas lama mulai kosong
    // lalu diisi otomatis oleh ensureAuthSeed().
    // Akun lama belum punya status; anggap sudah disetujui.
    users: (Array.isArray(data.users) ? data.users : []).map((user) => ({
      ...user,
      status: user.status === "pending" ? "pending" : "active",
    })),
    secret: typeof data.secret === "string" ? data.secret : "",
  };
  const max = (list) => list.reduce((value, row) => Math.max(value, Number(row.id) || 0), 0);
  out.next = {
    projects: Math.max(Number(data?.next?.projects) || 0, max(out.projects) + 1),
    categories: Math.max(Number(data?.next?.categories) || 0, max(out.categories) + 1),
    transactions: Math.max(Number(data?.next?.transactions) || 0, max(out.transactions) + 1),
    cashflow: Math.max(Number(data?.next?.cashflow) || 0, max(out.cashflow) + 1),
    assets: Math.max(Number(data?.next?.assets) || 0, max(out.assets) + 1),
    users: Math.max(Number(data?.next?.users) || 0, max(out.users) + 1),
  };
  return out;
}

let cache = null;

function initialData() {
  return fs.existsSync(SEED_FILE) ? normalize(readJson(SEED_FILE)) : defaultData();
}

/* ------------------------------- Supabase Storage lewat REST, tanpa dependensi */

/*
 * Kunci baru Supabase (sb_secret_…) bukan JWT: dokumen Supabase meminta kunci itu
 * hanya dikirim di header apikey, sementara sebagian endpoint Storage masih
 * mewajibkan header Authorization. Kunci lama (JWT, diawali "eyJ") diterima di
 * kedua header, jadi mode awal mengikuti bentuk kunci lalu diperbaiki bila ditolak.
 */
let bearerAuth = SUPABASE_KEY.startsWith("eyJ");

function supabaseHeaders(extra = {}) {
  const headers = { apikey: SUPABASE_KEY, ...extra };
  if (bearerAuth) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
  return headers;
}

async function supabaseFetch(url, init) {
  try {
    return await fetch(url, init);
  } catch (error) {
    throw new HttpError(503, `Penyimpanan Supabase tidak bisa dihubungi: ${error.message}`);
  }
}

async function supabaseRequest(url, init = {}) {
  const send = (withBearer) => {
    const headers = { ...(init.headers || {}) };
    if (withBearer) headers.Authorization = `Bearer ${SUPABASE_KEY}`;
    return supabaseFetch(url, { ...init, headers: supabaseHeaders(headers) });
  };
  const res = await send(bearerAuth);
  if (bearerAuth || (res.status !== 400 && res.status !== 401)) return res;
  const reason = await res.clone().text().catch(() => "");
  if (!/authorization|jwt|api[- ]?key/i.test(reason)) return res;
  bearerAuth = true;
  const retry = await send(true);
  // Hanya penolakan kredensial yang membatalkan pilihan mode; 404/400 lain wajar.
  if (retry.status === 401) bearerAuth = false;
  return retry;
}

async function detailOf(res) {
  const body = await res.text().catch(() => "");
  return body.replace(/\s+/g, " ").trim().slice(0, 200) || `HTTP ${res.status}`;
}

let bucketReady = false;

/* Bucket privat dibuat sekali saat pertama dipakai; 400/409 berarti sudah ada. */
async function ensureBucket() {
  if (bucketReady) return;
  const res = await supabaseRequest(`${SUPABASE_URL}/storage/v1/bucket`, {
    method: "POST",
    headers: supabaseHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ id: SUPABASE_BUCKET, name: SUPABASE_BUCKET, public: false }),
  });
  if (!res.ok && res.status !== 400 && res.status !== 409) {
    throw new HttpError(
      502,
      `Bucket Supabase '${SUPABASE_BUCKET}' tidak bisa disiapkan: ${await detailOf(res)}`,
    );
  }
  bucketReady = true;
}

function objectUrl() {
  const bucket = encodeURIComponent(SUPABASE_BUCKET);
  const object = encodeURIComponent(SUPABASE_OBJECT);
  return `${SUPABASE_URL}/storage/v1/object/${bucket}/${object}`;
}

/* null berarti objek data belum ada (pemakaian pertama). */
async function readRemote() {
  // Bucket bisa belum ada pada deployment baru; siapkan sebelum membaca.
  await ensureBucket();
  const res = await supabaseRequest(objectUrl());
  const body = await res.text().catch(() => "");
  if (res.ok) return body;
  // Objek yang belum pernah disimpan dilaporkan Supabase Storage sebagai 400/404
  // dengan badan "Object not found"/NoSuchKey, bukan 404 tanpa badan.
  if (res.status === 404 || /NoSuchKey|Object not found|"not_found"/i.test(body)) return null;
  const reason = body.replace(/\s+/g, " ").trim().slice(0, 200) || `HTTP ${res.status}`;
  throw new HttpError(502, `Data Supabase tidak bisa dibaca: ${reason}`);
}

async function writeRemote(raw) {
  await ensureBucket();
  const res = await supabaseRequest(objectUrl(), {
    method: "POST",
    headers: supabaseHeaders({ "Content-Type": "application/json", "x-upsert": "true" }),
    body: raw,
  });
  if (!res.ok) {
    // Bucket bisa saja terhapus di luar aplikasi; siapkan ulang pada permintaan berikutnya.
    bucketReady = false;
    throw new HttpError(502, `Data Supabase tidak bisa disimpan: ${await detailOf(res)}`);
  }
}

/**
 * Memuat data terbaru. Pada backend berkas cukup sekali; pada backend Supabase
 * dibaca ulang tiap permintaan agar perubahan dari instans lain ikut terlihat.
 */
export async function openStore() {
  if (SUPABASE_ON) {
    const raw = await readRemote();
    if (raw) {
      cache = normalize(JSON.parse(raw));
    } else {
      cache = initialData();
      // Gagal menyimpan data awal tidak boleh membuat halaman tidak bisa dibuka.
      await persist().catch((error) =>
        console.warn("[lamankeungan] Data awal belum bisa disimpan:", error.message),
      );
    }
    await ensureAuthSeed();
    return cache;
  }
  if (cache) return cache;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    cache = normalize(readJson(DB_FILE));
  } else {
    cache = initialData();
    await persist().catch((error) =>
      console.warn("[lamankeungan] Data awal belum bisa disimpan:", error.message),
    );
  }
  await ensureAuthSeed();
  return cache;
}

function load() {
  if (!cache) throw new HttpError(503, "Data belum dimuat.");
  return cache;
}

async function persist() {
  if (SUPABASE_ON) {
    await writeRemote(JSON.stringify(cache));
    return;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 1));
    fs.renameSync(tmp, DB_FILE);
  } catch (error) {
    if (error && ["EROFS", "EACCES", "EPERM"].includes(error.code)) {
      throw new HttpError(
        503,
        "Server ini tidak bisa menulis berkas data (folder read-only). " +
          "Hubungkan integrasi Supabase agar SUPABASE_URL dan SUPABASE_SECRET_KEY terisi, " +
          "atau jalankan server di mesin dengan folder data yang bisa ditulis.",
      );
    }
    throw error;
  }
}

async function save() {
  await persist();
}

/* ------------------------------------------------------------------ helpers */

const text = (value, fallback = "") =>
  value === null || value === undefined ? fallback : String(value).trim();

/** Nominal rupiah: menerima angka, "1750000", atau "1.750.000". */
const money = (value) => {
  if (typeof value === "number") return Number.isFinite(value) ? Math.trunc(value) : 0;
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
};

function isoDate(value, fallback = null) {
  const raw = text(value).slice(0, 10);
  if (!raw) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) {
    throw new HttpError(400, "Format tanggal harus YYYY-MM-DD.");
  }
  return raw;
}

export function dbPath() {
  return DB_FILE;
}

export function storageInfo() {
  return STORAGE_MODE === "supabase"
    ? { mode: "supabase", target: `supabase:${SUPABASE_BUCKET}/${SUPABASE_OBJECT}` }
    : { mode: "file", target: DB_FILE };
}

/* ------------------------------------------------------------------- akun */

const USERNAME_RE = /^[a-zA-Z0-9._-]{3,32}$/;

function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    company: user.company || "",
    email: user.email || "",
    google: Boolean(user.google_id),
    maxProjects: Number(user.maxProjects) || 0,
    status: user.status === "pending" ? "pending" : "active",
    photo: user.photo || "",
    created_at: user.created_at,
  };
}

const PHOTO_MAX_CHARS = 400 * 1024;

/** Foto profil milik sendiri: data URL gambar atau berkas di /assets/. */
export async function updatePhoto(actor, photo) {
  const data = load();
  const user = data.users.find((u) => u.id === actor.id);
  if (!user) throw new HttpError(404, "Pengguna tidak ditemukan.");

  const value = String(photo ?? "").trim();
  if (!value) {
    user.photo = "";
    await save();
    return publicUser(user);
  }
  const isAsset = /^\/assets\/[A-Za-z0-9._-]+$/.test(value);
  const isData = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(value);
  if (!isAsset && !isData) {
    throw new HttpError(400, "Foto profil harus gambar PNG, JPEG, atau WebP.");
  }
  if (value.length > PHOTO_MAX_CHARS) {
    throw new HttpError(413, "Foto profil terlalu besar; pakai gambar di bawah 300 KB.");
  }
  user.photo = value;
  await save();
  return publicUser(user);
}

/** Rahasia penanda tangan cookie sesi; dibuat sekali dan ikut tersimpan. */
export function sessionSecret() {
  return load().secret;
}

export function userById(id) {
  return load().users.find((u) => u.id === Number(id)) || null;
}

export function isOwner(user) {
  return Boolean(user && user.role === "owner");
}

/** Mencocokkan username (tanpa beda huruf besar/kecil) dan password. */
export function findUser(username, password) {
  const data = load();
  const wanted = text(username).toLowerCase();
  const user = data.users.find((u) => u.username.toLowerCase() === wanted);
  if (!user) return null;
  return verifyPassword(password, user.pass) ? user : null;
}

export function currentAccount(user) {
  const data = load();
  const used = data.projects.filter((p) => p.owner_id === user.id).length;
  return {
    ...publicUser(user),
    projectsUsed: used,
    unlimited: user.role === "owner" || (Number(user.maxProjects) || 0) === 0,
  };
}

export function listUsers() {
  const data = load();
  return data.users
    .map((user) => ({
      ...publicUser(user),
      projects: data.projects.filter((p) => p.owner_id === user.id).length,
    }))
    /* Pendaftar baru tampil paling atas agar mudah disetujui. */
    .sort(
      (a, b) =>
        (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) ||
        a.username.localeCompare(b.username, "id", { sensitivity: "base" }),
    );
}

/**
 * Pendaftaran mandiri oleh pengunjung: akun dibuat dengan status "pending" dan
 * baru bisa dipakai setelah pemilik akun menyetujuinya.
 */
export async function registerUser(input = {}) {
  const data = load();
  const username = text(input.username);
  if (!USERNAME_RE.test(username)) {
    throw new HttpError(
      400,
      "Username 3–32 karakter dan hanya boleh huruf, angka, titik, garis bawah, atau strip.",
    );
  }
  if (data.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new HttpError(409, `Username '${username}' sudah dipakai.`);
  }
  const password = String(input.password ?? "");
  if (password.length < 6) throw new HttpError(400, "Password minimal 6 karakter.");
  const name = text(input.name) || username;
  const user = {
    id: data.next.users++,
    username,
    name,
    role: "member",
    company: text(input.company) || name,
    pass: hashPassword(password),
    maxProjects: 5,
    status: "pending",
    created_at: new Date().toISOString(),
  };
  data.users.push(user);
  await save();
  return publicUser(user);
}

/* ------------------------------------------------------- masuk dengan Google */

/** Foto profil dari Google berupa URL https; nilai lain diabaikan. */
function googlePhoto(value) {
  const url = text(value);
  return /^https:\/\/[^\s"'<>]+$/.test(url) && url.length <= 500 ? url : "";
}

function usernameFromEmail(email) {
  const local = text(email).split("@")[0].replace(/[^A-Za-z0-9._-]/g, "").slice(0, 28);
  return local.length >= 3 ? local : "pengguna";
}

function uniqueUsername(data, base) {
  const root = (base || "pengguna").slice(0, 28) || "pengguna";
  const taken = (name) =>
    data.users.some((u) => String(u.username).toLowerCase() === name.toLowerCase());
  let candidate = root;
  for (let n = 2; taken(candidate); n += 1) candidate = `${root}${n}`;
  return candidate;
}

/** Akun yang sudah terdaftar untuk identitas Google ini, atau null. */
function findGoogleUser(data, profile = {}) {
  const googleId = text(profile.sub);
  const email = text(profile.email).toLowerCase();
  if (!googleId) throw new HttpError(400, "Google tidak mengirim identitas akun.");

  const user =
    data.users.find((u) => u.google_id === googleId) ||
    (email ? data.users.find((u) => text(u.email).toLowerCase() === email) : null) ||
    null;
  if (user && user.google_id && user.google_id !== googleId) {
    throw new HttpError(409, `Email ${email} sudah terhubung ke akun Google lain.`);
  }
  return user;
}

/** Menautkan identitas Google ke akun lama yang emailnya sama. */
async function linkGoogleAccount(user, profile = {}) {
  const email = text(profile.email).toLowerCase();
  let changed = false;
  if (!user.google_id) {
    user.google_id = text(profile.sub);
    changed = true;
  }
  if (!user.email && email) {
    user.email = email;
    changed = true;
  }
  if (changed) await save();
}

/**
 * Masuk dengan Google hanya untuk akun yang sudah terdaftar; akun baru harus
 * lewat pendaftaran (signupWithGoogle) agar perusahaan dan persetujuannya jelas.
 */
export async function loginWithGoogle(profile = {}) {
  const data = load();
  const user = findGoogleUser(data, profile);
  if (!user) {
    throw new HttpError(404, "Akun Google ini belum terdaftar. Daftar dulu lewat halaman Daftar.");
  }
  await linkGoogleAccount(user, profile);
  return user;
}

/**
 * Pendaftaran dengan Google: satu identitas Google = satu akun. Akun baru
 * langsung aktif karena emailnya sudah diverifikasi Google, memakai nama
 * perusahaan dari formulir, lalu bisa dibatasi/dihapus pemilik seperti akun lain.
 */
export async function signupWithGoogle(profile = {}, { company = "" } = {}) {
  const data = load();
  const existing = findGoogleUser(data, profile);
  if (existing) {
    await linkGoogleAccount(existing, profile);
    return existing;
  }

  const email = text(profile.email).toLowerCase();
  if (!email) throw new HttpError(400, "Akun Google tidak mengirim alamat email.");
  const username = uniqueUsername(data, usernameFromEmail(email));
  const name = text(profile.name) || username;
  const account = {
    id: data.next.users++,
    username,
    name,
    role: "member",
    company: text(company).slice(0, 120) || name,
    email,
    google_id: text(profile.sub),
    /* Tanpa password: akun ini hanya masuk lewat Google. */
    pass: "",
    maxProjects: 5,
    status: "active",
    photo: googlePhoto(profile.picture),
    created_at: new Date().toISOString(),
  };
  data.users.push(account);
  await save();
  return account;
}

function cleanLimit(value) {
  const limit = Math.trunc(Number(value));
  return Number.isFinite(limit) && limit > 0 ? limit : 0;
}

export async function createUser(input = {}) {
  const data = load();
  const username = text(input.username);
  if (!USERNAME_RE.test(username)) {
    throw new HttpError(
      400,
      "Username 3–32 karakter dan hanya boleh huruf, angka, titik, garis bawah, atau strip.",
    );
  }
  if (data.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new HttpError(409, `Username '${username}' sudah dipakai.`);
  }
  const password = String(input.password ?? "");
  if (password.length < 6) throw new HttpError(400, "Password minimal 6 karakter.");
  const name = text(input.name) || username;
  const user = {
    id: data.next.users++,
    username,
    name,
    role: "member",
    company: text(input.company) || name,
    pass: hashPassword(password),
    maxProjects: cleanLimit(input.maxProjects ?? input.max_projects),
    /* Akun yang dibuat pemilik langsung aktif, tanpa perlu persetujuan. */
    status: "active",
    created_at: new Date().toISOString(),
  };
  data.users.push(user);
  await save();
  return { ...publicUser(user), projects: 0 };
}

export async function updateUser(id, input = {}) {
  const data = load();
  const user = data.users.find((u) => u.id === Number(id));
  if (!user) throw new HttpError(404, "Pengguna tidak ditemukan.");

  if (input.maxProjects !== undefined || input.max_projects !== undefined) {
    const limit = cleanLimit(input.maxProjects ?? input.max_projects);
    const used = data.projects.filter((p) => p.owner_id === user.id).length;
    if (limit > 0 && used > limit) {
      throw new HttpError(
        400,
        `Akun ini sudah punya ${used} proyek; naikkan batas minimal ${used} atau hapus proyeknya lebih dahulu.`,
      );
    }
    user.maxProjects = limit;
  }
  if (input.status !== undefined) {
    const status = text(input.status);
    if (status !== "active" && status !== "pending") {
      throw new HttpError(400, "Status akun harus 'active' atau 'pending'.");
    }
    if (user.role === "owner" && status !== "active") {
      throw new HttpError(400, "Akun pemilik tidak bisa ditangguhkan.");
    }
    user.status = status;
  }
  if (input.name !== undefined) user.name = text(input.name) || user.username;
  if (input.company !== undefined) user.company = text(input.company) || user.name;
  if (input.password !== undefined && String(input.password) !== "") {
    if (String(input.password).length < 6) {
      throw new HttpError(400, "Password minimal 6 karakter.");
    }
    user.pass = hashPassword(String(input.password));
  }
  await save();
  return { ...publicUser(user), projects: data.projects.filter((p) => p.owner_id === user.id).length };
}

export async function deleteUser(id) {
  const data = load();
  const index = data.users.findIndex((u) => u.id === Number(id));
  if (index < 0) throw new HttpError(404, "Pengguna tidak ditemukan.");
  const user = data.users[index];
  if (user.role === "owner") throw new HttpError(400, "Akun pemilik tidak bisa dihapus.");
  const projects = data.projects.filter((p) => p.owner_id === user.id).length;
  const cashflow = data.cashflow.filter((row) => row.owner_id === user.id).length;
  const assets = data.assets.filter((row) => row.owner_id === user.id).length;
  if (projects || cashflow || assets) {
    throw new HttpError(
      400,
      `Hapus dulu ${projects} proyek, ${cashflow} transaksi cashflow, dan ${assets} aset akun ini sebelum menghapus pengguna.`,
    );
  }
  data.users.splice(index, 1);
  await save();
  return publicUser(user);
}

/* ----------------------------------------------------------------- projects */

const ownsProject = (data, actor, projectId) =>
  data.projects.some((p) => p.id === Number(projectId) && p.owner_id === actor.id);

/* Batas proyek hanya berlaku untuk akun biasa; 0 berarti tanpa batas. */
function assertProjectSlot(actor, data) {
  if (isOwner(actor)) return;
  const limit = Number(actor.maxProjects) || 0;
  if (!limit) return;
  const used = data.projects.filter((p) => p.owner_id === actor.id).length;
  if (used >= limit) {
    throw new HttpError(
      403,
      `Batas ${limit} proyek untuk akun '${actor.username}' sudah tercapai. ` +
        "Hapus proyek lama atau minta pemilik akun menaikkan batasnya.",
    );
  }
}

export function readAll(actor) {
  const data = load();
  const mine = data.projects.filter((p) => p.owner_id === actor.id);
  const ids = new Set(mine.map((p) => p.id));
  return {
    projects: mine,
    categories: [...data.categories],
    transactions: data.transactions.filter((t) => ids.has(t.project_id)),
    cashflow: data.cashflow.filter((row) => row.owner_id === actor.id),
    assets: data.assets.filter((row) => row.owner_id === actor.id),
    account: currentAccount(actor),
    storage: { mode: STORAGE_MODE, target: storageInfo().target, dataDir: DATA_DIR },
  };
}

export async function createProject(actor, input = {}) {
  const data = load();
  const code = text(input.code).toUpperCase();
  const name = text(input.name);
  if (!code || !name) throw new HttpError(400, "Kode dan nama proyek wajib diisi.");
  assertProjectSlot(actor, data);
  if (data.projects.some((p) => p.owner_id === actor.id && p.code.toUpperCase() === code)) {
    throw new HttpError(409, `Kode proyek '${code}' sudah dipakai.`);
  }
  const startDate = isoDate(input.start_date);
  const endDate = isoDate(input.end_date);
  if (startDate && endDate && endDate < startDate) {
    throw new HttpError(400, "Tanggal selesai tidak boleh sebelum tanggal mulai.");
  }
  const status = STATUSES.includes(text(input.status)) ? text(input.status) : "Berjalan";
  const project = {
    id: data.next.projects++,
    owner_id: actor.id,
    code,
    name,
    client: text(input.client),
    location: text(input.location),
    budget: money(input.budget),
    start_date: startDate,
    end_date: endDate,
    status,
    note: text(input.note),
    created_at: new Date().toISOString(),
  };
  data.projects.push(project);
  await save();
  return project;
}

export async function updateProject(actor, id, input = {}) {
  const data = load();
  const project = data.projects.find((p) => p.id === Number(id) && p.owner_id === actor.id);
  if (!project) throw new HttpError(404, "Proyek tidak ditemukan.");

  const code = text(input.code ?? project.code).toUpperCase();
  const name = text(input.name ?? project.name);
  if (!code || !name) throw new HttpError(400, "Kode dan nama proyek wajib diisi.");
  if (
    data.projects.some(
      (p) => p.id !== project.id && p.owner_id === actor.id && p.code.toUpperCase() === code,
    )
  ) {
    throw new HttpError(409, `Kode proyek '${code}' sudah dipakai.`);
  }
  const startDate = isoDate(input.start_date ?? project.start_date, null);
  const endDate = isoDate(input.end_date ?? project.end_date, null);
  if (startDate && endDate && endDate < startDate) {
    throw new HttpError(400, "Tanggal selesai tidak boleh sebelum tanggal mulai.");
  }

  Object.assign(project, {
    code,
    name,
    client: text(input.client, project.client),
    location: text(input.location, project.location),
    budget: input.budget === undefined ? project.budget : money(input.budget),
    start_date: startDate,
    end_date: endDate,
    status: STATUSES.includes(text(input.status)) ? text(input.status) : project.status,
    note: text(input.note, project.note),
  });
  await save();
  return project;
}

export async function deleteProject(actor, id) {
  const data = load();
  const index = data.projects.findIndex((p) => p.id === Number(id) && p.owner_id === actor.id);
  if (index < 0) throw new HttpError(404, "Proyek tidak ditemukan.");
  const [removed] = data.projects.splice(index, 1);
  const before = data.transactions.length;
  data.transactions = data.transactions.filter((t) => t.project_id !== removed.id);
  await save();
  return { removed, deletedTransactions: before - data.transactions.length };
}

/* --------------------------------------------------------------- categories */

export async function createCategory(input = {}) {
  const data = load();
  const name = text(input.name);
  if (!name) throw new HttpError(400, "Nama kategori wajib diisi.");
  if (data.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
    throw new HttpError(409, `Kategori '${name}' sudah ada.`);
  }
  const category = {
    id: data.next.categories++,
    name,
    grp: GROUPS.includes(text(input.grp)) ? text(input.grp) : "Operasional",
    kind: KINDS.includes(text(input.kind)) ? text(input.kind) : "pengeluaran",
    color: /^#[0-9a-fA-F]{6}$/.test(text(input.color)) ? text(input.color).toUpperCase() : "#2A3565",
    sort: data.categories.reduce((max, c) => Math.max(max, Number(c.sort) || 0), 0) + 1,
  };
  data.categories.push(category);
  await save();
  return category;
}

export async function updateCategory(id, input = {}) {
  const data = load();
  const category = data.categories.find((c) => c.id === Number(id));
  if (!category) throw new HttpError(404, "Kategori tidak ditemukan.");
  const name = text(input.name ?? category.name);
  if (!name) throw new HttpError(400, "Nama kategori wajib diisi.");
  if (data.categories.some((c) => c.id !== category.id && c.name.toLowerCase() === name.toLowerCase())) {
    throw new HttpError(409, `Kategori '${name}' sudah ada.`);
  }
  const kind = KINDS.includes(text(input.kind)) ? text(input.kind) : category.kind;
  const used = data.transactions.some((t) => t.category_id === category.id);
  if (used && kind !== category.kind) {
    throw new HttpError(
      400,
      `Kategori '${category.name}' sudah dipakai transaksi; jenisnya tidak bisa diubah.`,
    );
  }
  Object.assign(category, {
    name,
    grp: GROUPS.includes(text(input.grp)) ? text(input.grp) : category.grp,
    kind,
    color: /^#[0-9a-fA-F]{6}$/.test(text(input.color)) ? text(input.color).toUpperCase() : category.color,
  });
  await save();
  return category;
}

export async function deleteCategory(id) {
  const data = load();
  const index = data.categories.findIndex((c) => c.id === Number(id));
  if (index < 0) throw new HttpError(404, "Kategori tidak ditemukan.");
  const used = data.transactions.filter((t) => t.category_id === Number(id)).length;
  if (used) {
    throw new HttpError(
      400,
      `Kategori ini dipakai oleh ${used} transaksi. Pindahkan transaksi tersebut ke kategori lain sebelum menghapus.`,
    );
  }
  const [removed] = data.categories.splice(index, 1);
  await save();
  return removed;
}

/* ------------------------------------------------------------- transactions */

export async function createTransaction(actor, input = {}) {
  const data = load();
  const projectId = Number(input.project_id);
  const categoryId = Number(input.category_id);
  const project = data.projects.find((p) => p.id === projectId && p.owner_id === actor.id);
  if (!project) throw new HttpError(400, "Pilih proyek transaksi.");
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) throw new HttpError(400, "Pilih kategori transaksi.");

  const amount = money(input.amount);
  if (amount <= 0) throw new HttpError(400, "Nominal harus lebih besar dari nol.");
  const kind = KINDS.includes(text(input.kind)) ? text(input.kind) : category.kind;
  if (kind !== category.kind) {
    throw new HttpError(400, `Kategori '${category.name}' bukan kategori ${kind}.`);
  }
  const date = isoDate(input.date, new Date().toISOString().slice(0, 10));
  const transaction = {
    id: data.next.transactions++,
    project_id: projectId,
    category_id: categoryId,
    date,
    description: text(input.description) || category.name,
    amount,
    kind,
    ref: text(input.ref),
    created_at: new Date().toISOString(),
  };
  data.transactions.push(transaction);
  await save();
  return transaction;
}

export async function updateTransaction(actor, id, input = {}) {
  const data = load();
  const transaction = data.transactions.find((t) => t.id === Number(id));
  if (!transaction || !ownsProject(data, actor, transaction.project_id)) {
    throw new HttpError(404, "Transaksi tidak ditemukan.");
  }

  const projectId = input.project_id === undefined ? transaction.project_id : Number(input.project_id);
  const categoryId = input.category_id === undefined ? transaction.category_id : Number(input.category_id);
  if (!ownsProject(data, actor, projectId)) throw new HttpError(400, "Pilih proyek transaksi.");
  const category = data.categories.find((c) => c.id === categoryId);
  if (!category) throw new HttpError(400, "Pilih kategori transaksi.");
  const amount = input.amount === undefined ? transaction.amount : money(input.amount);
  if (amount <= 0) throw new HttpError(400, "Nominal harus lebih besar dari nol.");
  const kind = KINDS.includes(text(input.kind)) ? text(input.kind) : category.kind;
  if (kind !== category.kind) {
    throw new HttpError(400, `Kategori '${category.name}' bukan kategori ${kind}.`);
  }

  Object.assign(transaction, {
    project_id: projectId,
    category_id: categoryId,
    date: isoDate(input.date ?? transaction.date, transaction.date),
    description: input.description === undefined ? transaction.description : text(input.description) || category.name,
    amount,
    kind,
    ref: input.ref === undefined ? transaction.ref : text(input.ref),
  });
  await save();
  return transaction;
}

export async function deleteTransaction(actor, id) {
  const data = load();
  const index = data.transactions.findIndex(
    (t) => t.id === Number(id) && ownsProject(data, actor, t.project_id),
  );
  if (index < 0) throw new HttpError(404, "Transaksi tidak ditemukan.");
  const [removed] = data.transactions.splice(index, 1);
  await save();
  return removed;
}

/* ------------------------------------------------------ cashflow perusahaan */

/** Arus kas internal perusahaan: terpisah dari transaksi proyek. */
export const CASHFLOW_KINDS = ["masuk", "keluar"];

export const CASHFLOW_CATEGORIES = [
  "Pendapatan jasa",
  "Termin proyek",
  "Gaji & tunjangan",
  "Operasional kantor",
  "Pajak & retribusi",
  "Pembelian aset",
  "Pinjaman & cicilan",
  "Setoran modal",
  "Lainnya",
];

const cashflowCategory = (value) => text(value).slice(0, 60) || "Lainnya";

function cashflowKind(value) {
  const kind = text(value).toLowerCase();
  if (!CASHFLOW_KINDS.includes(kind)) {
    throw new HttpError(400, "Jenis cashflow harus 'masuk' (cash in) atau 'keluar' (cash out).");
  }
  return kind;
}

export async function createCashflow(actor, input = {}) {
  const data = load();
  const kind = cashflowKind(input.kind);
  const amount = money(input.amount);
  if (amount <= 0) throw new HttpError(400, "Nominal harus lebih besar dari nol.");
  const category = cashflowCategory(input.category);
  const record = {
    id: data.next.cashflow++,
    owner_id: actor.id,
    date: isoDate(input.date, new Date().toISOString().slice(0, 10)),
    kind,
    category,
    description: text(input.description) || category,
    amount,
    ref: text(input.ref),
    created_at: new Date().toISOString(),
  };
  data.cashflow.push(record);
  await save();
  return record;
}

export async function updateCashflow(actor, id, input = {}) {
  const data = load();
  const record = data.cashflow.find((row) => row.id === Number(id) && row.owner_id === actor.id);
  if (!record) throw new HttpError(404, "Transaksi cashflow tidak ditemukan.");
  const amount = input.amount === undefined ? record.amount : money(input.amount);
  if (amount <= 0) throw new HttpError(400, "Nominal harus lebih besar dari nol.");
  const category = input.category === undefined ? record.category : cashflowCategory(input.category);

  Object.assign(record, {
    date: isoDate(input.date ?? record.date, record.date),
    kind: input.kind === undefined ? record.kind : cashflowKind(input.kind),
    category,
    description: input.description === undefined ? record.description : text(input.description) || category,
    amount,
    ref: input.ref === undefined ? record.ref : text(input.ref),
  });
  await save();
  return record;
}

export async function deleteCashflow(actor, id) {
  const data = load();
  const index = data.cashflow.findIndex((row) => row.id === Number(id) && row.owner_id === actor.id);
  if (index < 0) throw new HttpError(404, "Transaksi cashflow tidak ditemukan.");
  const [removed] = data.cashflow.splice(index, 1);
  await save();
  return removed;
}

/* ------------------------------------------------------------ aset perusahaan */

/**
 * Aset tetap perusahaan, terpisah dari kas proyek. Penyusutan tidak disimpan:
 * aplikasi menghitungnya dengan metode garis lurus dari nilai perolehan dan
 * umur ekonomis, sehingga nilai buku selalu ikut tanggal hari ini.
 */
export const ASSET_CATEGORIES = [
  "Tanah & bangunan",
  "Kendaraan",
  "Peralatan & mesin",
  "Inventaris kantor",
  "Komputer & elektronik",
  "Lainnya",
];

export const ASSET_STATUSES = ["Aktif", "Rusak", "Dijual", "Dilepas"];

const assetCategory = (value) => text(value).slice(0, 60) || "Lainnya";

function assetStatus(value, fallback = "Aktif") {
  const status = text(value);
  return ASSET_STATUSES.includes(status) ? status : fallback;
}

/** Umur ekonomis dalam bulan; 0 berarti tidak disusutkan (mis. tanah). */
function assetLife(value) {
  const months = Math.trunc(Number(value));
  if (!Number.isFinite(months) || months < 0 || months > 600) {
    throw new HttpError(400, "Umur ekonomis harus 0–600 bulan (0 = tidak disusutkan).");
  }
  return months;
}

function assetCost(value) {
  const cost = money(value);
  if (cost <= 0) throw new HttpError(400, "Nilai perolehan harus lebih besar dari nol.");
  return cost;
}

export async function createAsset(actor, input = {}) {
  const data = load();
  const name = text(input.name);
  if (!name) throw new HttpError(400, "Nama aset wajib diisi.");
  const record = {
    id: data.next.assets++,
    owner_id: actor.id,
    code: text(input.code).toUpperCase().slice(0, 24),
    name,
    category: assetCategory(input.category),
    location: text(input.location),
    acquired_date: isoDate(input.acquired_date, new Date().toISOString().slice(0, 10)),
    cost: assetCost(input.cost),
    life_months: assetLife(input.life_months ?? 0),
    status: assetStatus(input.status),
    note: text(input.note),
    created_at: new Date().toISOString(),
  };
  data.assets.push(record);
  await save();
  return record;
}

export async function updateAsset(actor, id, input = {}) {
  const data = load();
  const record = data.assets.find((row) => row.id === Number(id) && row.owner_id === actor.id);
  if (!record) throw new HttpError(404, "Aset tidak ditemukan.");
  const name = input.name === undefined ? record.name : text(input.name);
  if (!name) throw new HttpError(400, "Nama aset wajib diisi.");

  Object.assign(record, {
    code: input.code === undefined ? record.code : text(input.code).toUpperCase().slice(0, 24),
    name,
    category: input.category === undefined ? record.category : assetCategory(input.category),
    location: input.location === undefined ? record.location : text(input.location),
    acquired_date: isoDate(input.acquired_date ?? record.acquired_date, record.acquired_date),
    cost: input.cost === undefined ? record.cost : assetCost(input.cost),
    life_months: input.life_months === undefined ? record.life_months : assetLife(input.life_months),
    status: input.status === undefined ? record.status : assetStatus(input.status, record.status),
    note: input.note === undefined ? record.note : text(input.note),
  });
  await save();
  return record;
}

export async function deleteAsset(actor, id) {
  const data = load();
  const index = data.assets.findIndex((row) => row.id === Number(id) && row.owner_id === actor.id);
  if (index < 0) throw new HttpError(404, "Aset tidak ditemukan.");
  const [removed] = data.assets.splice(index, 1);
  await save();
  return removed;
}
