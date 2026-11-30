/* LamanKeuangan Web — antarmuka ERP keuangan proyek PT. Diande Putra Mandiri */

/* ------------------------------------------------------------- format angka */

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const MONTHS_FULL_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const RP = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
const PALETTE = ["#2A3565", "#EF7424", "#1F8A70", "#3C8DBC", "#6C5CE7", "#B56137"];
const GROUP_ORDER = { Operasional: 0, Investasi: 1, Pendanaan: 2 };

const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayIso = () => ymd(new Date());

function rp(value, prefix = true) {
  const n = Number(value) || 0;
  return `${n < 0 ? "-" : ""}${prefix ? "Rp " : ""}${RP.format(Math.abs(n))}`;
}

function shortRp(value) {
  const n = Number(value) || 0;
  const sign = n < 0 ? "-" : "";
  const v = Math.abs(n);
  const dec = (x) => (x < 10 ? x.toFixed(1).replace(".", ",") : String(Math.round(x)));
  if (v >= 1_000_000_000) return `${sign}${dec(v / 1_000_000_000)} M`;
  if (v >= 1_000_000) return `${sign}${dec(v / 1_000_000)} jt`;
  if (v >= 1_000) return `${sign}${dec(v / 1_000)} rb`;
  return `${sign}${v.toFixed(0)}`;
}

function pct(part, whole) {
  const p = Number(part) || 0;
  const w = Number(whole) || 0;
  if (w <= 0) return "—";
  return `${(p / w * 100).toFixed(1).replace(".", ",")}%`;
}

function parseIso(value) {
  const d = new Date(`${String(value || "").slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function fmtDate(value) {
  const d = parseIso(value);
  if (!d) return "—";
  return `${pad(d.getDate())} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()}`;
}

function monthLabel(ym) {
  const [y, m] = String(ym || "").split("-");
  if (!y || !m) return ym;
  return `${MONTHS_ID[Number(m) - 1]} ${y.slice(2)}`;
}

function monthRangeLabel(start, end) {
  const a = parseIso(start);
  const b = parseIso(end);
  if (!a || !b) return "—";
  if (a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth()) {
    return `${MONTHS_ID[a.getMonth()]} ${a.getFullYear()}`;
  }
  if (a.getFullYear() === b.getFullYear()) {
    return `${MONTHS_ID[a.getMonth()]} – ${MONTHS_ID[b.getMonth()]} ${a.getFullYear()}`;
  }
  return `${MONTHS_ID[a.getMonth()]} ${a.getFullYear()} – ${MONTHS_ID[b.getMonth()]} ${b.getFullYear()}`;
}

function periodLabel(period) {
  const today = new Date();
  if (period === "bulan") return `${MONTHS_FULL_ID[today.getMonth()]} ${today.getFullYear()}`;
  if (period === "tahun") return `Tahun ${today.getFullYear()}`;
  if (period === "6bulan") return "6 bulan terakhir";
  return "Semua periode";
}

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const num = (value) => RP.format(Number(value) || 0);
const money = (value) => Number(String(value ?? "").replace(/[^\d]/g, "")) || 0;
const slug = (value) => String(value || "").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "");

/* --------------------------------------------------------------------- data */

let db = { projects: [], categories: [], transactions: [], cashflow: [], assets: [] };
/* Akun yang sedang masuk, dari GET /api/me. */
let me = null;
const state = { users: [] };

const ui = {
  view: "overview",
  period: "all",
  projectId: null,
  ledger: { projectId: null, categoryId: "", kind: "", period: "all", search: "", selected: null },
  projectSelected: null,
  categorySelected: null,
  cashflow: { kind: "", period: "all", search: "", selected: null, chart: 0 },
  assets: { category: "", status: "", search: "", selected: null },
};

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) {
    location.replace("/login");
    throw new Error("Sesi Anda berakhir. Silakan masuk kembali.");
  }
  if (!res.ok) {
    let message = "Permintaan gagal diproses.";
    try {
      const payload = await res.json();
      if (payload?.error) message = payload.error;
    } catch {
      /* biarkan pesan bawaan */
    }
    throw new Error(message);
  }
  return res.json();
}

async function reload() {
  db = await api("/data");
  render();
}

/* ---------------------------------------------------------------- perhitungan */

function periodBounds(period) {
  const today = new Date();
  if (period === "bulan") {
    return [ymd(new Date(today.getFullYear(), today.getMonth(), 1)), ymd(today)];
  }
  if (period === "6bulan") {
    return [ymd(new Date(today.getFullYear(), today.getMonth() - 5, 1)), ymd(today)];
  }
  if (period === "tahun") {
    return [ymd(new Date(today.getFullYear(), 0, 1)), ymd(new Date(today.getFullYear(), 11, 31))];
  }
  return null;
}

function inPeriod(date, period) {
  const bounds = periodBounds(period);
  if (!bounds) return true;
  const value = String(date || "");
  return value >= bounds[0] && value <= bounds[1];
}

const projectById = (id) => db.projects.find((p) => p.id === Number(id)) || null;
const categoryById = (id) => db.categories.find((c) => c.id === Number(id)) || null;

function projectTotals(projectId, period = "all") {
  let masuk = 0;
  let keluar = 0;
  let count = 0;
  let first = null;
  let last = null;
  for (const t of db.transactions) {
    if (t.project_id !== Number(projectId)) continue;
    if (!inPeriod(t.date, period)) continue;
    count += 1;
    if (t.kind === "pemasukan") masuk += t.amount;
    else keluar += t.amount;
    if (!first || t.date < first) first = t.date;
    if (!last || t.date > last) last = t.date;
  }
  return { masuk, keluar, net: masuk - keluar, count, first_date: first, last_date: last };
}

function allProjectsSummary(period = "all") {
  return [...db.projects]
    .sort((a, b) => a.name.localeCompare(b.name, "id", { sensitivity: "base" }))
    .map((p) => {
      const totals = projectTotals(p.id, period);
      const budget = Number(p.budget) || 0;
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        status: p.status,
        client: p.client || "",
        budget,
        sisa: budget ? budget - totals.keluar : null,
        serapan: budget ? totals.keluar / budget : null,
        ...totals,
      };
    });
}

function grandTotals(period = "all") {
  const rows = allProjectsSummary(period);
  const masuk = rows.reduce((sum, p) => sum + p.masuk, 0);
  const keluar = rows.reduce((sum, p) => sum + p.keluar, 0);
  return {
    masuk,
    keluar,
    net: masuk - keluar,
    count: rows.reduce((sum, p) => sum + p.count, 0),
    projects: rows.length,
    budget: rows.reduce((sum, p) => sum + p.budget, 0),
    active: rows.filter((p) => p.status === "Berjalan").length,
    done: rows.filter((p) => p.status === "Selesai").length,
    rows,
  };
}

function categoryBreakdown(projectId = null, period = "all", kind = "pengeluaran") {
  const groups = new Map();
  for (const t of db.transactions) {
    if (projectId && t.project_id !== Number(projectId)) continue;
    if (!inPeriod(t.date, period)) continue;
    if (kind && t.kind !== kind) continue;
    const category = categoryById(t.category_id);
    if (!category) continue;
    const entry = groups.get(category.id) || {
      id: category.id,
      name: category.name,
      grp: category.grp,
      kind: category.kind,
      color: category.color,
      n: 0,
      total: 0,
    };
    entry.n += 1;
    entry.total += t.amount;
    groups.set(category.id, entry);
  }
  const rows = [...groups.values()].sort((a, b) => b.total - a.total);
  const total = rows.reduce((sum, r) => sum + (r.kind === "pengeluaran" ? r.total : 0), 0);
  for (const row of rows) {
    row.share = total && row.kind === "pengeluaran" ? row.total / total : 0;
  }
  return rows;
}

function groupBreakdown(projectId = null, period = "all") {
  const rows = new Map();
  for (const t of db.transactions) {
    if (projectId && t.project_id !== Number(projectId)) continue;
    if (!inPeriod(t.date, period)) continue;
    const category = categoryById(t.category_id);
    if (!category) continue;
    const entry = rows.get(category.grp) || { grp: category.grp, masuk: 0, keluar: 0, n: 0 };
    if (t.kind === "pemasukan") entry.masuk += t.amount;
    else entry.keluar += t.amount;
    entry.n += 1;
    rows.set(category.grp, entry);
  }
  return [...rows.values()];
}

function shiftMonth(ym, delta) {
  const [y, m] = String(ym).split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${pad((index % 12) + 1)}`;
}

function monthlySeries(projectId = null, period = "all", start = null, end = null) {
  const data = new Map();
  for (const t of db.transactions) {
    if (projectId && t.project_id !== Number(projectId)) continue;
    if (!inPeriod(t.date, period)) continue;
    const month = String(t.date || "").slice(0, 7);
    if (!month) continue;
    const entry = data.get(month) || { month, masuk: 0, keluar: 0 };
    if (t.kind === "pemasukan") entry.masuk += t.amount;
    else entry.keluar += t.amount;
    data.set(month, entry);
  }
  if (!data.size) return [];
  const latest = [...data.keys()].sort().at(-1);
  const [lo, hi] = start && end ? [String(start).slice(0, 7), String(end).slice(0, 7)] : [shiftMonth(latest, -11), latest];
  if (hi < lo) return [];
  const out = [];
  let cursor = lo;
  while (cursor <= hi && out.length < 36) {
    out.push(data.get(cursor) || { month: cursor, masuk: 0, keluar: 0 });
    cursor = shiftMonth(cursor, 1);
  }
  return out;
}

function filterTransactions({ projectId = null, categoryId = null, kind = null, period = "all", search = "", limit = null } = {}) {
  const needle = String(search || "").trim().toLowerCase();
  let rows = db.transactions.filter((t) => {
    if (projectId && t.project_id !== Number(projectId)) return false;
    if (categoryId && t.category_id !== Number(categoryId)) return false;
    if (kind && t.kind !== kind) return false;
    if (!inPeriod(t.date, period)) return false;
    if (!needle) return true;
    const category = categoryById(t.category_id);
    const project = projectById(t.project_id);
    return [t.description, t.ref, category?.name, project?.name]
      .some((value) => String(value || "").toLowerCase().includes(needle));
  });
  rows = rows
    .map((t) => {
      const category = categoryById(t.category_id);
      const project = projectById(t.project_id);
      return {
        ...t,
        category: category?.name || "—",
        color: category?.color || "#2A3565",
        grp: category?.grp || "—",
        project: project?.name || "—",
        project_code: project?.code || "",
      };
    })
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
  return limit ? rows.slice(0, limit) : rows;
}

/* ------------------------------------------------------ cashflow perusahaan */

