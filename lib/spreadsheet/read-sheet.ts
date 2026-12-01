import JSZip from "jszip";

/**
 * Reads a church's own spreadsheet — a CSV, a tab-separated export, or an
 * Excel .xlsx workbook — into plain rows of text.
 *
 * Runs in the browser, so the file never leaves the computer until the
 * reviewed rows are saved, and in Node for tests. The XLSX reader is a small
 * regex reader over the workbook's XML rather than a DOM parser: Office XML
 * is machine-written and regular, and this keeps the reader testable without
 * a browser and free of a new dependency.
 */

export type SheetRows = string[][];

export type Spreadsheet = {
  /** Every visible worksheet, in workbook order. A CSV has exactly one. */
  sheets: { name: string; rows: SheetRows }[];
};

export type ReadSheetLimits = {
  maxBytes: number;
  maxRows: number;
  maxColumns: number;
};

export const DEFAULT_SHEET_LIMITS: ReadSheetLimits = {
  maxBytes: 15_000_000,
  maxRows: 20_000,
  maxColumns: 100,
};

export class SpreadsheetError extends Error {}

const WORKBOOK = /\.xlsx$/i;
const UNSUPPORTED = /\.(xls|numbers|ods|xlsb|xlsm)$/i;

export async function readSpreadsheetFile(
  file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> },
  limits: ReadSheetLimits = DEFAULT_SHEET_LIMITS,
): Promise<Spreadsheet> {
  if (file.size === 0) throw new SpreadsheetError("That file is empty.");
  if (file.size > limits.maxBytes) {
    throw new SpreadsheetError(
      `That file is larger than ${Math.round(limits.maxBytes / 1_000_000)} MB. Save just the member list as a CSV and try again.`,
    );
  }
  if (UNSUPPORTED.test(file.name)) {
    throw new SpreadsheetError(
      "FaithForm reads .xlsx and .csv files. In Excel, Numbers, or Google Sheets, choose File › Save As (or Download) › .xlsx or .csv, then choose that file here.",
    );
  }
  const buffer = await file.arrayBuffer();
  if (WORKBOOK.test(file.name) || looksLikeZip(buffer)) {
    return readXlsx(buffer, limits);
  }
  // .csv/.tsv/.txt, or an unknown extension that is not a zip: read it as
  // text, which is what a renamed CSV almost always is.
  const rows = parseDelimited(decodeText(buffer));
  return { sheets: [{ name: fileStem(file.name), rows: limitRows(rows, limits) }] };
}

function fileStem(name: string): string {
  return name.replace(/\.[^.]+$/, "") || "Sheet 1";
}

