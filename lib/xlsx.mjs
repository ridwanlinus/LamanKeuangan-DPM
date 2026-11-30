/**
 * Penulis berkas .xlsx tanpa dependensi.
 *
 * Hanya memakai metode "store" pada ZIP (tanpa kompresi) dan inline string,
 * sehingga cukup untuk laporan LamanKeuangan: kop perusahaan, judul, tabel
 * berwarna, filter, angka rupiah, dan ringkasan total.
 */

import { Buffer } from "node:buffer";

const NAVY = "2A3565";
const LIGHT = "F4F5F9";
const BORDER = "E1E4ED";
const MUTED = "7A8496";
const TEXT = "3C465A";
const INK = "1B2334";

export const COMPANY = "PT. DIANDE PUTRA MANDIRI";
export const COMPANY_TAGLINE =
  "Jasa Konstruksi, Pekerjaan Tanah, Angkutan Darat & Penyewaan Peralatan";
export const COMPANY_ADDRESS =
  "Jl. Sodong Raya No. 6, Cipinang, Pulogadung, Jakarta Timur 13240";
export const COMPANY_CONTACT =
  "Telp. 0812-1116-6224 · diandeputramandiri.com@gmail.com · diandeputramandiri.vercel.app";
export const APP_NAME = "LamanKeuangan ERP";
export const APP_TAGLINE = "Sistem Informasi Manajemen Keuangan";

const HEAD_ROW = 10; // baris 1-9 adalah kop dan judul laporan

/* --------------------------------------------------------------------- ZIP */

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i += 1) c = (c >>> 8) ^ CRC_TABLE[(c ^ buf[i]) & 0xff];
  return (c ^ -1) >>> 0;
}

function dosStamp(date = new Date()) {
  return {
    time:
      ((date.getHours() & 0x1f) << 11) |
      ((date.getMinutes() & 0x3f) << 5) |
      (Math.floor(date.getSeconds() / 2) & 0x1f),
    date:
      (((date.getFullYear() - 1980) & 0x7f) << 9) |
      (((date.getMonth() + 1) & 0x0f) << 5) |
      (date.getDate() & 0x1f),
  };
}

function zipStore(entries) {
  const stamp = dosStamp();
  const chunks = [];
  const central = [];
  let offset = 0;

  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nama file UTF-8
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(stamp.time, 10);
    local.writeUInt16LE(stamp.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, name, data);

    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(20, 4);
    dir.writeUInt16LE(20, 6);
    dir.writeUInt16LE(0x0800, 8);
    dir.writeUInt16LE(0, 10);
    dir.writeUInt16LE(stamp.time, 12);
    dir.writeUInt16LE(stamp.date, 14);
    dir.writeUInt32LE(crc, 16);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt32LE(data.length, 24);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt16LE(0, 30);
    dir.writeUInt16LE(0, 32);
    dir.writeUInt16LE(0, 34);
    dir.writeUInt16LE(0, 36);
    dir.writeUInt32LE(0, 38);
    dir.writeUInt32LE(offset, 42);
    central.push(dir, name);

    offset += local.length + name.length + data.length;
  }

  const dirBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(dirBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, dirBuf, eocd]);
}

/* ------------------------------------------------------------------ styles */

const FONTS = [
  { size: 11, color: TEXT }, // 0
  { size: 14, bold: true, color: NAVY }, // 1 kop perusahaan
  { size: 8, color: MUTED }, // 2 baris kecil
  { size: 13, bold: true, color: NAVY }, // 3 judul laporan
  { size: 9, bold: true, color: TEXT }, // 4 nama aplikasi
  { size: 9, bold: true, color: "FFFFFF", name: "Calibri" }, // 5 header tabel
  { size: 9, color: TEXT }, // 6 isi tabel
  { size: 9, bold: true, color: NAVY }, // 7 label ringkasan
  { size: 9, bold: true, color: INK }, // 8 nilai ringkasan
  { size: 14, bold: true, color: "FFFFFF" }, // 9 blok logo
];

const FILLS = [{}, {}, { color: NAVY }, { color: LIGHT }, { color: "FFFFFF" }];
const BORDERS = [
  {},
  { bottom: { style: "hair", color: BORDER } },
  { bottom: { style: "thin", color: BORDER } },
];

// font, fill, border, numFmt, align
const XFS = [
  { font: 0 },
  { font: 1, align: "left" },
  { font: 2, align: "left" },
  { font: 3, align: "left" },
  { font: 4, align: "left" },
  { font: 5, fill: 2, border: 1, align: "left" },
  { font: 6, border: 1, numFmt: 164, align: "right" },
  { font: 6, border: 1, align: "left" },
  { font: 6, fill: 3, border: 1, numFmt: 164, align: "right" },
  { font: 6, fill: 3, border: 1, align: "left" },
  { font: 7, align: "right" },
  { font: 8, numFmt: 164, align: "right" },
  { font: 8, align: "right" },
  { font: 9, fill: 2, align: "center" },
  { fill: 2 },
];