const CASHFLOW_CATEGORIES = [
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

const cashflowKindLabel = (kind) => (kind === "masuk" ? "Cash In" : "Cash Out");

function cashflowRows() {
  const needle = String(ui.cashflow.search || "").trim().toLowerCase();
  return [...(db.cashflow || [])]
    .filter((row) => {
      if (ui.cashflow.kind && row.kind !== ui.cashflow.kind) return false;
      if (!inPeriod(row.date, ui.cashflow.period)) return false;
      if (!needle) return true;
      return [row.category, row.description, row.ref]
        .some((value) => String(value || "").toLowerCase().includes(needle));
    })
    .sort((a, b) => (a.date === b.date ? b.id - a.id : a.date < b.date ? 1 : -1));
}

function cashflowTotals(period = "all") {
  let masuk = 0;
  let keluar = 0;
  let count = 0;
  let first = null;
  let last = null;
  for (const row of db.cashflow || []) {
    if (!inPeriod(row.date, period)) continue;
    count += 1;
    if (row.kind === "masuk") masuk += row.amount;
    else keluar += row.amount;
    if (!first || row.date < first) first = row.date;
    if (!last || row.date > last) last = row.date;
  }
  return { masuk, keluar, net: masuk - keluar, count, first_date: first, last_date: last };
}

function cashflowMonthly(period = "all") {
  const data = new Map();
  for (const row of db.cashflow || []) {
    if (!inPeriod(row.date, period)) continue;
    const month = String(row.date || "").slice(0, 7);
    if (!month) continue;
    const entry = data.get(month) || { month, masuk: 0, keluar: 0 };
    if (row.kind === "masuk") entry.masuk += row.amount;
    else entry.keluar += row.amount;
    data.set(month, entry);
  }
  if (!data.size) return [];
  const latest = [...data.keys()].sort().at(-1);
  const out = [];
  let cursor = shiftMonth(latest, -11);
  while (cursor <= latest && out.length < 12) {
    out.push(data.get(cursor) || { month: cursor, masuk: 0, keluar: 0 });
    cursor = shiftMonth(cursor, 1);
  }
  return out;
}

function cashflowCategoryBreakdown(kind, period = "all") {
  const groups = new Map();
  for (const row of db.cashflow || []) {
    if (row.kind !== kind) continue;
    if (!inPeriod(row.date, period)) continue;
    const name = row.category || "Lainnya";
    const entry = groups.get(name) || { name, value: 0, n: 0 };
    entry.value += row.amount;
    entry.n += 1;
    groups.set(name, entry);
  }
  return [...groups.values()]
    .sort((a, b) => b.value - a.value)
    .map((row, index) => ({ ...row, color: PALETTE[index % PALETTE.length] }));
}

function cashflowRowsHtml() {
  const rows = cashflowRows();
  if (!rows.length) {
    return `<tr><td colspan="6"><p class="empty">Belum ada transaksi cashflow yang cocok. Catat cash in atau cash out lewat tombol + Transaksi.</p></td></tr>`;
  }
  return rows
    .map(
      (row) => `<tr class="clickable${ui.cashflow.selected === row.id ? " selected" : ""}" data-action="select-cashflow" data-id="${row.id}">
        <td>${fmtDate(row.date)}</td>
        <td>${esc(row.category || "Lainnya")}</td>
        <td>${esc(row.description || "—")}</td>
        <td><span class="chip ${row.kind === "masuk" ? "green" : "red"}">${cashflowKindLabel(row.kind)}</span></td>
        <td class="num amount ${row.kind === "masuk" ? "pos" : "neg"}">${rp(row.kind === "masuk" ? row.amount : -row.amount)}</td>
        <td>${esc(row.ref || "—")}</td>
      </tr>`,
    )
    .join("");
}

function cashflowSummaryText() {
  const rows = cashflowRows();
  const masuk = rows.filter((row) => row.kind === "masuk").reduce((sum, row) => sum + row.amount, 0);
  const keluar = rows.filter((row) => row.kind === "keluar").reduce((sum, row) => sum + row.amount, 0);
  return `${rows.length} transaksi · Cash in ${rp(masuk)} · Cash out ${rp(keluar)} · Saldo ${rp(masuk - keluar)} (${periodLabel(ui.cashflow.period)})`;
}

/* ----------------------------------------------------------- aset perusahaan */

const ASSET_CATEGORIES = [
  "Tanah & bangunan",
  "Kendaraan",
  "Peralatan & mesin",
  "Inventaris kantor",
  "Komputer & elektronik",
  "Lainnya",
];

const ASSET_STATUSES = ["Aktif", "Rusak", "Dijual", "Dilepas"];

function assetStatusChip(status) {
  const tone = { Aktif: "green", Rusak: "amber", Dijual: "gray", Dilepas: "red" }[status] ?? "";
  return `<span class="chip ${tone}">${esc(status || "Aktif")}</span>`;
}

/** Umur aset dalam bulan penuh sejak tanggal perolehan. */
function assetAge(row) {
  const start = parseIso(row?.acquired_date);
  if (!start) return 0;
  const now = new Date();
  let months = (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth());
  if (now.getDate() < start.getDate()) months -= 1;
  return Math.max(0, months);
}

/** Garis lurus: penyusutan per bulan = nilai perolehan ÷ umur ekonomis (bulan). */
function assetValues(row) {
  const cost = Number(row?.cost) || 0;
  const life = Number(row?.life_months) || 0;
  const age = assetAge(row);
  const monthly = life > 0 ? cost / life : 0;
  const accumulated = Math.min(cost, monthly * age);
  return { cost, life, age, monthly, accumulated, book: cost - accumulated };
}

function assetRows() {
  const needle = String(ui.assets.search || "").trim().toLowerCase();
  return [...(db.assets || [])]
    .filter((row) => {
      if (ui.assets.category && row.category !== ui.assets.category) return false;
      if (ui.assets.status && row.status !== ui.assets.status) return false;
      if (!needle) return true;
      return [row.code, row.name, row.category, row.location, row.note]
        .some((value) => String(value || "").toLowerCase().includes(needle));
    })
    .sort((a, b) => {
      const left = a.acquired_date || "";
      const right = b.acquired_date || "";
      return left === right ? a.name.localeCompare(b.name, "id") : left < right ? 1 : -1;
    });
}

function assetTotals(rows = db.assets || []) {
  return rows.reduce(
    (sum, row) => {
      const values = assetValues(row);
      sum.cost += values.cost;
      sum.accumulated += values.accumulated;
      sum.book += values.book;
      sum.monthly += values.monthly;
      if ((row.status || "Aktif") === "Aktif") sum.active += 1;
      return sum;
    },
    { cost: 0, accumulated: 0, book: 0, monthly: 0, active: 0 },
  );
}

function assetRowsHtml() {
  const rows = assetRows();
  if (!rows.length) {
    return `<tr><td colspan="9"><p class="empty">Belum ada aset yang cocok. Catat aset perusahaan lewat tombol + Aset.</p></td></tr>`;
  }
  return rows
    .map((row) => {
      const values = assetValues(row);
      return `<tr class="clickable${ui.assets.selected === row.id ? " selected" : ""}" data-action="select-asset" data-id="${row.id}">
        <td>${esc(row.code || "—")}</td>
        <td class="strong">${esc(row.name)}</td>
        <td>${esc(row.category || "Lainnya")}</td>
        <td>${fmtDate(row.acquired_date)}</td>
        <td class="num">${rp(values.cost)}</td>
        <td class="num">${values.life ? `${values.life} bln` : "—"}</td>
        <td class="num">${values.monthly ? rp(values.monthly) : "—"}</td>
        <td class="num">${rp(values.book)}</td>
        <td>${assetStatusChip(row.status)}</td>
      </tr>`;
    })
    .join("");
}

function assetSummaryText() {
  const rows = assetRows();
  const totals = assetTotals(rows);
  return `${rows.length} aset · Perolehan ${rp(totals.cost)} · Penyusutan ${rp(totals.accumulated)} · Nilai buku ${rp(totals.book)}`;
}

function renderAssetsRows() {
  const body = document.getElementById("asset-body");
  if (!body) return render();
  body.innerHTML = assetRowsHtml();
  const summary = document.getElementById("asset-summary");
  if (summary) summary.textContent = assetSummaryText();
}

function assetsView() {
  const totals = assetTotals(db.assets || []);
  const depreciable = totals.monthly ? `${rp(totals.monthly)} per bulan` : "Belum ada aset yang disusutkan";

  return `
  <header class="page-head">
    <div>
      <h1>Aset Perusahaan</h1>
      <p>Aset tetap PT. Diande Putra Mandiri beserta nilai buku dan penyusutan garis lurus</p>
    </div>
    <div class="head-actions">
      <button class="btn primary" data-action="new-asset">+ Aset</button>
    </div>
  </header>

  <section class="kpis">
    ${kpi("Aset aktif", totals.active, `${(db.assets || []).length} aset tercatat`)}
    ${kpi("Nilai perolehan", rp(totals.cost), "Harga beli seluruh aset")}
    ${kpi("Akumulasi penyusutan", rp(totals.accumulated), depreciable)}
    ${kpi("Nilai buku", rp(totals.book), "Nilai perolehan − penyusutan")}
  </section>

  <article class="card">
    <div class="filters">
      <select data-action="asset-category" aria-label="Filter kategori aset">
        <option value="">Semua kategori</option>
        ${ASSET_CATEGORIES.map((name) => `<option value="${esc(name)}"${ui.assets.category === name ? " selected" : ""}>${esc(name)}</option>`).join("")}
      </select>
      <select data-action="asset-status" aria-label="Filter status aset">
        <option value="">Semua status</option>
        ${ASSET_STATUSES.map((name) => `<option value="${esc(name)}"${ui.assets.status === name ? " selected" : ""}>${esc(name)}</option>`).join("")}
      </select>
      <input class="search" id="asset-search" type="search" placeholder="Cari kode, nama, lokasi, atau keterangan…" value="${esc(ui.assets.search)}">
      <button class="btn" data-action="asset-reset">Reset</button>
    </div>
  </article>

  <article class="card" style="padding-top:10px">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Kode</th><th>Aset</th><th>Kategori</th><th>Perolehan</th><th class="num">Nilai perolehan</th><th class="num">Umur</th><th class="num">Susut/bulan</th><th class="num">Nilai buku</th><th>Status</th></tr></thead>
        <tbody id="asset-body">${assetRowsHtml()}</tbody>
      </table>
    </div>
  </article>

  <div class="ledger-foot">
    <span class="summary" id="asset-summary">${assetSummaryText()}</span>
    <div class="actions">
      <button class="btn" data-action="asset-edit-selected">Ubah</button>
      <button class="btn danger" data-action="asset-delete-selected">Hapus</button>
    </div>
  </div>`;
}

/* ---------------------------------------------------------------- komponen */

function statusChip(status) {
  const tone = { Berjalan: "green", Perencanaan: "", Selesai: "gray", Ditunda: "amber", Dibatalkan: "red" }[status] ?? "";
  return `<span class="chip ${tone}">${esc(status)}</span>`;
}

function kpi(label, value, sub, tone = "") {
  return `<article class="kpi">
    <span class="kpi-label">${esc(label)}</span>
    <strong class="kpi-value ${tone}">${value}</strong>
    <span class="kpi-sub">${sub}</span>
  </article>`;
}

function periodOptions(current) {
  const items = [
    ["all", "Semua periode"],
    ["bulan", "Bulan ini"],
    ["6bulan", "6 bulan terakhir"],
    ["tahun", `Tahun ${new Date().getFullYear()}`],
  ];
  return items
    .map(([value, label]) => `<option value="${value}"${value === current ? " selected" : ""}>${label}</option>`)
    .join("");
}

function barsHtml(items) {
  if (!items.length) return `<p class="empty">Belum ada realisasi pengeluaran pada periode ini.</p>`;
  const max = Math.max(...items.map((i) => i.value), 1);
  return `<div class="bars">${items
    .map(
      (item) => `<div class="bar-row">
        <div class="bar-line">
          <span><strong>${esc(item.label)}</strong>${item.sub ? ` <small>${esc(item.sub)}</small>` : ""}</span>
          <span class="bar-value">${shortRp(item.value)}</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.max(1, (item.value / max) * 100)}%;background:${item.color}"></div></div>
      </div>`,
    )
    .join("")}</div>`;
}

function donutHtml(items, allItems, centerLabel) {
  const total = items.reduce((sum, i) => sum + i.value, 0);
  let acc = 0;
  const stops = items.map((item) => {
    const from = total ? (acc / total) * 360 : 0;
    acc += item.value;
    const to = total ? (acc / total) * 360 : 0;
    return `${item.color} ${from}deg ${to}deg`;
  });
  const ring = total ? `conic-gradient(${stops.join(",")})` : "#eef0f6";
  const legend = allItems.slice(0, 6);
  const rest = allItems.slice(6);
  return `<div class="donut-row">
    <div class="donut" style="background:${ring}">
      <div class="donut-center"><span>${esc(centerLabel)}</span><strong>${total ? shortRp(total) : "—"}</strong></div>
    </div>
    <div class="legend">
      ${legend.length
        ? legend
            .map(
              (item) => `<div class="legend-row">
                <i class="dot" style="background:${item.color}"></i>
                <span class="name" title="${esc(item.name)}">${esc(item.name)}</span>
                <span class="value">${shortRp(item.value)}</span>
              </div>`,
            )
            .join("")
        : `<span class="legend-more">Belum ada data kategori.</span>`}
      ${rest.length ? `<span class="legend-more">+${rest.length} kategori lain · ${shortRp(rest.reduce((s, i) => s + i.value, 0))}</span>` : ""}
    </div>
  </div>`;
}

function cashflowCompareBarsHtml(period = "all") {
  const groups = new Map();
  for (const row of db.cashflow || []) {
    if (!inPeriod(row.date, period)) continue;
    const name = row.category || "Lainnya";
    const entry = groups.get(name) || { name, masuk: 0, keluar: 0 };
    if (row.kind === "masuk") entry.masuk += row.amount;
    else entry.keluar += row.amount;
    groups.set(name, entry);
  }
  const items = [...groups.values()]
    .map((item) => ({ ...item, total: item.masuk + item.keluar }))
    .sort((a, b) => b.total - a.total)
    .slice(0, 5);
  if (!items.length) return `<p class="empty">Belum ada transaksi pada periode ini.</p>`;
  const max = Math.max(...items.flatMap((item) => [item.masuk, item.keluar]), 1);
  const width = (value) => (value ? Math.max(1.5, (value / max) * 100) : 0);
  return `<div class="mbars-legend">
      <em><i class="dot" style="background:var(--green)"></i>Cash In</em>
      <em><i class="dot" style="background:var(--orange)"></i>Cash Out</em>
      ${groups.size > items.length ? `<em style="margin-left:auto">${items.length} kategori terbesar</em>` : ""}
    </div>
    <div class="cmp-bars">${items
      .map(
        (item) => `<div class="cmp-row" title="${esc(item.name)} — Cash In ${rp(item.masuk)} · Cash Out ${rp(item.keluar)}">
          <div class="cmp-head">
            <span class="cmp-name">${esc(item.name)}</span>
            <span class="cmp-values">${item.masuk ? `<b class="in">${shortRp(item.masuk)}</b>` : ""}${item.keluar ? `<b class="out">${shortRp(item.keluar)}</b>` : ""}</span>
          </div>
          <div class="cmp-track"><div class="cmp-fill in" style="width:${width(item.masuk)}%"></div></div>
          <div class="cmp-track"><div class="cmp-fill out" style="width:${width(item.keluar)}%"></div></div>
        </div>`,
      )
      .join("")}</div>`;
}

