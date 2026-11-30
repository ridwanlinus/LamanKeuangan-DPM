/**
 * Penyimpanan LamanKeuangan versi web: satu berkas JSON, tanpa dependensi.
 *
 * Skema data sama dengan aplikasi desktop (projects, categories, transactions),
 * sehingga data dari SQLite bisa dipindahkan apa adanya lewat data/seed.json.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.dirname(HERE);

export const DATA_DIR = process.env.LK_DATA_DIR
  ? path.resolve(process.env.LK_DATA_DIR)
  : path.join(WEB_DIR, "data");

const DB_FILE = path.join(DATA_DIR, "lamankeungan.json");
const SEED_FILE = path.join(DATA_DIR, "seed.json");

/*
 * Dua backend penyimpanan:
 * - "file"  : satu berkas JSON di DATA_DIR (pemakaian lokal, seperti sebelumnya).
 * - "redis" : Vercel KV / Upstash lewat REST, karena filesystem serverless
 *             (Vercel) read-only dan memorinya tidak bertahan antar-instans.
 * Backend dipilih dari variabel lingkungan yang dipasang Vercel KV.
 */
const REDIS_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const REDIS_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const REDIS_KEY = process.env.LK_REDIS_KEY || "lamankeungan:data";
export const STORAGE_MODE = REDIS_URL && REDIS_TOKEN ? "redis" : "file";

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
    next: {
      projects: 1,
      categories: DEFAULT_CATEGORIES.length + 1,
      transactions: 1,
      cashflow: 1,
    },
  };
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
  };
  const max = (list) => list.reduce((value, row) => Math.max(value, Number(row.id) || 0), 0);
  out.next = {
    projects: Math.max(Number(data?.next?.projects) || 0, max(out.projects) + 1),
    categories: Math.max(Number(data?.next?.categories) || 0, max(out.categories) + 1),
    transactions: Math.max(Number(data?.next?.transactions) || 0, max(out.transactions) + 1),
    cashflow: Math.max(Number(data?.next?.cashflow) || 0, max(out.cashflow) + 1),
  };
  return out;
}

let cache = null;

function initialData() {
  return fs.existsSync(SEED_FILE) ? normalize(readJson(SEED_FILE)) : defaultData();
}

/* Satu perintah Redis lewat REST (Vercel KV / Upstash), tanpa dependensi. */
async function redisCommand(command) {
  let res;
  try {
    res = await fetch(REDIS_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${REDIS_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(command),
    });
  } catch (error) {
    throw new HttpError(503, `Penyimpanan daring tidak bisa dihubungi: ${error.message}`);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) {
    throw new HttpError(502, `Penyimpanan daring menolak permintaan: ${body?.error || res.status}`);
  }
  return body.result ?? null;
}

/**
 * Memuat data terbaru. Pada backend berkas cukup sekali; pada backend Redis
 * dibaca ulang tiap permintaan agar perubahan dari instans lain ikut terlihat.
 */
export async function openStore() {
  if (REDIS_URL && REDIS_TOKEN) {
    const raw = await redisCommand(["GET", REDIS_KEY]);
    if (raw) {
      cache = normalize(JSON.parse(raw));
    } else {
      cache = initialData();
      // Gagal menyimpan data awal tidak boleh membuat halaman tidak bisa dibuka.
      await persist().catch((error) =>
        console.warn("[lamankeungan] Data awal belum bisa disimpan:", error.message),
      );
    }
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
  return cache;
}

function load() {
  if (!cache) throw new HttpError(503, "Data belum dimuat.");
  return cache;
}

async function persist() {
  if (REDIS_URL && REDIS_TOKEN) {
    await redisCommand(["SET", REDIS_KEY, JSON.stringify(cache)]);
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
          "Pasang Vercel KV/Upstash lalu set KV_REST_API_URL dan KV_REST_API_TOKEN, " +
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
  return STORAGE_MODE === "redis"
    ? { mode: "redis", target: REDIS_KEY }
    : { mode: "file", target: DB_FILE };
}

export function readAll() {
  const data = load();
  return {
    projects: [...data.projects],
    categories: [...data.categories],
    transactions: [...data.transactions],
    cashflow: [...data.cashflow],
    storage: { file: DB_FILE, dataDir: DATA_DIR },
  };
}

/* ----------------------------------------------------------------- projects */

export async function createProject(input = {}) {
  const data = load();
  const code = text(input.code).toUpperCase();
  const name = text(input.name);
  if (!code || !name) throw new HttpError(400, "Kode dan nama proyek wajib diisi.");
  if (data.projects.some((p) => p.code.toUpperCase() === code)) {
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

export async function updateProject(id, input = {}) {
  const data = load();
  const project = data.projects.find((p) => p.id === Number(id));
  if (!project) throw new HttpError(404, "Proyek tidak ditemukan.");

  const code = text(input.code ?? project.code).toUpperCase();
  const name = text(input.name ?? project.name);
  if (!code || !name) throw new HttpError(400, "Kode dan nama proyek wajib diisi.");
  if (data.projects.some((p) => p.id !== project.id && p.code.toUpperCase() === code)) {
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

export async function deleteProject(id) {
  const data = load();
  const index = data.projects.findIndex((p) => p.id === Number(id));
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

export async function createTransaction(input = {}) {
  const data = load();
  const projectId = Number(input.project_id);
  const categoryId = Number(input.category_id);
  const project = data.projects.find((p) => p.id === projectId);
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

export async function updateTransaction(id, input = {}) {
  const data = load();
  const transaction = data.transactions.find((t) => t.id === Number(id));
  if (!transaction) throw new HttpError(404, "Transaksi tidak ditemukan.");

  const projectId = input.project_id === undefined ? transaction.project_id : Number(input.project_id);
  const categoryId = input.category_id === undefined ? transaction.category_id : Number(input.category_id);
  if (!data.projects.some((p) => p.id === projectId)) throw new HttpError(400, "Pilih proyek transaksi.");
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

export async function deleteTransaction(id) {
  const data = load();
  const index = data.transactions.findIndex((t) => t.id === Number(id));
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

export async function createCashflow(input = {}) {
  const data = load();
  const kind = cashflowKind(input.kind);
  const amount = money(input.amount);
  if (amount <= 0) throw new HttpError(400, "Nominal harus lebih besar dari nol.");
  const category = cashflowCategory(input.category);
  const record = {
    id: data.next.cashflow++,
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

export async function updateCashflow(id, input = {}) {
  const data = load();
  const record = data.cashflow.find((row) => row.id === Number(id));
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

export async function deleteCashflow(id) {
  const data = load();
  const index = data.cashflow.findIndex((row) => row.id === Number(id));
  if (index < 0) throw new HttpError(404, "Transaksi cashflow tidak ditemukan.");
  const [removed] = data.cashflow.splice(index, 1);
  await save();
  return removed;
}