function looksLikeZip(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  return bytes.length === 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Excel on Windows saves "CSV" in Windows-1252, not UTF-8, so a name like
 * "José" would arrive as "Jos�". Decode as UTF-8 first and fall back only
 * when that produced replacement characters.
 */
export function decodeText(buffer: ArrayBuffer): string {
  const utf8 = new TextDecoder("utf-8").decode(buffer);
  if (!utf8.includes("�")) return utf8.replace(/^﻿/, "");
  try {
    return new TextDecoder("windows-1252").decode(buffer);
  } catch {
    return utf8;
  }
}

function limitRows(rows: SheetRows, limits: ReadSheetLimits): SheetRows {
  if (rows.length > limits.maxRows + 1) {
    throw new SpreadsheetError(
      `This sheet has more than ${limits.maxRows.toLocaleString("en-US")} rows. Split it into smaller files and import them one after another.`,
    );
  }
  for (const row of rows) {
    if (row.length > limits.maxColumns) {
      throw new SpreadsheetError(`Keep the sheet to ${limits.maxColumns} columns or fewer.`);
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// CSV / TSV
// ---------------------------------------------------------------------------

/** Picks the separator the header row uses most: comma, semicolon, or tab. */
export function detectDelimiter(text: string): string {
  const firstLine = firstRecord(text);
  let best = ",";
  let bestCount = 0;
  for (const candidate of [",", ";", "\t"]) {
    let count = 0;
    let quoted = false;
    for (const char of firstLine) {
      if (char === '"') quoted = !quoted;
      else if (!quoted && char === candidate) count++;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function firstRecord(text: string): string {
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    else if ((char === "\n" || char === "\r") && !quoted) return text.slice(0, i);
  }
  return text;
}

/**
 * RFC 4180, forgiving where spreadsheets are: a stray quote inside an
 * unquoted cell is kept as a character rather than refusing the whole file,
 * and blank rows are dropped.
 */
export function parseDelimited(input: string, delimiter = detectDelimiter(input)): SheetRows {
  const text = input.replace(/^﻿/, "");
  const rows: SheetRows = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let cellStarted = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
    cellStarted = false;
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value.trim())) rows.push(row);
    row = [];
  };

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"' && !cellStarted) {
      quoted = true;
      cellStarted = true;
    } else if (char === delimiter) {
      endCell();
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else {
      cell += char;
      cellStarted = true;
    }
  }
  if (quoted) throw new SpreadsheetError("A quoted cell in this file is never closed. Open it in Excel and save it again as CSV.");
  if (cell || row.length) endRow();
  return rows;
}

// ---------------------------------------------------------------------------
// XLSX
// ---------------------------------------------------------------------------

async function readXlsx(buffer: ArrayBuffer, limits: ReadSheetLimits): Promise<Spreadsheet> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new SpreadsheetError("This workbook couldn't be opened. Open it in Excel and save it again, or save it as CSV.");
  }
  if (Object.keys(zip.files).length > 2000) {
    throw new SpreadsheetError("This workbook has too many parts. Save just the member list as CSV.");
  }
  let unpacked = 0;
  const read = async (path: string): Promise<string | null> => {
    const entry = zip.file(path);
    if (!entry) return null;
    const text = await entry.async("string");
    unpacked += text.length;
    if (unpacked > 200_000_000) {
      throw new SpreadsheetError("This workbook is too large to read. Save just the member list as CSV.");
    }
    return text;
  };

  const workbookXml = await read("xl/workbook.xml");
  if (!workbookXml) throw new SpreadsheetError("This file isn't an Excel workbook. Save it as .xlsx or .csv.");
  const relsXml = (await read("xl/_rels/workbook.xml.rels")) ?? "";
  const sharedStrings = parseSharedStrings((await read("xl/sharedStrings.xml")) ?? "");
  const dateStyles = parseDateStyles((await read("xl/styles.xml")) ?? "");
  const date1904 = /<(?:\w+:)?workbookPr\b[^>]*\bdate1904="(?:1|true)"/.test(workbookXml);

  const targets = relationshipTargets(relsXml);
  const sheets: Spreadsheet["sheets"] = [];
  for (const sheet of listSheets(workbookXml)) {
    if (sheet.hidden) continue;
    const target = targets.get(sheet.relId) ?? null;
    if (!target) continue;
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    if (path.includes("..")) continue;
    const xml = await read(path);
    if (!xml) continue;
    const rows = parseWorksheet(xml, { sharedStrings, dateStyles, date1904, maxColumns: limits.maxColumns });
    sheets.push({ name: sheet.name, rows: limitRows(rows, limits) });
    if (sheets.length >= 30) break;
  }
  if (sheets.length === 0) throw new SpreadsheetError("This workbook has no sheets FaithForm can read.");
  return { sheets };
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

export function decodeXml(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, code: string) => {
    if (code[0] === "#") {
      const point = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(point) ? String.fromCodePoint(point) : "";
    }
    return ENTITY[code.toLowerCase()] ?? "";
  });
}

function attr(attrs: string, name: string): string | null {
  const match = attrs.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}="([^"]*)"`));
  return match ? decodeXml(match[1]) : null;
}

function textRuns(xml: string): string {
  // Phonetic guides (<rPh>) are reading aids, not the cell's text.
  const visible = xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, "");
  let out = "";
  for (const match of visible.matchAll(/<(?:\w+:)?t\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?t>)/g)) {
    out += decodeXml(match[1] ?? "");
  }
  return out;
}

export function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  for (const match of xml.matchAll(/<(?:\w+:)?si\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g)) {
    strings.push(textRuns(match[1] ?? ""));
  }
  return strings;
}

function relationshipTargets(xml: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const match of xml.matchAll(/<(?:\w+:)?Relationship\b([^>]*?)\/?>/g)) {
    const id = attr(match[1], "Id");
    const target = attr(match[1], "Target");
    if (id && target) map.set(id, target);
  }
  return map;
}

function listSheets(xml: string): { name: string; relId: string; hidden: boolean }[] {
  const sheets: { name: string; relId: string; hidden: boolean }[] = [];
  for (const match of xml.matchAll(/<(?:\w+:)?sheet\b([^>]*?)\/?>/g)) {
    const attrs = match[1];
    const relId = attrs.match(/\br:id="([^"]*)"/)?.[1] ?? attr(attrs, "id");
    if (!relId) continue;
    const state = attr(attrs, "state");
    sheets.push({ name: attr(attrs, "name") ?? `Sheet ${sheets.length + 1}`, relId, hidden: state === "hidden" || state === "veryHidden" });
  }
  return sheets;
}