function cashflowChartsHtml(period, outflow, inflow) {
  const slides = [
    { title: "Komposisi Cash Out", body: donutHtml(outflow.slice(0, 7), outflow, "Cash out") },
    { title: "Komposisi Cash In", body: donutHtml(inflow.slice(0, 7), inflow, "Cash in") },
    { title: "Cash In vs Cash Out", body: cashflowCompareBarsHtml(period) },
  ];
  const active = Math.min(Math.max(ui.cashflow.chart || 0, 0), slides.length - 1);
  ui.cashflow.chart = active;
  return `<div class="chart-slider">
    <div class="chart-track" id="cashflow-chart-track" tabindex="0" aria-label="Grafik cashflow — geser atau pakai tombol panah">
      ${slides
        .map(
          (slide, index) => `<section class="chart-slide" aria-label="${esc(slide.title)} — grafik ${index + 1} dari ${slides.length}">
            <div class="card-head"><h2>${esc(slide.title)}</h2></div>
            ${slide.body}
          </section>`,
        )
        .join("")}
    </div>
    <div class="chart-dots" role="tablist" aria-label="Pilih grafik cashflow">
      ${slides
        .map(
          (slide, index) => `<button type="button" class="chart-dot${index === active ? " active" : ""}" role="tab" aria-selected="${index === active}" aria-label="${esc(slide.title)}" data-action="cashflow-chart" data-index="${index}"></button>`,
        )
        .join("")}
    </div>
  </div>`;
}

function monthlyBarsHtml(months, labels = {}) {
  if (!months.length) return `<p class="empty">Belum ada transaksi pada periode ini.</p>`;
  const inLabel = labels.in || "Masuk";
  const outLabel = labels.out || "Keluar";
  const max = Math.max(...months.flatMap((m) => [m.masuk, m.keluar]), 1);
  const height = (v) => (v <= 0 ? 0 : Math.max(2, (v / max) * 100));
  return `<div class="mbars-legend">
      <em><i class="dot" style="background:var(--green)"></i>${esc(inLabel)}</em>
      <em><i class="dot" style="background:var(--orange)"></i>${esc(outLabel)}</em>
      <em style="margin-left:auto">Nilai maks ${shortRp(max)}</em>
    </div>
    <div class="mbars">${months
      .map(
        (m) => `<div class="mbar-group">
          <div class="mbar-cols">
            <div class="mbar in" style="height:${height(m.masuk)}%" title="${esc(inLabel)} ${rp(m.masuk)}"></div>
            <div class="mbar out" style="height:${height(m.keluar)}%" title="${esc(outLabel)} ${rp(m.keluar)}"></div>
          </div>
          <span>${monthLabel(m.month)}</span>
        </div>`,
      )
      .join("")}</div>`;
}

function progressCell(part, whole) {
  if (!whole) return "—";
  const ratio = part / whole;
  return `<div class="progress-wrap">
    <div class="progress"><i class="${ratio > 1 ? "over" : ""}" style="width:${Math.min(100, Math.max(1, ratio * 100))}%"></i></div>
    <small>${pct(part, whole)}</small>
  </div>`;
}

function projectOptions(selected, withAll = false) {
  const rows = withAll ? `<option value="">Semua proyek</option>` : "";
  return rows + db.projects
    .map((p) => `<option value="${p.id}"${Number(selected) === p.id ? " selected" : ""}>${esc(p.code)} — ${esc(p.name)}</option>`)
    .join("");
}

function categoryOptions(kind, selected) {
  const list = db.categories.filter((c) => !kind || c.kind === kind);
  if (!list.length) return `<option value="">Belum ada kategori</option>`;
  return list
    .map((c) => `<option value="${c.id}"${Number(selected) === c.id ? " selected" : ""}>${esc(c.name)} · ${esc(c.grp)}</option>`)
    .join("");
}

/* -------------------------------------------------------------------- layar */