const XF = {
  default: 0,
  company: 1,
  meta: 2,
  title: 3,
  app: 4,
  header: 5,
  money: 6,
  text: 7,
  moneyBand: 8,
  textBand: 9,
  summaryLabel: 10,
  summaryMoney: 11,
  summaryText: 12,
  logo: 13,
  navyBar: 14,
};

function esc(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fontXml(font) {
  const attrs = [];
  if (font.name) attrs.push(`<name val="${esc(font.name)}"/>`);
  attrs.push(`<sz val="${font.size}"/>`);
  if (font.color) attrs.push(`<color rgb="FF${font.color}"/>`);
  if (font.bold) attrs.push("<b/>");
  return `<font>${attrs.join("")}</font>`;
}

function stylesXml() {
  const fonts = FONTS.map(fontXml).join("");
  const fills = FILLS.map((fill, index) => {
    if (!fill.color) return index === 0 ? '<fill><patternFill patternType="none"/></fill>' : '<fill><patternFill patternType="gray125"/></fill>';
    return `<fill><patternFill patternType="solid"><fgColor rgb="FF${fill.color}"/><bgColor indexed="64"/></patternFill></fill>`;
  }).join("");

  const borders = BORDERS.map((border) => {
    if (!border.bottom) return "<border/>";
    return (
      `<border><left/><right/>` +
      `<top/><bottom style="${border.bottom.style}"><color rgb="FF${border.bottom.color}"/></bottom><diagonal/></border>`
    );
  }).join("");

  const xfs = XFS.map((xf) => {
    const align = xf.align
      ? `<alignment horizontal="${xf.align}" vertical="center" wrapText="0"/>`
      : '<alignment vertical="center"/>';
    return (
      `<xf numFmtId="${xf.numFmt || 0}" fontId="${xf.font || 0}" fillId="${xf.fill || 0}" ` +
      `borderId="${xf.border || 0}" xfId="0" applyFont="1" applyFill="1" applyBorder="1" ` +
      `applyAlignment="1"${xf.numFmt ? ' applyNumberFormat="1"' : ""}>${align}</xf>`
    );
  }).join("");

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>` +
    `<fonts count="${FONTS.length}">${fonts}</fonts>` +
    `<fills count="${FILLS.length}">${fills}</fills>` +
    `<borders count="${BORDERS.length}">${borders}</borders>` +
    `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
    `<cellXfs count="${XFS.length}">${xfs}</cellXfs>` +
    `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
    `</styleSheet>`
  );
}

/* ------------------------------------------------------------------- sheet */

function colLetter(index) {
  let n = index;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function cellXml(ref, style, value) {
  if (value === null || value === undefined || value === "") {
    return `<c r="${ref}" s="${style}"/>`;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return `<c r="${ref}" s="${style}"><v>${value}</v></c>`;
  }
  return `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`;
}

function blankCell(ref, style) {
  return `<c r="${ref}" s="${style}"/>`;
}

/** Tulis satu baris; sel pertama berisi nilai, sisanya kosong dengan gaya sama. */
function mergedRow(row, fromCol, toCol, value, style) {
  const cells = [cellXml(`${colLetter(fromCol)}${row}`, style, value)];
  for (let col = fromCol + 1; col <= toCol; col += 1) {
    cells.push(blankCell(`${colLetter(col)}${row}`, style));
  }
  return cells.join("");
}

function widths(headers, rows, totalCols) {
  const sizes = [];
  for (let col = 1; col <= totalCols; col += 1) {
    const values = [headers[col - 1] ?? ""];
    for (const row of rows) values.push(row[col - 1] ?? "");
    const longest = values.reduce((max, value) => Math.max(max, String(value ?? "").length), 0);
    sizes.push(Math.min(46, Math.max(12, longest + 3)));
  }
  return sizes.map((size, index) => `<col min="${index + 1}" max="${index + 1}" width="${size}" customWidth="1"/>`).join("");
}

/**
 * Tulis laporan bergaya LamanKeuangan: kop DPM, judul, tabel berwarna,
 * filter otomatis, pembekuan header, dan ringkasan total.
 * @returns {Buffer}
 */
export function reportXlsx({
  title,
  headers = [],
  rows = [],
  summary = [],
  moneyCols = [],
  meta = "",
  sheetTitle = "Laporan",
} = {}) {
  const totalCols = Math.max(4, headers.length);
  const lastCol = colLetter(totalCols);
  const moneySet = new Set(moneyCols);
  const sheetName = String(sheetTitle || "Laporan").replace(/[\\/?*[\]:]/g, "-").slice(0, 31) || "Laporan";
  const stamp = new Date();

  const rowXml = [];
  const merges = ["A1:A4", `B1:${lastCol}1`, `B2:${lastCol}2`, `B3:${lastCol}3`, `B4:${lastCol}4`,
    `A5:${lastCol}5`, `A6:${lastCol}6`, `A7:${lastCol}7`, `A8:${lastCol}8`];

  rowXml.push(`<row r="1" ht="19" customHeight="1">${mergedRow(1, 1, 1, "DPM", XF.logo)}${mergedRow(1, 2, totalCols, COMPANY, XF.company)}</row>`);
  rowXml.push(`<row r="2" ht="12" customHeight="1">${mergedRow(2, 1, 1, "", XF.logo)}${mergedRow(2, 2, totalCols, COMPANY_TAGLINE, XF.meta)}</row>`);
  rowXml.push(`<row r="3" ht="12" customHeight="1">${mergedRow(3, 1, 1, "", XF.logo)}${mergedRow(3, 2, totalCols, COMPANY_ADDRESS, XF.meta)}</row>`);
  rowXml.push(`<row r="4" ht="12" customHeight="1">${mergedRow(4, 1, 1, "", XF.logo)}${mergedRow(4, 2, totalCols, COMPANY_CONTACT, XF.meta)}</row>`);
  rowXml.push(`<row r="5" ht="4" customHeight="1">${mergedRow(5, 1, totalCols, "", XF.navyBar)}</row>`);
  rowXml.push(`<row r="6" ht="24" customHeight="1">${mergedRow(6, 1, totalCols, title, XF.title)}</row>`);
  rowXml.push(`<row r="7" ht="14" customHeight="1">${mergedRow(7, 1, totalCols, `${APP_NAME} · ${APP_TAGLINE}`, XF.app)}</row>`);

  const stampText = stamp.toLocaleString("id-ID", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  rowXml.push(`<row r="8" ht="12" customHeight="1">${mergedRow(8, 1, totalCols, meta ? `${meta}  ·  Dicetak ${stampText}` : `Dicetak ${stampText}`, XF.meta)}</row>`);
  rowXml.push(`<row r="9" ht="8" customHeight="1"></row>`);

  const headerCells = headers
    .map((header, index) => cellXml(`${colLetter(index + 1)}${HEAD_ROW}`, XF.header, header))
    .join("");
  rowXml.push(`<row r="${HEAD_ROW}" ht="22" customHeight="1">${headerCells}</row>`);

  rows.forEach((row, rowIndex) => {
    const rowNumber = HEAD_ROW + 1 + rowIndex;
    const band = rowNumber % 2 === 0;
    const cells = headers
      .map((_, colIndex) => {
        const value = row[colIndex] ?? "";
        const style = moneySet.has(colIndex)
          ? (band ? XF.moneyBand : XF.money)
          : (band ? XF.textBand : XF.text);
        return cellXml(`${colLetter(colIndex + 1)}${rowNumber}`, style, value);
      })
      .join("");
    rowXml.push(`<row r="${rowNumber}">${cells}</row>`);
  });

  const valueCol = moneyCols.length ? Math.max(...moneyCols) + 1 : 2;
  let summaryRow = HEAD_ROW + rows.length + 3;
  for (const [label, value] of summary) {
    if (valueCol > 2) {
      merges.push(`A${summaryRow}:${colLetter(valueCol - 1)}${summaryRow}`);
    }
    const cells = [cellXml(`A${summaryRow}`, XF.summaryLabel, label)];
    for (let col = 2; col < valueCol; col += 1) cells.push(blankCell(`${colLetter(col)}${summaryRow}`, XF.default));
    const numeric = typeof value === "number" && Number.isFinite(value);
    cells.push(cellXml(`${colLetter(valueCol)}${summaryRow}`, numeric ? XF.summaryMoney : XF.summaryText, value));
    rowXml.push(`<row r="${summaryRow}">${cells.join("")}</row>`);
    summaryRow += 1;
  }

  const lastDataRow = HEAD_ROW + Math.max(0, rows.length);
  const paneRow = HEAD_ROW + 1;
  const sheetXml =
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView showGridLines="0" workbookViewId="0">` +
    `<pane ySplit="${HEAD_ROW}" topLeftCell="A${paneRow}" activePane="bottomLeft" state="frozen"/>` +
    `</sheetView></sheetViews>` +
    `<sheetFormatPr defaultRowHeight="15"/>` +
    `<cols>${widths(headers, rows, totalCols)}</cols>` +
    `<sheetData>${rowXml.join("")}</sheetData>` +
    `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>` +
    `<autoFilter ref="A${HEAD_ROW}:${colLetter(headers.length)}${lastDataRow}"/>` +
    `<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>` +
    `<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>` +
    `</worksheet>`;

  return zipStore([
    {
      name: "[Content_Types].xml",
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        `</Types>`,
    },
    {
      name: "_rels/.rels",
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    },
    {
      name: "xl/workbook.xml",
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ` +
        `xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets>` +
        `</workbook>`,
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data:
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>` +
        `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    },
    { name: "xl/styles.xml", data: stylesXml() },
    { name: "xl/worksheets/sheet1.xml", data: sheetXml },
  ]);
}