/** Built-in Excel number formats that display a date. */
const BUILT_IN_DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 28, 29, 30, 31, 34, 35, 36, 45, 46, 47, 50, 51, 52, 53, 54, 55, 56, 57, 58]);

export function isDateFormatCode(code: string): boolean {
  const stripped = code
    .replace(/"[^"]*"/g, "")
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\\.|_.|\*./g, "")
    .toLowerCase();
  if (stripped.includes("general")) return false;
  // A date shows a day or a year; a lone "m" can be minutes in a time format.
  return /[dy]/.test(stripped);
}

/** The set of cell style indexes (`s="…"`) whose number format is a date. */
export function parseDateStyles(xml: string): Set<number> {
  const custom = new Map<number, string>();
  for (const match of xml.matchAll(/<(?:\w+:)?numFmt\b([^>]*?)\/?>/g)) {
    const id = Number(attr(match[1], "numFmtId"));
    const code = attr(match[1], "formatCode");
    if (Number.isFinite(id) && code) custom.set(id, code);
  }
  const dateStyles = new Set<number>();
  const xfs = xml.match(/<(?:\w+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:\w+:)?cellXfs>/)?.[1] ?? "";
  let index = 0;
  for (const match of xfs.matchAll(/<(?:\w+:)?xf\b([^>]*?)(?:\/>|>)/g)) {
    const id = Number(attr(match[1], "numFmtId") ?? "0");
    const code = custom.get(id);
    if (code ? isDateFormatCode(code) : BUILT_IN_DATE_FORMATS.has(id)) dateStyles.add(index);
    index++;
  }
  return dateStyles;
}

/** An Excel serial day number as `YYYY-MM-DD`. */
export function excelSerialToIsoDate(serial: number, date1904 = false): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 2_958_465) return null;
  // The 1900 system counts a fictitious 29 February 1900, so day 0 is
  // 30 December 1899 for every date after it.
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  return new Date(epoch + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10);
}

function columnIndex(ref: string | null, fallback: number): number {
  const letters = ref?.match(/^[A-Z]+/i)?.[0];
  if (!letters) return fallback;
  return [...letters.toUpperCase()].reduce((n, char) => n * 26 + char.charCodeAt(0) - 64, 0) - 1;
}

function numberText(raw: string): string {
  // Excel writes integers like phone numbers in full, but some writers use
  // exponent notation; turn whole numbers back into plain digits.
  if (/e/i.test(raw)) {
    const value = Number(raw);
    if (Number.isFinite(value) && Number.isInteger(value)) return value.toFixed(0);
  }
  return raw;
}

export function parseWorksheet(
  xml: string,
  context: { sharedStrings: string[]; dateStyles: Set<number>; date1904: boolean; maxColumns: number },
): SheetRows {
  const data = xml.match(/<(?:\w+:)?sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?sheetData>)/)?.[1] ?? "";
  const rows: SheetRows = [];
  for (const rowMatch of data.matchAll(/<(?:\w+:)?row\b[^>]*?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g)) {
    const values: string[] = [];
    let next = 0;
    for (const cellMatch of (rowMatch[1] ?? "").matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] ?? "";
      const index = columnIndex(attr(attrs, "r"), next);
      next = index + 1;
      if (index >= context.maxColumns) {
        throw new SpreadsheetError(`Keep the sheet to ${context.maxColumns} columns or fewer.`);
      }
      const type = attr(attrs, "t");
      const raw = decodeXml(body.match(/<(?:\w+:)?v\b[^>]*>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1] ?? "");
      let value: string;
      if (type === "s") value = context.sharedStrings[Number(raw)] ?? "";
      else if (type === "inlineStr") value = textRuns(body.match(/<(?:\w+:)?is\b[^>]*>([\s\S]*?)<\/(?:\w+:)?is>/)?.[1] ?? "");
      else if (type === "str") value = raw;
      else if (type === "b") value = raw === "1" ? "TRUE" : raw ? "FALSE" : "";
      else if (type === "e") value = "";
      else if (type === "d") value = raw.slice(0, 10);
      else {
        const style = Number(attr(attrs, "s") ?? "0");
        const serial = Number(raw);
        value = raw && context.dateStyles.has(style) && Number.isFinite(serial)
          ? excelSerialToIsoDate(serial, context.date1904) ?? raw
          : numberText(raw);
      }
      values[index] = value;
    }
    for (let i = 0; i < values.length; i++) if (values[i] === undefined) values[i] = "";
    if (values.some((value) => value.trim())) rows.push(values);
  }
  return rows;
}