function overviewView() {
  const period = ui.period;
  const totals = grandTotals(period);
  const ranked = [...totals.rows].sort((a, b) => b.keluar - a.keluar).slice(0, 6);
  const categories = categoryBreakdown(null, period);
  const recent = filterTransactions({ period, limit: 8 });
  const budgeted = totals.rows.filter((p) => p.budget > 0).length;

  return `
  <header class="page-head">
    <div><h1>Dashboard Semua Proyek</h1><p>Ringkasan keuangan seluruh proyek PT. Diande Putra Mandiri</p></div>
    <div class="head-actions">
      <select data-action="period" aria-label="Periode laporan">${periodOptions(period)}</select>
      <button class="btn" data-action="export-overview">Ekspor Excel</button>
      <button class="btn primary" data-action="new-project">+ Proyek</button>
    </div>
  </header>

  <section class="kpis">
    ${kpi("Proyek", totals.projects, `${totals.active} berjalan · ${totals.done} selesai`)}
    ${kpi(
      "Total anggaran",
      totals.budget ? rp(totals.budget) : "—",
      totals.budget ? `${budgeted} dari ${totals.projects} proyek sudah dianggarkan` : "Belum ada anggaran proyek",
      totals.budget ? "" : "muted",
    )}
    ${kpi("Realisasi pengeluaran", rp(totals.keluar), `${totals.count} transaksi · ${periodLabel(period).toLowerCase()}`)}
    ${kpi("Saldo kas", rp(totals.net), "Pemasukan − pengeluaran", totals.net < 0 ? "neg" : "pos")}
  </section>

  <section class="grid-2">
    <article class="card">
      <div class="card-head"><h2>Realisasi per Proyek</h2></div>
      ${barsHtml(ranked.map((p, i) => ({ label: p.name, sub: `${p.code} · ${p.status}`, value: p.keluar, color: PALETTE[i % PALETTE.length] })))}
    </article>
    <article class="card">
      <div class="card-head"><h2>Komposisi Kategori</h2></div>
      ${donutHtml(
        categories.slice(0, 7).map((c) => ({ name: c.name, value: c.total, color: c.color })),
        categories.map((c) => ({ name: c.name, value: c.total, color: c.color })),
        "Pengeluaran",
      )}
    </article>
  </section>

  <article class="card">
    <div class="card-head"><h2>Kinerja Proyek</h2><span class="legend-more">Klik baris untuk membuka dashboard proyek</span></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Proyek</th><th>Status</th><th class="num">Anggaran</th><th class="num">Realisasi</th><th class="num">Sisa</th><th>Serapan</th><th class="num">Trx</th></tr></thead>
        <tbody>
          ${totals.rows.length
            ? totals.rows
                .map(
                  (p) => `<tr class="clickable" data-action="open-project" data-id="${p.id}">
                    <td class="strong">${esc(p.name)}</td>
                    <td>${statusChip(p.status)}</td>
                    <td class="num">${p.budget ? rp(p.budget) : "—"}</td>
                    <td class="num">${rp(p.keluar)}</td>
                    <td class="num ${p.budget && p.sisa < 0 ? "amount neg" : ""}">${p.budget ? rp(p.sisa) : "—"}</td>
                    <td>${p.budget ? progressCell(p.keluar, p.budget) : "—"}</td>
                    <td class="num">${p.count}</td>
                  </tr>`,
                )
                .join("")
            : `<tr><td colspan="7"><p class="empty">Belum ada proyek. Tambahkan proyek untuk mulai mencatat.</p></td></tr>`}
        </tbody>
      </table>
    </div>
  </article>

  <article class="card">
    <div class="card-head"><h2>Transaksi Terbaru</h2></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Tanggal</th><th>Proyek</th><th>Kategori</th><th>Keterangan</th><th>Jenis</th><th class="num">Nominal</th></tr></thead>
        <tbody>
          ${recent.length
            ? recent
                .map(
                  (t) => `<tr class="clickable" data-action="open-project" data-id="${t.project_id}">
                    <td>${fmtDate(t.date)}</td>
                    <td>${esc(t.project)}</td>
                    <td>${esc(t.category)}</td>
                    <td>${esc(t.description || "—")}</td>
                    <td>${t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran"}</td>
                    <td class="num amount ${t.kind === "pemasukan" ? "pos" : "neg"}">${rp(t.kind === "pemasukan" ? t.amount : -t.amount)}</td>
                  </tr>`,
                )
                .join("")
            : `<tr><td colspan="6"><p class="empty">Belum ada transaksi pada periode ini.</p></td></tr>`}
        </tbody>
      </table>
    </div>
  </article>`;
}

function projectView() {
  if (!db.projects.length) {
    return `<header class="page-head">
        <div><h1>Dashboard Proyek</h1><p>Kinerja biaya, serapan anggaran, dan arus kas per proyek</p></div>
      </header>
      <div class="empty-state">
        <strong>Belum ada proyek</strong>
        <span>Tambahkan proyek untuk mulai mencatat anggaran dan transaksi.</span>
        <button class="btn primary" data-action="new-project">+ Proyek</button>
      </div>`;
  }

  const project = projectById(ui.projectId) || db.projects[0];
  ui.projectId = project.id;
  const period = ui.period;
  const totals = projectTotals(project.id, period);
  const budget = Number(project.budget) || 0;
  const spend = totals.keluar;
  const categories = categoryBreakdown(project.id, period);
  const groups = groupBreakdown(project.id, period);
  const months = monthlySeries(project.id, period, project.start_date, project.end_date);
  const recent = filterTransactions({ projectId: project.id, period, limit: 10 });
  const meta = [project.client, project.location].filter(Boolean).join(" · ");
  const range = monthRangeLabel(project.start_date, project.end_date) === "—"
    ? monthRangeLabel(totals.first_date, totals.last_date)
    : monthRangeLabel(project.start_date, project.end_date);

  return `
  <header class="page-head">
    <div><h1>Dashboard Proyek</h1><p>Kinerja biaya, serapan anggaran, dan arus kas per proyek</p></div>
    <div class="head-actions">
      <select data-action="select-project" aria-label="Pilih proyek">${projectOptions(project.id)}</select>
      <select data-action="period" aria-label="Periode laporan">${periodOptions(period)}</select>
      <button class="btn" data-action="open-ledger" data-id="${project.id}">Buku kas proyek</button>
      <button class="btn" data-action="export-project">Ekspor Excel</button>
      <button class="btn primary" data-action="new-transaction">+ Transaksi</button>
    </div>
  </header>

  <article class="card banner">
    <div class="banner-main">
      <h2>${esc(project.name)}</h2>
      <div class="banner-chips"><span class="chip">${esc(project.code)}</span>${statusChip(project.status)}</div>
      <span class="banner-meta">${meta ? `${esc(meta)}  ·  ` : ""}Periode proyek ${esc(range)}${project.note ? `  ·  ${esc(project.note)}` : ""}</span>
    </div>
    <div class="banner-side">
      <span>Anggaran proyek</span>
      <strong>${budget ? rp(budget) : "Belum diatur"}</strong>
      <button class="btn small" data-action="edit-project" data-id="${project.id}">${budget ? "Ubah proyek" : "Atur anggaran"}</button>
    </div>
  </article>

  <section class="kpis">
    ${kpi("Anggaran", budget ? rp(budget) : "Belum diatur", budget ? periodLabel(period) : "Isi anggaran lewat tombol Atur anggaran", budget ? "" : "muted")}
    ${kpi("Realisasi", rp(spend), `${totals.count} transaksi${budget ? ` · ${pct(spend, budget)} dari anggaran` : ""}`)}
    ${kpi(
      "Sisa anggaran",
      budget ? rp(budget - spend) : "—",
      budget ? "Anggaran − realisasi" : "Anggaran belum ditetapkan",
      budget ? (budget - spend < 0 ? "neg" : "pos") : "muted",
    )}
    ${kpi("Pemasukan", rp(totals.masuk), "Penerimaan tercatat")}
  </section>

  <section class="grid-2">
    <article class="card">
      <div class="card-head"><h2>Arus Kas Bulanan</h2></div>
      ${monthlyBarsHtml(months)}
    </article>
    <article class="card">
      <div class="card-head"><h2>Komposisi Biaya</h2></div>
      ${donutHtml(
        categories.slice(0, 7).map((c) => ({ name: c.name, value: c.total, color: c.color })),
        categories.map((c) => ({ name: c.name, value: c.total, color: c.color })),
        "Pengeluaran",
      )}
    </article>
  </section>

  <section class="grid-2 bottom">
    <article class="card">
      <div class="card-head"><h2>Rincian per Kategori</h2></div>
      <div class="table-wrap">
        <table>
          <thead><tr><th>Kategori</th><th>Kelompok</th><th class="num">Trx</th><th class="num">Total</th><th>Porsi</th></tr></thead>
          <tbody>
            ${categories.length
              ? categories
                  .map(
                    (c) => `<tr>
                      <td><i class="dot" style="background:${c.color}"></i> ${esc(c.name)}</td>
                      <td>${esc(c.grp)}</td>
                      <td class="num">${c.n}</td>
                      <td class="num">${rp(c.total)}</td>
                      <td>${progressCell(c.total, spend)}</td>
                    </tr>`,
                  )
                  .join("")
              : `<tr><td colspan="5"><p class="empty">Belum ada pengeluaran pada periode ini.</p></td></tr>`}
            <tr>
              <td class="strong">Total pengeluaran</td><td></td>
              <td class="num strong">${categories.reduce((sum, c) => sum + c.n, 0)}</td>
              <td class="num strong">${rp(spend)}</td><td></td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>

    <article class="card">
      <div class="card-head"><h2>Kelompok Arus Kas</h2></div>
      <div class="groups">
        ${["Operasional", "Investasi", "Pendanaan"]
          .map((name) => {
            const g = groups.find((x) => x.grp === name) || { masuk: 0, keluar: 0, n: 0 };
            return `<div class="group-block">
              <div class="group-top"><strong>${name}</strong><span>${rp(g.keluar)}</span></div>
              <small>${g.n} transaksi${spend ? ` · ${pct(g.keluar, spend)}` : ""}</small>
              <div class="progress"><i style="width:${spend ? Math.min(100, (g.keluar / spend) * 100) : 0}%"></i></div>
            </div>`;
          })
          .join("")}
      </div>
    </article>
  </section>

  <article class="card">
    <div class="card-head"><h2>Transaksi Proyek</h2><span class="legend-more">Klik “Buku kas proyek” untuk melihat seluruh transaksi</span></div>
    <div class="table-wrap">
      <table>
        <thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th>Jenis</th><th class="num">Nominal</th></tr></thead>
        <tbody>
          ${recent.length
            ? recent
                .map(
                  (t) => `<tr>
                    <td>${fmtDate(t.date)}</td>
                    <td>${esc(t.category)}</td>
                    <td>${esc(t.description || "—")}</td>
                    <td>${t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran"}</td>
                    <td class="num amount ${t.kind === "pemasukan" ? "pos" : "neg"}">${rp(t.kind === "pemasukan" ? t.amount : -t.amount)}</td>
                  </tr>`,
                )
                .join("")
            : `<tr><td colspan="5"><p class="empty">Belum ada transaksi pada periode ini.</p></td></tr>`}
        </tbody>
      </table>
    </div>
  </article>`;
}

/* ------------------------------------------------------------------ buku kas */

function ledgerRows() {
  return filterTransactions({
    projectId: ui.ledger.projectId,
    categoryId: ui.ledger.categoryId,
    kind: ui.ledger.kind,
    period: ui.ledger.period,
    search: ui.ledger.search,
  });
}

function ledgerRowsHtml() {
  const rows = ledgerRows();
  const scoped = Boolean(ui.ledger.projectId);
  if (!rows.length) {
    return `<tr><td colspan="${scoped ? 6 : 7}"><p class="empty">Tidak ada transaksi yang cocok dengan filter.</p></td></tr>`;
  }
  return rows
    .map(
      (t) => `<tr class="clickable${ui.ledger.selected === t.id ? " selected" : ""}" data-action="select-transaction" data-id="${t.id}">
        <td>${fmtDate(t.date)}</td>
        ${scoped ? "" : `<td>${esc(t.project)}</td>`}
        <td><i class="dot" style="background:${t.color}"></i> ${esc(t.category)}</td>
        <td>${esc(t.description || "—")}</td>
        <td>${t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran"}</td>
        <td class="num amount ${t.kind === "pemasukan" ? "pos" : "neg"}">${rp(t.kind === "pemasukan" ? t.amount : -t.amount)}</td>
        <td>${esc(t.ref || "—")}</td>
      </tr>`,
    )
    .join("");
}

function ledgerSummaryHtml() {
  const rows = ledgerRows();
  const masuk = rows.filter((t) => t.kind === "pemasukan").reduce((sum, t) => sum + t.amount, 0);
  const keluar = rows.filter((t) => t.kind === "pengeluaran").reduce((sum, t) => sum + t.amount, 0);
  return `${rows.length} transaksi · Pengeluaran ${rp(keluar)} · Pemasukan ${rp(masuk)} · Saldo ${rp(masuk - keluar)} (${periodLabel(ui.ledger.period)})`;
}

function ledgerView() {
  const project = ui.ledger.projectId ? projectById(ui.ledger.projectId) : null;
  const scoped = Boolean(project);
  return `
  <header class="page-head">
    <div>
      <h1>Buku Kas Proyek</h1>
      <p>${scoped ? `${esc(project.code)} · ${esc(project.name)} — transaksi khusus proyek ini` : "Seluruh transaksi lintas proyek — terpisah dari cashflow perusahaan"}</p>
    </div>
    <div class="head-actions">
      ${scoped ? `<button class="btn" data-action="ledger-scope-clear">← Semua proyek</button>` : ""}
      <button class="btn" data-action="export-ledger">Ekspor Excel</button>
      <button class="btn primary" data-action="new-transaction">+ Transaksi</button>
    </div>
  </header>

  <article class="card">
    <div class="filters">
      ${scoped ? "" : `<select data-action="ledger-project" aria-label="Filter proyek">${projectOptions(ui.ledger.projectId, true)}</select>`}
      <select data-action="ledger-category" aria-label="Filter kategori">
        <option value="">Semua kategori</option>
        ${db.categories.map((c) => `<option value="${c.id}"${Number(ui.ledger.categoryId) === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}
      </select>
      <select data-action="ledger-kind" aria-label="Filter jenis">
        <option value="">Semua jenis</option>
        <option value="pengeluaran"${ui.ledger.kind === "pengeluaran" ? " selected" : ""}>Pengeluaran</option>
        <option value="pemasukan"${ui.ledger.kind === "pemasukan" ? " selected" : ""}>Pemasukan</option>
      </select>
      <select data-action="ledger-period" aria-label="Filter periode">${periodOptions(ui.ledger.period)}</select>
      <input class="search" id="ledger-search" type="search" placeholder="Cari keterangan, kategori, atau referensi…" value="${esc(ui.ledger.search)}">
      <button class="btn" data-action="ledger-reset">Reset</button>
    </div>
  </article>

  <article class="card" style="padding-top:10px">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Tanggal</th>${scoped ? "" : "<th>Proyek</th>"}<th>Kategori</th><th>Keterangan</th><th>Jenis</th><th class="num">Nominal</th><th>Referensi</th></tr></thead>
        <tbody id="ledger-body">${ledgerRowsHtml()}</tbody>
      </table>
    </div>
  </article>

  <div class="ledger-foot">
    <span class="summary" id="ledger-summary">${ledgerSummaryHtml()}</span>
    <div class="actions">
      <button class="btn" data-action="edit-selected">Ubah</button>
      <button class="btn danger" data-action="delete-selected">Hapus</button>
    </div>
  </div>`;
}

/* ------------------------------------------------------------ master proyek */

function projectsView() {
  const rows = allProjectsSummary("all");
  const totalBudget = rows.reduce((sum, p) => sum + p.budget, 0);
  const totalSpend = rows.reduce((sum, p) => sum + p.keluar, 0);
  return `
  <header class="page-head">
    <div><h1>Master Proyek</h1><p>Daftar proyek DPM beserta anggaran dan serapannya</p></div>
    <div class="head-actions">
      <button class="btn" data-action="open-project" data-id="${ui.projectSelected ?? ""}">Buka dashboard</button>
      <button class="btn" data-action="edit-project" data-id="${ui.projectSelected ?? ""}">Ubah</button>
      <button class="btn danger" data-action="delete-project" data-id="${ui.projectSelected ?? ""}">Hapus</button>
      <button class="btn primary" data-action="new-project">+ Proyek</button>
    </div>
  </header>

  <article class="card">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Kode</th><th>Proyek</th><th>Klien</th><th>Status</th><th>Periode</th><th class="num">Anggaran</th><th class="num">Realisasi</th><th class="num">Serapan</th><th class="num">Trx</th></tr></thead>
        <tbody>
          ${rows.length
            ? rows
                .map((p) => {
                  const project = projectById(p.id);
                  return `<tr class="clickable${ui.projectSelected === p.id ? " selected" : ""}" data-action="select-project-row" data-id="${p.id}">
                    <td>${esc(p.code)}</td>
                    <td class="strong">${esc(p.name)}</td>
                    <td>${esc(p.client || "—")}</td>
                    <td>${statusChip(p.status)}</td>
                    <td>${monthRangeLabel(project.start_date, project.end_date)}</td>
                    <td class="num">${p.budget ? rp(p.budget) : "—"}</td>
                    <td class="num">${rp(p.keluar)}</td>
                    <td class="num ${p.budget && p.keluar > p.budget ? "amount neg" : ""}">${p.budget ? pct(p.keluar, p.budget) : "—"}</td>
                    <td class="num">${p.count}</td>
                  </tr>`;
                })
                .join("")
            : `<tr><td colspan="9"><p class="empty">Belum ada proyek. Tambahkan proyek pertama lewat tombol + Proyek.</p></td></tr>`}
        </tbody>
      </table>
    </div>
  </article>

  <p class="ledger-foot"><span class="summary">${rows.length} proyek · Anggaran ${rp(totalBudget)} · Realisasi ${rp(totalSpend)}</span></p>`;
}

/* ---------------------------------------------------------------- kategori */

function categoryGroups() {
  return [...db.categories].sort(
    (a, b) =>
      (GROUP_ORDER[a.grp] ?? 3) - (GROUP_ORDER[b.grp] ?? 3) ||
      (a.kind === "pengeluaran" ? 0 : 1) - (b.kind === "pengeluaran" ? 0 : 1) ||
      (a.sort ?? 0) - (b.sort ?? 0) ||
      a.name.localeCompare(b.name, "id", { sensitivity: "base" }),
  );
}

function categoriesView() {
  const rows = categoryGroups();
  const usage = new Map();
  for (const t of db.transactions) {
    const entry = usage.get(t.category_id) || { n: 0, total: 0 };
    entry.n += 1;
    entry.total += t.amount;
    usage.set(t.category_id, entry);
  }
  const totalSpend = rows
    .filter((c) => c.kind === "pengeluaran")
    .reduce((sum, c) => sum + (usage.get(c.id)?.total || 0), 0);
  const totalAll = db.transactions.reduce((sum, t) => sum + t.amount, 0);

  return `
  <header class="page-head">
    <div><h1>Kategori Biaya</h1><p>Kategori dan kelompok arus kas yang dipakai seluruh proyek</p></div>
    <div class="head-actions">
      <button class="btn" data-action="edit-category" data-id="${ui.categorySelected ?? ""}">Ubah</button>
      <button class="btn danger" data-action="delete-category" data-id="${ui.categorySelected ?? ""}">Hapus</button>
      <button class="btn primary" data-action="new-category">+ Kategori</button>
    </div>
  </header>

  <article class="card">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Kategori</th><th>Kelompok</th><th>Jenis</th><th class="num">Transaksi</th><th class="num">Total</th><th class="num">Porsi</th></tr></thead>
        <tbody>
          ${rows
            .map((c) => {
              const used = usage.get(c.id);
              const share = used && c.kind === "pengeluaran" ? pct(used.total, totalSpend) : "—";
              return `<tr class="clickable${ui.categorySelected === c.id ? " selected" : ""}" data-action="select-category" data-id="${c.id}">
                <td class="strong"><i class="dot" style="background:${c.color}"></i> ${esc(c.name)}</td>
                <td>${esc(c.grp)}</td>
                <td>${c.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran"}</td>
                <td class="num">${used ? used.n : 0}</td>
                <td class="num">${used ? rp(used.total) : "—"}</td>
                <td class="num">${share}</td>
              </tr>`;
            })
            .join("")}
        </tbody>
      </table>
    </div>
  </article>

  <p class="ledger-foot"><span class="summary">${rows.length} kategori · Total pengeluaran tercatat ${rp(totalSpend)} · Total transaksi ${rp(totalAll)}</span></p>`;
}

/* -------------------------------------------------------------- pengguna */

async function loadUsers() {
  state.users = await api("/users");
}

/** Perkecil gambar pilihan pengguna menjadi avatar persegi (data URL JPEG). */
function resizePhoto(file, size = 256) {
  return new Promise((resolve, reject) => {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      reject(new Error("Pilih berkas gambar PNG, JPEG, atau WebP."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Berkas tidak bisa dibaca."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Gambar tidak bisa dibuka."));
      image.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        const scale = Math.max(size / image.width, size / image.height);
        const w = image.width * scale;
        const h = image.height * scale;
        ctx.drawImage(image, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL("image/jpeg", 0.85));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** Identitas akun di sidebar, judul halaman, dan menu khusus pemilik. */
function applyAccount(account) {
  if (!account) return;
  me = account;
  const company = me.company || me.name || me.username || "LamanKeuangan";
  document.title = `LamanKeuangan ERP — ${company}`;
  const foot = document.getElementById("foot-company");
  if (foot) foot.textContent = company;

  const box = document.getElementById("side-user");
  if (box) {
    box.hidden = false;
    const photo = document.getElementById("user-photo");
    const initials = document.getElementById("user-initials");
    if (photo && initials) {
      if (me.photo) {
        photo.src = me.photo;
        photo.hidden = false;
        initials.hidden = true;
      } else {
        photo.hidden = true;
        photo.removeAttribute("src");
        initials.hidden = false;
        initials.textContent = String(me.name || me.username || "?").trim().slice(0, 2).toUpperCase();
      }
    }
    document.getElementById("user-name").textContent = me.name || me.username;
    document.getElementById("user-role").textContent =
      me.role === "owner"
        ? "Pemilik akun"
        : me.unlimited
          ? "Pengguna · proyek tanpa batas"
          : `Pengguna · maks ${me.maxProjects} proyek`;
  }

}

/** Detail perusahaan/akun yang sedang masuk. */
function companyDetails() {
  const company = me?.company || me?.name || me?.username || "—";
  const unlimited = me?.role === "owner" || me?.unlimited;
  const created = me?.created_at ? fmtDate(String(me.created_at).slice(0, 10)) : "—";
  const initials = String(me?.name || me?.username || "?").trim().slice(0, 2).toUpperCase();
  return `
  <article class="card profile-card">
    <div class="profile-head">
      ${me?.photo
        ? `<img class="avatar avatar-lg" src="${esc(me.photo)}" alt="Foto profil ${esc(me?.name || "")}">`
        : `<span class="avatar avatar-lg avatar-fallback">${esc(initials)}</span>`}
      <div class="profile-head-text">
        <strong>${esc(company)}</strong>
        <small>${esc(me?.username || "")}</small>
      </div>
      <button class="btn small" data-action="change-photo">Ubah foto</button>
    </div>
    <div class="profile-grid">
      <div><span>Perusahaan</span><strong>${esc(company)}</strong></div>
      <div><span>Username</span><strong>${esc(me?.username || "—")}</strong></div>
      ${me?.email ? `<div><span>Email</span><strong>${esc(me.email)}</strong></div>` : ""}
      <div><span>Peran</span><strong>${me?.role === "owner" ? "Pemilik akun" : "Pengguna"}</strong></div>
      <div><span>Proyek</span><strong>${me?.projectsUsed ?? 0}${unlimited ? " · tanpa batas" : ` dari ${me?.maxProjects ?? 0}`}</strong></div>
      <div><span>Batas proyek</span><strong>${unlimited ? "Tanpa batas" : `${me?.maxProjects ?? 0} proyek`}</strong></div>
      <div><span>Akun dibuat</span><strong>${created}</strong></div>
    </div>
  </article>`;
}

function usersView() {
  const isOwner = me?.role === "owner";
  const rows = isOwner ? state.users : [];
  const pendingCount = rows.filter((u) => u.status === "pending").length;
  return `
  <header class="page-head">
    <div><h1>Pengguna</h1><p>Informasi perusahaan akun ini${isOwner ? ` dan akun yang boleh masuk${pendingCount ? ` · ${pendingCount} menunggu persetujuan` : ""}` : ""}</p></div>
    ${isOwner
      ? `<div class="head-actions"><button class="btn primary" data-action="new-user">+ Pengguna</button></div>`
      : ""}
  </header>

  ${companyDetails()}

  ${isOwner ? `<article class="card">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Username</th><th>Nama</th><th>Peran</th><th>Status</th><th class="num">Proyek</th><th class="num">Batas proyek</th><th></th></tr></thead>
        <tbody>
          ${rows.length
            ? rows
                .map((u) => {
                  const pending = u.status === "pending";
                  return `<tr>
                  <td class="strong">${esc(u.username)}${u.google ? ` <span class="chip gray">Google</span>` : ""}</td>
                  <td>${esc(u.name || "—")}</td>
                  <td><span class="role-chip ${u.role === "owner" ? "owner" : "member"}">${u.role === "owner" ? "Pemilik" : "Pengguna"}</span></td>
                  <td><span class="status-chip ${pending ? "pending" : "active"}">${pending ? "Menunggu" : "Aktif"}</span></td>
                  <td class="num">${u.projects}</td>
                  <td class="num">${u.role === "owner" || !u.maxProjects ? "Tanpa batas" : `${u.maxProjects}`}</td>
                  <td class="num actions-cell">
                    ${pending
                      ? `<button class="btn small primary" data-action="approve-user" data-id="${u.id}">Setujui</button>
                         <button class="btn small danger" data-action="reject-user" data-id="${u.id}">Tolak</button>`
                      : `<button class="btn small" data-action="edit-user" data-id="${u.id}">Ubah</button>
                         ${u.role === "owner" ? "" : `<button class="btn small danger" data-action="delete-user" data-id="${u.id}">Hapus</button>`}`}
                  </td>
                </tr>`;
                })
                .join("")
            : `<tr><td colspan="7"><p class="empty">Belum ada pengguna.</p></td></tr>`}
        </tbody>
      </table>
    </div>
  </article>` : ""}

  ${isOwner
    ? `<p class="ledger-foot"><span class="summary">Batas proyek 0 berarti tanpa batas. Akun pemilik selalu tanpa batas.</span></p>`
    : ""}`;
}

function openUserModal(userId = null) {
  const user = userId ? state.users.find((u) => u.id === Number(userId)) : null;
  const isNew = !user;
  const body = `
    <div class="form-grid">
      ${field(
        "Username",
        isNew
          ? textInput("username", "", "Contoh: DPM", 'autocomplete="off" spellcheck="false"')
          : `<input type="text" value="${esc(user.username)}" disabled>`,
      )}
      ${field("Nama tampilan", textInput("name", user?.name ?? "", "Contoh: PT. Contoh Jaya"))}
      ${field(
        isNew ? "Password" : "Password baru",
        `<input type="password" name="password" id="f-password" autocomplete="new-password" placeholder="${isNew ? "min. 6 karakter" : "biarkan kosong bila tetap"}">`,
      )}
      ${field(
        "Maksimal proyek (0 = tanpa batas)",
        `<input type="number" name="maxProjects" id="f-max" min="0" step="1" value="${user ? Number(user.maxProjects) || 0 : 5}">`,
      )}
    </div>
    <p class="modal-text">Batas proyek hanya membatasi jumlah proyek baru yang bisa dibuat akun ini; proyek yang sudah ada tidak berubah.</p>`;

  showModal({
    title: isNew ? "Pengguna baru" : `Ubah pengguna ${user.username}`,
    subtitle: isNew
      ? "Akun buatan pemilik langsung aktif dan hanya melihat proyek serta cashflow miliknya sendiri."
      : "",
    submit: isNew ? "Buat pengguna" : "Simpan",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        name: data.get("name"),
        maxProjects: Number(data.get("maxProjects")) || 0,
      };
      if (String(data.get("password") || "")) payload.password = data.get("password");

      if (isNew) {
        await api("/users", {
          method: "POST",
          body: { ...payload, username: data.get("username") },
        });
      } else {
        await api(`/users/${user.id}`, { method: "PUT", body: payload });
      }
      await loadUsers();
      render();
      toast(isNew ? "Pengguna baru dibuat." : "Pengguna diperbarui.");
    },
  });
}

/* ------------------------------------------------------- cashflow perusahaan */

function cashflowView() {
  const period = ui.cashflow.period;
  const totals = cashflowTotals(period);
  const months = cashflowMonthly(period);
  const outflow = cashflowCategoryBreakdown("keluar", period);
  const inflow = cashflowCategoryBreakdown("masuk", period);
  const outflowShare = totals.masuk ? pct(totals.keluar, totals.masuk) : "—";

  return `
  <header class="page-head">
    <div>
      <h1>Cashflow Perusahaan</h1>
      <p>Cash in dan cash out internal PT. Diande Putra Mandiri — terpisah dari kas proyek</p>
    </div>
    <div class="head-actions">
      <button class="btn" data-action="export-cashflow">Ekspor Excel</button>
      <button class="btn primary" data-action="new-cashflow">+ Transaksi</button>
    </div>
  </header>

  <section class="kpis">
    ${kpi("Total cash in", rp(totals.masuk), `${periodLabel(period)} · ${totals.count} transaksi`)}
    ${kpi("Total cash out", rp(totals.keluar), totals.masuk ? `${outflowShare} dari cash in` : "Belum ada cash in pada periode ini")}
    ${kpi("Saldo kas perusahaan", rp(totals.net), "Cash in − cash out", totals.net < 0 ? "neg" : "pos")}
    ${kpi("Transaksi tercatat", totals.count, totals.last_date ? `Terakhir ${fmtDate(totals.last_date)}` : "Belum ada transaksi", totals.count ? "" : "muted")}
  </section>

  <section class="grid-2">
    <article class="card">
      <div class="card-head"><h2>Arus Kas Bulanan</h2></div>
      ${monthlyBarsHtml(months, { in: "Cash In", out: "Cash Out" })}
    </article>
    <article class="card">
      ${cashflowChartsHtml(period, outflow, inflow)}
    </article>
  </section>

  <article class="card">
    <div class="filters">
      <select data-action="cashflow-kind" aria-label="Filter jenis cashflow">
        <option value="">Semua jenis</option>
        <option value="masuk"${ui.cashflow.kind === "masuk" ? " selected" : ""}>Cash In</option>
        <option value="keluar"${ui.cashflow.kind === "keluar" ? " selected" : ""}>Cash Out</option>
      </select>
      <select data-action="cashflow-period" aria-label="Filter periode cashflow">${periodOptions(period)}</select>
      <input class="search" id="cashflow-search" type="search" placeholder="Cari kategori, keterangan, atau referensi…" value="${esc(ui.cashflow.search)}">
      <button class="btn" data-action="cashflow-reset">Reset</button>
    </div>
  </article>

  <article class="card" style="padding-top:10px">
    <div class="table-wrap">
      <table>
        <thead><tr><th>Tanggal</th><th>Kategori</th><th>Keterangan</th><th>Jenis</th><th class="num">Nominal</th><th>Referensi</th></tr></thead>
        <tbody id="cashflow-body">${cashflowRowsHtml()}</tbody>
      </table>
    </div>
  </article>

  <div class="ledger-foot">
    <span class="summary" id="cashflow-summary">${cashflowSummaryText()}</span>
    <div class="actions">
      <button class="btn" data-action="cashflow-edit-selected">Ubah</button>
      <button class="btn danger" data-action="cashflow-delete-selected">Hapus</button>
    </div>
  </div>`;
}

function renderCashflowRows() {
  const body = document.getElementById("cashflow-body");
  if (!body) return render();
  body.innerHTML = cashflowRowsHtml();
  const summary = document.getElementById("cashflow-summary");
  if (summary) summary.textContent = cashflowSummaryText();
}

/* Slider grafik cashflow: dot bisa diklik, grafik bisa digeser/di-drag. */

let cashflowChartObserver = null;

function setCashflowChartDots(index) {
  document.querySelectorAll(".chart-dot").forEach((dot) => {
    const active = Number(dot.dataset.index) === index;
    dot.classList.toggle("active", active);
    dot.setAttribute("aria-selected", String(active));
  });
}

function showCashflowChart(index) {
  const track = document.getElementById("cashflow-chart-track");
  if (!track) return;
  const next = Math.min(Math.max(Number(index) || 0, 0), track.children.length - 1);
  ui.cashflow.chart = next;
  setCashflowChartDots(next);
  const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  track.scrollTo({ left: next * track.clientWidth, behavior: smooth ? "smooth" : "auto" });
}

function initCashflowCarousel() {
  const track = document.getElementById("cashflow-chart-track");
  if (!track) return;
  const count = track.children.length;
  ui.cashflow.chart = Math.min(Math.max(ui.cashflow.chart || 0, 0), count - 1);

  const align = () => {
    track.scrollLeft = ui.cashflow.chart * track.clientWidth;
  };
  align();

  let frame = 0;
  track.addEventListener(
    "scroll",
    () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (!track.clientWidth) return;
        const index = Math.min(count - 1, Math.max(0, Math.round(track.scrollLeft / track.clientWidth)));
        if (index !== ui.cashflow.chart) {
          ui.cashflow.chart = index;
          setCashflowChartDots(index);
        }
      });
    },
    { passive: true },
  );

  track.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      showCashflowChart(ui.cashflow.chart + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      showCashflowChart(ui.cashflow.chart - 1);
    }
  });

  // Drag dengan mouse/pen; sentuhan sudah ditangani scroll native.
  let drag = null;
  track.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "touch" || event.button !== 0) return;
    drag = { startX: event.clientX, startLeft: track.scrollLeft, moved: false };
    track.classList.add("dragging");
    track.setPointerCapture(event.pointerId);
  });
  track.addEventListener("pointermove", (event) => {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    if (Math.abs(dx) > 4) drag.moved = true;
    if (drag.moved) track.scrollLeft = drag.startLeft - dx;
  });
  const endDrag = (event) => {
    if (!drag) return;
    const moved = drag.moved;
    drag = null;
    track.classList.remove("dragging");
    if (track.hasPointerCapture(event.pointerId)) track.releasePointerCapture(event.pointerId);
    if (moved) showCashflowChart(Math.round(track.scrollLeft / track.clientWidth));
  };
  track.addEventListener("pointerup", endDrag);
  track.addEventListener("pointercancel", endDrag);

  cashflowChartObserver?.disconnect();
  cashflowChartObserver = new ResizeObserver(align);
  cashflowChartObserver.observe(track);
}

const VIEWS = {
  overview: overviewView,
  project: projectView,
  ledger: ledgerView,
  projects: projectsView,
  categories: categoriesView,
  cashflow: cashflowView,
  assets: assetsView,
  users: usersView,
};

/* -------------------------------------------------------------------- modal */

const modal = document.getElementById("modal");

function showModal({ title, subtitle = "", body, submit = "Simpan", danger = false, onSubmit }) {
  modal.innerHTML = `
    <form class="modal-card" novalidate>
      <h2>${esc(title)}</h2>
      ${subtitle ? `<p class="modal-sub">${esc(subtitle)}</p>` : ""}
      ${body}
      <p class="form-error" hidden></p>
      <div class="modal-actions">
        <button type="button" class="btn" data-cancel>Batal</button>
        <button type="submit" class="btn ${danger ? "danger" : "primary"}">${esc(submit)}</button>
      </div>
    </form>`;

  const form = modal.querySelector("form");
  const error = form.querySelector(".form-error");
  const confirmButton = form.querySelector('button[type="submit"]');

  form.querySelector("[data-cancel]").addEventListener("click", () => modal.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.hidden = true;
    confirmButton.disabled = true;
    try {
      await onSubmit(form);
      modal.close();
    } catch (err) {
      error.textContent = err.message || "Gagal menyimpan data.";
      error.hidden = false;
    } finally {
      confirmButton.disabled = false;
    }
  });

  modal.showModal();
  return form;
}

function askConfirm({ title, message, confirm = "Hapus" }) {
  return new Promise((resolve) => {
    let answered = false;
    const settle = (value) => {
      if (answered) return;
      answered = true;
      resolve(value);
    };
    const form = showModal({
      title,
      body: `<p class="modal-text">${esc(message)}</p>`,
      submit: confirm,
      danger: true,
      onSubmit: async () => settle(true),
    });
    form.querySelector("[data-cancel]").addEventListener("click", () => settle(false), { once: true });
    modal.addEventListener("close", () => settle(false), { once: true });
  });
}

function field(label, input) {
  return `<div class="field"><label>${esc(label)}</label>${input}</div>`;
}

function textInput(name, value, placeholder = "", attrs = "") {
  return `<input type="text" name="${name}" id="f-${name}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${attrs}>`;
}

function openTransactionModal(transactionId = null, presetProject = null) {
  if (!db.projects.length) {
    toast("Tambahkan proyek terlebih dahulu sebelum mencatat transaksi.", "error");
    openProjectModal();
    return;
  }
  const trx = transactionId ? db.transactions.find((t) => t.id === Number(transactionId)) : null;
  const projectId = trx?.project_id ?? presetProject ?? ui.projectId ?? db.projects[0].id;
  const kind = trx?.kind ?? "pengeluaran";

  const body = `
    <div class="form-grid">
      <div class="field-row">
        ${field("Proyek", `<select name="project_id" id="f-project">${projectOptions(projectId)}</select>`)}
        ${field("Jenis", `<select name="kind" id="f-kind">
          <option value="pengeluaran"${kind === "pengeluaran" ? " selected" : ""}>Pengeluaran</option>
          <option value="pemasukan"${kind === "pemasukan" ? " selected" : ""}>Pemasukan</option>
        </select>`)}
      </div>
      ${field("Kategori", `<select name="category_id" id="f-category">${categoryOptions(kind, trx?.category_id)}</select>`)}
      <div class="field-row">
        ${field("Tanggal", `<input type="date" name="date" id="f-date" value="${trx?.date ?? todayIso()}">`)}
        ${field("Nominal", `<input type="text" name="amount" id="f-amount" data-money inputmode="numeric" value="${trx ? num(trx.amount) : ""}" placeholder="0">`)}
      </div>
      ${field("Keterangan", textInput("description", trx?.description ?? "", "Contoh: Pembelian besi beton 12 mm"))}
      ${field("No. referensi", textInput("ref", trx?.ref ?? "", "Opsional — nota / transfer / SPK"))}
    </div>`;

  const form = showModal({
    title: trx ? "Ubah transaksi" : "Transaksi baru",
    subtitle: "Nominal selalu positif; jenis transaksi menentukan arah arus kas.",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        project_id: Number(data.get("project_id")),
        category_id: Number(data.get("category_id")),
        kind: data.get("kind"),
        date: data.get("date"),
        amount: money(data.get("amount")),
        description: data.get("description"),
        ref: data.get("ref"),
      };
      if (!payload.category_id) throw new Error("Pilih kategori transaksi.");
      if (payload.amount <= 0) throw new Error("Nominal harus lebih besar dari nol.");
      if (trx) {
        await api(`/transactions/${trx.id}`, { method: "PUT", body: payload });
      } else {
        await api("/transactions", { method: "POST", body: payload });
      }
      await reload();
      toast(trx ? "Perubahan transaksi disimpan." : `Transaksi ${rp(payload.amount)} disimpan.`);
    },
  });

  const kindSelect = form.querySelector("#f-kind");
  const categorySelect = form.querySelector("#f-category");
  kindSelect.addEventListener("change", () => {
    categorySelect.innerHTML = categoryOptions(kindSelect.value, null);
  });
  form.querySelector("#f-amount")?.focus();
}

function openProjectModal(projectId = null) {
  const project = projectId ? projectById(projectId) : null;
  if (!project && projectId) {
    toast("Proyek tidak ditemukan.", "error");
    return;
  }
  const body = `
    <div class="form-grid">
      <div class="field-row">
        ${field("Kode proyek", textInput("code", project?.code ?? "", "Contoh: DJG"))}
        ${field("Status", `<select name="status" id="f-status">
          ${["Berjalan", "Perencanaan", "Selesai", "Ditunda", "Dibatalkan"]
            .map((s) => `<option value="${s}"${(project?.status ?? "Berjalan") === s ? " selected" : ""}>${s}</option>`)
            .join("")}
        </select>`)}
      </div>
      ${field("Nama proyek", textInput("name", project?.name ?? "", "Contoh: Proyek Gedung Kantor"))}
      ${field("Klien / pemberi kerja", textInput("client", project?.client ?? "", "Nama pemberi kerja"))}
      ${field("Lokasi", textInput("location", project?.location ?? "", "Kota / area pekerjaan"))}
      ${field("Anggaran", `<input type="text" name="budget" id="f-budget" data-money inputmode="numeric" value="${project?.budget ? num(project.budget) : ""}" placeholder="0">`)}
      <div class="field-row">
        ${field("Tanggal mulai", `<input type="date" name="start_date" id="f-start" value="${project?.start_date ?? todayIso()}">`)}
        ${field("Tanggal selesai", `<input type="date" name="end_date" id="f-end" value="${project?.end_date ?? todayIso()}">`)}
      </div>
      ${field("Catatan", textInput("note", project?.note ?? "", "Opsional"))}
    </div>`;

  showModal({
    title: project ? "Ubah proyek" : "Proyek baru",
    subtitle: "Satu proyek punya anggaran, periode, dan transaksi sendiri. Kode proyek harus unik.",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        code: data.get("code"),
        name: data.get("name"),
        client: data.get("client"),
        location: data.get("location"),
        budget: money(data.get("budget")),
        start_date: data.get("start_date") || null,
        end_date: data.get("end_date") || null,
        status: data.get("status"),
        note: data.get("note"),
      };
      if (!String(payload.code || "").trim() || !String(payload.name || "").trim()) {
        throw new Error("Kode dan nama proyek wajib diisi.");
      }
      if (payload.start_date && payload.end_date && payload.end_date < payload.start_date) {
        throw new Error("Tanggal selesai tidak boleh sebelum tanggal mulai.");
      }
      if (project) {
        await api(`/projects/${project.id}`, { method: "PUT", body: payload });
      } else {
        await api("/projects", { method: "POST", body: payload });
      }
      await reload();
      toast(project ? "Data proyek diperbarui." : `Proyek ${payload.name} dibuat.`);
    },
  });
}

function openCategoryModal(categoryId = null) {
  const category = categoryId ? categoryById(categoryId) : null;
  const body = `
    <div class="form-grid">
      ${field("Nama kategori", textInput("name", category?.name ?? "", "Contoh: Material & subkontraktor", "required"))}
      <div class="field-row">
        ${field("Kelompok arus kas", `<select name="grp" id="f-grp">
          ${["Operasional", "Investasi", "Pendanaan"]
            .map((g) => `<option value="${g}"${(category?.grp ?? "Operasional") === g ? " selected" : ""}>${g}</option>`)
            .join("")}
        </select>`)}
        ${field("Jenis", `<select name="kind" id="f-kind">
          <option value="pengeluaran"${(category?.kind ?? "pengeluaran") === "pengeluaran" ? " selected" : ""}>Pengeluaran</option>
          <option value="pemasukan"${category?.kind === "pemasukan" ? " selected" : ""}>Pemasukan</option>
        </select>`)}
      </div>
      <div class="field">
        <label>Warna</label>
        <div class="color-row">
          <input type="color" name="color" id="f-color" value="${(category?.color ?? "#2A3565").toUpperCase()}">
          <code id="f-color-hex">${(category?.color ?? "#2A3565").toUpperCase()}</code>
        </div>
      </div>
    </div>`;

  const form = showModal({
    title: category ? "Ubah kategori" : "Kategori baru",
    subtitle: "Setiap transaksi dikelompokkan ke satu kategori dan satu kelompok arus kas.",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        name: data.get("name"),
        grp: data.get("grp"),
        kind: data.get("kind"),
        color: data.get("color"),
      };
      if (!String(payload.name || "").trim()) throw new Error("Nama kategori wajib diisi.");
      if (category) {
        await api(`/categories/${category.id}`, { method: "PUT", body: payload });
      } else {
        await api("/categories", { method: "POST", body: payload });
      }
      await reload();
      toast(category ? "Kategori diperbarui." : `Kategori ${payload.name} dibuat.`);
    },
  });

  const color = form.querySelector("#f-color");
  color.addEventListener("input", () => {
    form.querySelector("#f-color-hex").textContent = color.value.toUpperCase();
  });
}

function openCashflowModal(cashflowId = null) {
  const row = cashflowId ? (db.cashflow || []).find((item) => item.id === Number(cashflowId)) : null;
  const kind = row?.kind ?? "masuk";
  const categories = [
    ...new Set([
      ...CASHFLOW_CATEGORIES,
      ...(db.cashflow || []).map((item) => item.category).filter(Boolean),
    ]),
  ];

  const body = `
    <div class="form-grid">
      <div class="field-row">
        ${field("Tanggal", `<input type="date" name="date" id="f-date" value="${row?.date ?? todayIso()}">`)}
        ${field("Jenis", `<select name="kind" id="f-kind">
          <option value="masuk"${kind === "masuk" ? " selected" : ""}>Cash In (uang masuk)</option>
          <option value="keluar"${kind === "keluar" ? " selected" : ""}>Cash Out (uang keluar)</option>
        </select>`)}
      </div>
      ${field(
        "Kategori",
        `<input type="text" name="category" id="f-category" list="cashflow-categories" value="${esc(row?.category ?? "")}" placeholder="Contoh: Operasional kantor">
        <datalist id="cashflow-categories">${categories.map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist>`,
      )}
      ${field("Nominal", `<input type="text" name="amount" id="f-amount" data-money inputmode="numeric" value="${row ? num(row.amount) : ""}" placeholder="0">`)}
      ${field("Keterangan", textInput("description", row?.description ?? "", "Contoh: Pembayaran gaji staf kantor"))}
      ${field("No. referensi", textInput("ref", row?.ref ?? "", "Opsional — bukti kas / transfer"))}
    </div>`;

  showModal({
    title: row ? "Ubah transaksi cashflow" : "Transaksi cashflow baru",
    subtitle: "Khusus kas perusahaan (bukan proyek). Nominal selalu positif; jenis menentukan arah cash in atau cash out.",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        date: data.get("date"),
        kind: data.get("kind"),
        category: data.get("category"),
        amount: money(data.get("amount")),
        description: data.get("description"),
        ref: data.get("ref"),
      };
      if (!payload.date) throw new Error("Tanggal wajib diisi.");
      if (payload.amount <= 0) throw new Error("Nominal harus lebih besar dari nol.");
      if (row) {
        await api(`/cashflow/${row.id}`, { method: "PUT", body: payload });
      } else {
        await api("/cashflow", { method: "POST", body: payload });
      }
      await reload();
      toast(row ? "Transaksi cashflow diperbarui." : `Transaksi ${cashflowKindLabel(payload.kind)} ${rp(payload.amount)} disimpan.`);
    },
  });
}

function openAssetModal(assetId = null) {
  const row = assetId ? (db.assets || []).find((item) => item.id === Number(assetId)) : null;
  const categories = [
    ...new Set([
      ...ASSET_CATEGORIES,
      ...(db.assets || []).map((item) => item.category).filter(Boolean),
    ]),
  ];

  const body = `
    <div class="form-grid">
      <div class="field-row">
        ${field("Kode aset", textInput("code", row?.code ?? "", "Opsional — mis. KND-01"))}
        ${field("Nama aset", textInput("name", row?.name ?? "", "Contoh: Mobil operasional"))}
      </div>
      <div class="field-row">
        ${field(
          "Kategori",
          `<input type="text" name="category" id="f-category" list="asset-categories" value="${esc(row?.category ?? "")}" placeholder="Contoh: Kendaraan">
          <datalist id="asset-categories">${categories.map((name) => `<option value="${esc(name)}"></option>`).join("")}</datalist>`,
        )}
        ${field("Lokasi", textInput("location", row?.location ?? "", "Opsional — mis. Kantor pusat"))}
      </div>
      <div class="field-row">
        ${field("Tanggal perolehan", `<input type="date" name="acquired_date" id="f-acquired_date" value="${row?.acquired_date ?? todayIso()}">`)}
        ${field("Status", `<select name="status" id="f-status">${ASSET_STATUSES.map((name) => `<option value="${name}"${(row?.status ?? "Aktif") === name ? " selected" : ""}>${name}</option>`).join("")}</select>`)}
      </div>
      <div class="field-row">
        ${field("Nilai perolehan", `<input type="text" name="cost" id="f-cost" data-money inputmode="numeric" value="${row ? num(row.cost) : ""}" placeholder="0">`)}
        ${field("Umur ekonomis (bulan)", `<input type="number" name="life_months" id="f-life_months" min="0" max="600" step="1" value="${row?.life_months ?? 60}">`)}
      </div>
      ${field("Keterangan", textInput("note", row?.note ?? "", "Opsional — nomor faktur, kondisi, dsb."))}
    </div>`;

  showModal({
    title: row ? "Ubah aset perusahaan" : "Aset perusahaan baru",
    subtitle:
      "Penyusutan memakai garis lurus: nilai perolehan ÷ umur ekonomis (bulan). Isi 0 bulan untuk aset yang tidak disusutkan, seperti tanah.",
    body,
    onSubmit: async (element) => {
      const data = new FormData(element);
      const payload = {
        code: data.get("code"),
        name: data.get("name"),
        category: data.get("category"),
        location: data.get("location"),
        acquired_date: data.get("acquired_date"),
        status: data.get("status"),
        cost: money(data.get("cost")),
        life_months: Number(data.get("life_months") || 0),
        note: data.get("note"),
      };
      if (!String(payload.name || "").trim()) throw new Error("Nama aset wajib diisi.");
      if (!payload.acquired_date) throw new Error("Tanggal perolehan wajib diisi.");
      if (payload.cost <= 0) throw new Error("Nilai perolehan harus lebih besar dari nol.");
      if (!Number.isInteger(payload.life_months) || payload.life_months < 0) {
        throw new Error("Umur ekonomis harus 0 bulan atau lebih.");
      }
      if (row) {
        await api(`/assets/${row.id}`, { method: "PUT", body: payload });
      } else {
        await api("/assets", { method: "POST", body: payload });
      }
      await reload();
      toast(row ? "Aset diperbarui." : `Aset ${payload.name} disimpan.`);
    },
  });
}

/* --------------------------------------------------------------- ekspor xlsx */

async function exportReport(payload) {
  const res = await fetch("/api/export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let message = "Gagal membuat laporan Excel.";
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      /* biarkan pesan bawaan */
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${payload.filename || "LamanKeuangan"}.xlsx`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  toast(`Laporan disimpan: ${link.download}`);
}

async function exportOverview() {
  const period = ui.period;
  const rows = filterTransactions({ period });
  const masuk = rows.filter((t) => t.kind === "pemasukan").reduce((sum, t) => sum + t.amount, 0);
  const keluar = rows.filter((t) => t.kind === "pengeluaran").reduce((sum, t) => sum + t.amount, 0);
  await exportReport({
    filename: `LamanKeuangan-Semua-Proyek-${period}`,
    sheetTitle: "Rekap Semua Proyek",
    title: `Rekap Keuangan Semua Proyek — ${periodLabel(period)}`,
    meta: `Semua proyek · Periode: ${periodLabel(period)}`,
    headers: ["Tanggal", "Proyek", "Kategori", "Keterangan", "Jenis", "Nominal", "Referensi"],
    rows: rows.map((t) => [
      fmtDate(t.date), t.project, t.category, t.description || "",
      t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran", t.amount, t.ref || "",
    ]),
    summary: [["Total pemasukan", masuk], ["Total pengeluaran", keluar], ["Saldo", masuk - keluar]],
    moneyCols: [5],
  });
}

async function exportProject() {
  const project = projectById(ui.projectId);
  if (!project) return;
  const period = ui.period;
  const rows = filterTransactions({ projectId: project.id, period });
  const totals = projectTotals(project.id, period);
  await exportReport({
    filename: `LamanKeuangan-${slug(project.name) || "Proyek"}-${period}`,
    sheetTitle: "Rekap Proyek",
    title: `${project.name} — Rekap Keuangan`,
    meta: `${project.code} · ${project.name} · Periode: ${periodLabel(period)}`,
    headers: ["Tanggal", "Kategori", "Keterangan", "Jenis", "Nominal", "Referensi"],
    rows: rows.map((t) => [
      fmtDate(t.date), t.category, t.description || "",
      t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran", t.amount, t.ref || "",
    ]),
    summary: [
      ["Anggaran", Number(project.budget) || 0],
      ["Total pemasukan", totals.masuk],
      ["Total pengeluaran", totals.keluar],
      ["Saldo kas", totals.net],
    ],
    moneyCols: [4],
  });
}

async function exportLedger() {
  const rows = ledgerRows();
  const project = ui.ledger.projectId ? projectById(ui.ledger.projectId) : null;
  const masuk = rows.filter((t) => t.kind === "pemasukan").reduce((sum, t) => sum + t.amount, 0);
  const keluar = rows.filter((t) => t.kind === "pengeluaran").reduce((sum, t) => sum + t.amount, 0);
  await exportReport({
    filename: project ? `LamanKeuangan-Buku-Kas-Proyek-${slug(project.name)}` : "LamanKeuangan-Buku-Kas-Proyek",
    sheetTitle: "Buku Kas Proyek",
    title: project ? `Buku Kas Proyek — ${project.name}` : "Buku Kas Proyek — Semua Proyek",
    meta: `${project ? `${project.code} · ${project.name}` : "Semua proyek"} · Periode: ${periodLabel(ui.ledger.period)}`,
    headers: ["Tanggal", "Proyek", "Kategori", "Keterangan", "Jenis", "Nominal", "Referensi"],
    rows: rows.map((t) => [
      fmtDate(t.date), t.project, t.category, t.description || "",
      t.kind === "pemasukan" ? "Pemasukan" : "Pengeluaran", t.amount, t.ref || "",
    ]),
    summary: [["Total pemasukan", masuk], ["Total pengeluaran", keluar], ["Saldo", masuk - keluar]],
    moneyCols: [5],
  });
}

async function exportCashflow() {
  const rows = cashflowRows();
  const totals = cashflowTotals(ui.cashflow.period);
  await exportReport({
    filename: `LamanKeuangan-Cashflow-Perusahaan-${ui.cashflow.period}`,
    sheetTitle: "Cashflow Perusahaan",
    title: `Cashflow Perusahaan — ${periodLabel(ui.cashflow.period)}`,
    meta: `PT. Diande Putra Mandiri · Kas perusahaan (non-proyek) · Periode: ${periodLabel(ui.cashflow.period)}`,
    headers: ["Tanggal", "Kategori", "Keterangan", "Jenis", "Nominal", "Referensi"],
    rows: rows.map((row) => [
      fmtDate(row.date),
      row.category || "Lainnya",
      row.description || "",
      cashflowKindLabel(row.kind),
      row.amount,
      row.ref || "",
    ]),
    summary: [
      ["Total cash in", totals.masuk],
      ["Total cash out", totals.keluar],
      ["Saldo kas perusahaan", totals.net],
    ],
    moneyCols: [4],
  });
}

/* -------------------------------------------------------------------- toast */

let toastTimer = null;
function toast(message, tone = "ok") {
  const element = document.getElementById("toast");
  element.textContent = message;
  element.className = `toast show${tone === "error" ? " error" : ""}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.className = "toast";
  }, 4200);
}

/* ------------------------------------------------------------------ render */

function render() {
  document.getElementById("view").innerHTML = VIEWS[ui.view]();
  document.querySelectorAll(".nav a").forEach((link) => {
    link.classList.toggle("active", link.dataset.route === ui.view);
  });
  document.getElementById("stat-count").textContent = num(db.transactions.length);
  const limit = me && me.role !== "owner" && Number(me.maxProjects) > 0 ? ` / ${me.maxProjects}` : "";
  document.getElementById("stat-projects").textContent = `${db.projects.length}${limit} proyek`;
  initCashflowCarousel();
}

function renderLedgerRows() {
  const body = document.getElementById("ledger-body");
  if (!body) return render();
  body.innerHTML = ledgerRowsHtml();
  const summary = document.getElementById("ledger-summary");
  if (summary) summary.textContent = ledgerSummaryHtml();
}

/* ------------------------------------------------------------------ aksi */

function selectedTransactionId() {
  return ui.ledger.selected;
}

async function handleAction(action, element) {
  const id = element.dataset.id ? Number(element.dataset.id) : null;

  switch (action) {
    case "logout":
      await api("/logout", { method: "POST" }).catch(() => {});
      location.replace("/login");
      return;

    case "change-photo": {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = "image/png,image/jpeg,image/webp";
      picker.addEventListener("change", async () => {
        const file = picker.files?.[0];
        if (!file) return;
        try {
          const photo = await resizePhoto(file);
          const account = await api("/me", { method: "PUT", body: { photo } });
          applyAccount(account);
          render();
          toast("Foto profil diperbarui.");
        } catch (err) {
          toast(err.message, "error");
        }
      });
      picker.click();
      return;
    }

    case "new-user":
      return openUserModal();

    case "edit-user":
      if (!id) return toast("Pilih satu pengguna terlebih dahulu.", "error");
      return openUserModal(id);

    case "approve-user": {
      const user = state.users.find((u) => u.id === id);
      if (!user) return;
      try {
        await api(`/users/${id}`, { method: "PUT", body: { status: "active" } });
        await loadUsers();
        render();
        toast(`Akun ${user.username} disetujui.`);
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "reject-user": {
      const user = state.users.find((u) => u.id === id);
      if (!user) return;
      const yes = await askConfirm({
        title: "Tolak pendaftaran",
        message: `Tolak dan hapus akun "${user.username}"? Pendaftar perlu mendaftar ulang untuk mencoba lagi.`,
      });
      if (!yes) return;
      try {
        await api(`/users/${id}`, { method: "DELETE" });
        await loadUsers();
        render();
        toast("Pendaftaran ditolak dan akun dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "delete-user": {
      if (!id) return toast("Pilih satu pengguna terlebih dahulu.", "error");
      const user = state.users.find((u) => u.id === id);
      if (!user) return;
      const yes = await askConfirm({
        title: "Hapus pengguna",
        message: `Hapus akun "${user.username}"? Proyek dan cashflow miliknya harus dihapus lebih dahulu.`,
      });
      if (!yes) return;
      try {
        await api(`/users/${id}`, { method: "DELETE" });
        await loadUsers();
        render();
        toast("Pengguna dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "open-project":
      if (!id) return toast("Pilih satu proyek terlebih dahulu.", "error");
      location.hash = `#/project/${id}`;
      return;

    case "open-ledger":
      if (!id) return toast("Pilih satu proyek terlebih dahulu.", "error");
      location.hash = `#/ledger/${id}`;
      return;

    case "new-project":
      return openProjectModal();

    case "edit-project":
      if (!id) return toast("Pilih satu proyek terlebih dahulu.", "error");
      return openProjectModal(id);

    case "delete-project": {
      if (!id) return toast("Pilih satu proyek terlebih dahulu.", "error");
      const project = projectById(id);
      if (!project) return;
      const count = db.transactions.filter((t) => t.project_id === id).length;
      const detail = count ? ` ${count} transaksi proyek ini ikut terhapus.` : "";
      const yes = await askConfirm({ title: "Hapus proyek", message: `Hapus proyek "${project.name}"?${detail}` });
      if (!yes) return;
      try {
        await api(`/projects/${id}`, { method: "DELETE" });
        if (ui.projectId === id) ui.projectId = null;
        if (ui.ledger.projectId === id) ui.ledger.projectId = null;
        if (ui.projectSelected === id) ui.projectSelected = null;
        await reload();
        toast("Proyek dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "select-project-row":
      ui.projectSelected = id;
      return render();

    case "new-category":
      return openCategoryModal();

    case "edit-category":
      if (!id) return toast("Pilih satu kategori terlebih dahulu.", "error");
      return openCategoryModal(id);

    case "delete-category": {
      if (!id) return toast("Pilih satu kategori terlebih dahulu.", "error");
      const category = categoryById(id);
      if (!category) return;
      const yes = await askConfirm({ title: "Hapus kategori", message: `Hapus kategori "${category.name}"?` });
      if (!yes) return;
      try {
        await api(`/categories/${id}`, { method: "DELETE" });
        if (ui.categorySelected === id) ui.categorySelected = null;
        await reload();
        toast("Kategori dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "select-category":
      ui.categorySelected = id;
      return render();

    case "new-transaction":
      return openTransactionModal(null, ui.view === "ledger" ? ui.ledger.projectId : ui.projectId);

    case "select-transaction":
      ui.ledger.selected = id;
      document.querySelectorAll("#ledger-body tr").forEach((row) => {
        row.classList.toggle("selected", Number(row.dataset.id) === id);
      });
      return;

    case "edit-selected": {
      const trxId = selectedTransactionId();
      if (!trxId) return toast("Pilih satu transaksi terlebih dahulu.", "error");
      return openTransactionModal(trxId);
    }

    case "delete-selected": {
      const trxId = selectedTransactionId();
      if (!trxId) return toast("Pilih satu transaksi terlebih dahulu.", "error");
      const trx = db.transactions.find((t) => t.id === trxId);
      if (!trx) return;
      const yes = await askConfirm({
        title: "Hapus transaksi",
        message: `Hapus transaksi "${trx.description || "tanpa keterangan"}" sebesar ${rp(trx.amount)}?`,
      });
      if (!yes) return;
      try {
        await api(`/transactions/${trxId}`, { method: "DELETE" });
        ui.ledger.selected = null;
        await reload();
        toast("Transaksi dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return;
    }

    case "ledger-scope-clear":
      ui.ledger.projectId = null;
      ui.ledger.selected = null;
      location.hash = "#/ledger";
      return;

    case "ledger-reset":
      Object.assign(ui.ledger, { categoryId: "", kind: "", period: "all", search: "", selected: null });
      return render();

    case "export-overview":
      return exportOverview();

    case "export-project":
      return exportProject();

    case "export-ledger":
      return exportLedger();

    case "new-cashflow":
      return openCashflowModal();

    case "select-cashflow":
      ui.cashflow.selected = id;
      document.querySelectorAll("#cashflow-body tr").forEach((row) => {
        row.classList.toggle("selected", Number(row.dataset.id) === id);
      });
      return undefined;

    case "cashflow-edit-selected": {
      const cashflowId = ui.cashflow.selected;
      if (!cashflowId) return toast("Pilih satu transaksi cashflow terlebih dahulu.", "error");
      return openCashflowModal(cashflowId);
    }

    case "cashflow-delete-selected": {
      const cashflowId = ui.cashflow.selected;
      if (!cashflowId) return toast("Pilih satu transaksi cashflow terlebih dahulu.", "error");
      const row = (db.cashflow || []).find((item) => item.id === cashflowId);
      if (!row) return undefined;
      const yes = await askConfirm({
        title: "Hapus transaksi cashflow",
        message: `Hapus ${cashflowKindLabel(row.kind)} ${rp(row.amount)} — "${row.description || row.category || "tanpa keterangan"}"?`,
      });
      if (!yes) return undefined;
      try {
        await api(`/cashflow/${cashflowId}`, { method: "DELETE" });
        ui.cashflow.selected = null;
        await reload();
        toast("Transaksi cashflow dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return undefined;
    }

    case "cashflow-reset":
      Object.assign(ui.cashflow, { kind: "", period: "all", search: "", selected: null });
      return render();

    case "cashflow-chart":
      return showCashflowChart(Number(element.dataset.index));

    case "export-cashflow":
      return exportCashflow();

    case "new-asset":
      return openAssetModal();

    case "select-asset":
      ui.assets.selected = id;
      document.querySelectorAll("#asset-body tr").forEach((row) => {
        row.classList.toggle("selected", Number(row.dataset.id) === id);
      });
      return undefined;

    case "asset-edit-selected": {
      const assetId = ui.assets.selected;
      if (!assetId) return toast("Pilih satu aset terlebih dahulu.", "error");
      return openAssetModal(assetId);
    }

    case "asset-delete-selected": {
      const assetId = ui.assets.selected;
      if (!assetId) return toast("Pilih satu aset terlebih dahulu.", "error");
      const asset = (db.assets || []).find((item) => item.id === assetId);
      if (!asset) return undefined;
      const yes = await askConfirm({
        title: "Hapus aset",
        message: `Hapus aset "${asset.name}"? Catatan nilainya ikut hilang.`,
      });
      if (!yes) return undefined;
      try {
        await api(`/assets/${assetId}`, { method: "DELETE" });
        ui.assets.selected = null;
        await reload();
        toast("Aset dihapus.");
      } catch (err) {
        toast(err.message, "error");
      }
      return undefined;
    }

    case "asset-reset":
      Object.assign(ui.assets, { category: "", status: "", search: "", selected: null });
      return render();

    default:
      return undefined;
  }
}

document.addEventListener("click", (event) => {
  const element = event.target.closest("[data-action]");
  if (!element) return;
  const action = element.dataset.action;
  if (["period", "select-project", "ledger-project", "ledger-category", "ledger-kind", "ledger-period", "cashflow-kind", "cashflow-period"].includes(action)) {
    return; // ditangani pada event change
  }
  event.preventDefault();
  Promise.resolve(handleAction(action, element)).catch((err) => toast(err.message, "error"));
});

document.addEventListener("change", (event) => {
  const element = event.target.closest("[data-action]");
  if (!element) return;
  const action = element.dataset.action;

  if (action === "period") {
    ui.period = element.value;
    return render();
  }
  if (action === "select-project") {
    const id = Number(element.value);
    if (id) {
      ui.projectId = id;
      location.hash = `#/project/${id}`;
    }
    return;
  }
  if (action === "ledger-project") {
    ui.ledger.projectId = element.value ? Number(element.value) : null;
    ui.ledger.selected = null;
    return render();
  }
  if (action === "ledger-category") {
    ui.ledger.categoryId = element.value;
    return renderLedgerRows();
  }
  if (action === "ledger-kind") {
    ui.ledger.kind = element.value;
    return renderLedgerRows();
  }
  if (action === "ledger-period") {
    ui.ledger.period = element.value;
    return renderLedgerRows();
  }
  if (action === "cashflow-kind") {
    ui.cashflow.kind = element.value;
    ui.cashflow.selected = null;
    return renderCashflowRows();
  }
  if (action === "cashflow-period") {
    ui.cashflow.period = element.value;
    ui.cashflow.selected = null;
    return render();
  }
  if (action === "asset-category") {
    ui.assets.category = element.value;
    ui.assets.selected = null;
    return renderAssetsRows();
  }
  if (action === "asset-status") {
    ui.assets.status = element.value;
    ui.assets.selected = null;
    return renderAssetsRows();
  }
});

document.addEventListener("input", (event) => {
  const element = event.target;
  if (element.matches("[data-money]")) {
    const digits = element.value.replace(/\D/g, "");
    element.value = digits ? num(Number(digits)) : "";
    return;
  }
  if (element.id === "ledger-search") {
    ui.ledger.search = element.value;
    renderLedgerRows();
  }
  if (element.id === "cashflow-search") {
    ui.cashflow.search = element.value;
    renderCashflowRows();
  }
  if (element.id === "asset-search") {
    ui.assets.search = element.value;
    renderAssetsRows();
  }
});

/* Penting: formatter nominal di atas berjalan setelah input, jadi kursor tetap
   di akhir angka. Data dibaca ulang dari nilai saat submit. */

/* ------------------------------------------------------------- gulung menu */

const NAV_PROJECT_KEY = "lk.navProjectOpen";
const PROJECT_VIEWS = new Set(["overview", "project", "ledger", "projects", "categories"]);

function setProjectNav(open, persist = true) {
  const toggle = document.getElementById("nav-project-toggle");
  const group = document.getElementById("nav-project");
  if (!toggle || !group) return;
  toggle.setAttribute("aria-expanded", String(open));
  group.hidden = !open;
  if (persist) {
    try {
      localStorage.setItem(NAV_PROJECT_KEY, open ? "1" : "0");
    } catch {
      /* localStorage bisa diblokir browser; cukup pakai status sesi ini */
    }
  }
}

function initProjectNav() {
  const toggle = document.getElementById("nav-project-toggle");
  if (!toggle) return;
  let open = true;
  try {
    open = localStorage.getItem(NAV_PROJECT_KEY) !== "0";
  } catch {
    /* biarkan terbuka */
  }
  setProjectNav(open, false);
  toggle.addEventListener("click", () => {
    setProjectNav(toggle.getAttribute("aria-expanded") !== "true");
  });
}

function initMobileNav() {
  const sidebar = document.querySelector(".sidebar");
  const burger = document.getElementById("nav-burger");
  const nav = document.getElementById("main-nav");
  if (!sidebar || !burger) return;

  const setOpen = (open) => {
    sidebar.classList.toggle("nav-open", open);
    burger.setAttribute("aria-expanded", String(open));
    burger.setAttribute("aria-label", open ? "Tutup menu" : "Buka menu");
  };

  burger.addEventListener("click", () => setOpen(!sidebar.classList.contains("nav-open")));
  if (nav) {
    nav.addEventListener("click", (event) => {
      if (event.target.closest("a")) setOpen(false);
    });
  }
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") setOpen(false);
  });
}

/* ------------------------------------------------------------------ router */

function routeFromHash(autoOpenGroups = false) {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  /* Tanpa hash, aplikasi langsung membuka cashflow perusahaan. */
  const name = parts[0] || "cashflow";
  ui.view = Object.hasOwn(VIEWS, name) ? name : "cashflow";

  if (ui.view === "project") {
    const id = Number(parts[1]);
    if (id && projectById(id)) ui.projectId = id;
  }
  if (ui.view === "ledger") {
    const id = parts[1] ? Number(parts[1]) : null;
    ui.ledger.projectId = id && projectById(id) ? id : null;
    ui.ledger.selected = null;
  }
  if (ui.view === "cashflow") {
    ui.cashflow.selected = null;
  }
  if (ui.view === "assets") {
    ui.assets.selected = null;
  }
  /* Saat pindah halaman, jangan biarkan halaman proyek aktif tersembunyi di balik
     menu tergulung. Pemuatan ulang tetap memakai pilihan pengguna. */
  if (autoOpenGroups && PROJECT_VIEWS.has(ui.view)) setProjectNav(true);
  if (ui.view === "users" && me?.role === "owner") {
    loadUsers()
      .then(render)
      .catch((err) => toast(err.message, "error"));
  }
  render();
}

async function boot() {
  try {
    applyAccount(await api("/me"));
  } catch (err) {
    /* api() sudah mengalihkan ke /login bila sesi tidak sah. */
    document.getElementById("view").innerHTML = `<div class="empty-state">
      <strong>Perlu masuk</strong>
      <span>${esc(err.message)}</span>
    </div>`;
    return;
  }
  try {
    db = await api("/data");
    if (db.account) applyAccount(db.account);
  } catch (err) {
    document.getElementById("view").innerHTML = `<div class="empty-state">
      <strong>Tidak bisa memuat data</strong>
      <span>${esc(err.message)}</span>
      <span>Pastikan server LamanKeuangan berjalan.</span>
    </div>`;
    return;
  }
  initProjectNav();
  initMobileNav();
  window.addEventListener("hashchange", () => routeFromHash(true));
  if (!location.hash) location.replace("#/cashflow");
  routeFromHash();
  if (me?.role === "owner") loadUsers().catch(() => {});
}

boot();
