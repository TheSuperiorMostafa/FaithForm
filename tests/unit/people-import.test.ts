import assert from "node:assert/strict";
import test from "node:test";

import JSZip from "jszip";

import {
  DuplicateIndex,
  guessImportMapping,
  mappingProblem,
  normalizeImportPerson,
  parseBirthdate,
  parseFamilyRole,
  parseStatus,
  rowToImportInput,
  splitFullName,
  type ImportPersonInput,
} from "@/lib/people/import-members";
import {
  decodeText,
  excelSerialToIsoDate,
  isDateFormatCode,
  parseDelimited,
  readSpreadsheetFile,
} from "@/lib/spreadsheet/read-sheet";

const TODAY = new Date("2026-12-01T12:00:00Z");

function input(overrides: Partial<ImportPersonInput>): ImportPersonInput {
  return {
    row: 2, firstName: "", lastName: "", email: "", phone: "", address: "", birthdate: "", anniversary: "",
    gender: "", status: "", family: "", familyRole: "", notes: "", ...overrides,
  };
}

test("CSV: quotes, embedded commas and new lines, CRLF, BOM, blank rows", () => {
  const rows = parseDelimited('﻿Name,Note\r\n"Smith, John","Said ""hi""\nthen left"\r\n,\r\nJane,ok');
  assert.deepEqual(rows, [["Name", "Note"], ["Smith, John", 'Said "hi"\nthen left'], ["Jane", "ok"]]);
});

test("CSV: semicolon and tab separated exports are detected", () => {
  assert.deepEqual(parseDelimited("First;Last\nAna;Diaz"), [["First", "Last"], ["Ana", "Diaz"]]);
  assert.deepEqual(parseDelimited("First\tLast\nAna\tDiaz"), [["First", "Last"], ["Ana", "Diaz"]]);
});

test("CSV saved by Excel on Windows keeps accented names", () => {
  const bytes = new Uint8Array([0x4a, 0x6f, 0x73, 0xe9]); // "José" in Windows-1252
  assert.equal(decodeText(bytes.buffer), "José");
});

test("Excel dates: serial days and date formats", () => {
  assert.equal(excelSerialToIsoDate(31120), "1985-03-14");
  assert.equal(isDateFormatCode("m/d/yyyy"), true);
  assert.equal(isDateFormatCode("[$-409]mmmm d, yyyy;@"), true);
  assert.equal(isDateFormatCode("0.00"), false);
  assert.equal(isDateFormatCode("h:mm"), false);
});

async function workbook(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file("xl/workbook.xml", `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Hidden" sheetId="2" state="hidden" r:id="rId2"/><sheet name="Members" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file("xl/_rels/workbook.xml.rels", `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>`);
  zip.file("xl/sharedStrings.xml", `<sst><si><t>First Name</t></si><si><t>Phone</t></si><si><t>Birthday</t></si><si><r><t>Jos</t></r><r><t>é &amp; Co</t></r></si></sst>`);
  zip.file("xl/styles.xml", `<styleSheet><numFmts count="1"><numFmt numFmtId="164" formatCode="m/d/yyyy"/></numFmts><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="164" applyNumberFormat="1"/></cellXfs></styleSheet>`);
  zip.file("xl/worksheets/sheet1.xml", `<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2" t="s"><v>3</v></c><c r="B2"><v>2709709414</v></c><c r="C2" s="1"><v>31120</v></c></row><row r="3"><c r="A3" t="inlineStr"><is><t>Ann</t></is></c><c r="C3" t="str"><f>A3</f><v>formula result</v></c></row></sheetData></worksheet>`);
  zip.file("xl/worksheets/sheet2.xml", `<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>secret</t></is></c></row></sheetData></worksheet>`);
  const bytes = await zip.generateAsync({ type: "uint8array" });
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

test("XLSX: shared and inline strings, phone numbers, dates, formulas, hidden sheets", async () => {
  const buffer = await workbook();
  const sheet = await readSpreadsheetFile({ name: "members.xlsx", size: buffer.byteLength, arrayBuffer: async () => buffer });
  assert.equal(sheet.sheets.length, 1);
  assert.equal(sheet.sheets[0].name, "Members");
  assert.deepEqual(sheet.sheets[0].rows, [
    ["First Name", "Phone", "Birthday"],
    ["José & Co", "2709709414", "1985-03-14"],
    ["Ann", "", "formula result"],
  ]);
});

test("old .xls files get a plain instruction instead of garbage", async () => {
  await assert.rejects(
    readSpreadsheetFile({ name: "members.xls", size: 10, arrayBuffer: async () => new ArrayBuffer(10) }),
    /\.xlsx or \.csv/,
  );
});

test("common church spreadsheet headers are recognised", () => {
  const mapping = guessImportMapping([
    "Member ID", "First Name", "Last Name", "E-mail Address", "Cell Phone", "Home Phone",
    "Home Address Street Line 1", "Home Address City", "Home Address State", "Home Address Zip Code",
    "Date of Birth", "Gender", "Membership Status", "Marital Status", "Household", "Relationship", "Allergies",
  ]);
  assert.deepEqual(mapping, [
    "skip", "firstName", "lastName", "email", "phone", "phone",
    "street", "city", "state", "zip",
    "birthdate", "gender", "status", "notes", "family", "familyRole", "notes",
  ]);
  assert.equal(mappingProblem(mapping), null);
  assert.match(mappingProblem(["email", "phone"]) ?? "", /name/);
});

test("a row becomes one person, with extra columns kept in notes", () => {
  const headers = ["Name", "Email", "Cell", "Home Phone", "Street", "City", "State", "Zip", "Allergies", "Notes"];
  const mapping = guessImportMapping(headers);
  const row = ["Smith, John", "JOHN@Example.com", "n/a", "(270) 555-0100", "1 Main St", "Bowling Green", "KY", "42101", "Peanuts", "Ushers"];
  const value = rowToImportInput(headers, row, mapping, 5);
  assert.equal(value.firstName, "John");
  assert.equal(value.lastName, "Smith");
  assert.equal(value.phone, "(270) 555-0100");
  assert.equal(value.address, "1 Main St, Bowling Green, KY 42101");
  assert.equal(value.notes, "Allergies: Peanuts\nUshers\nCell: n/a");
  const normalized = normalizeImportPerson(value, TODAY);
  assert.ok(normalized.ok);
  assert.equal(normalized.person.email, "john@example.com");
  assert.equal(normalized.person.phone, "+12705550100");
  assert.equal(normalized.person.row, 5);
});

test("names: prefixes, suffixes, middle names", () => {
  assert.deepEqual(splitFullName("Rev. Mary Ann Smith Jr."), { firstName: "Mary Ann", lastName: "Smith Jr." });
  assert.deepEqual(splitFullName("Cher"), { firstName: "Cher", lastName: "" });
});

test("birthdays in the ways churches type them", () => {
  assert.equal(parseBirthdate("3/14/1985", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("3/14/85", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("3/14/05", TODAY), "2005-03-14");
  assert.equal(parseBirthdate("14/3/1985", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("March 14th, 1985", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("14 Mar 1985", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("1985-03-14", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("31120", TODAY), "1985-03-14");
  assert.equal(parseBirthdate("2/30/1985", TODAY), null);
  assert.equal(parseBirthdate("1/1/2030", TODAY), null);
});

test("status words map to FaithForm's statuses", () => {
  assert.equal(parseStatus("Active Member"), "member");
  assert.equal(parseStatus("Regular Attender"), "regular_attender");
  assert.equal(parseStatus("Inactive"), "former");
  assert.equal(parseStatus("Guest"), "visitor");
  assert.equal(parseStatus("First Time Guest"), "newcomer");
  assert.equal(parseStatus("Choir"), null);
});

test("a wedding anniversary column is recognised and read like a birthday", () => {
  const headers = ["First Name", "Last Name", "Birthday", "Wedding Anniversary", "Marital Status"];
  const mapping = guessImportMapping(headers);
  assert.deepEqual(mapping, ["firstName", "lastName", "birthdate", "anniversary", "notes"]);
  assert.deepEqual(guessImportMapping(["Name", "Date Married"]), ["fullName", "anniversary"]);
  const value = rowToImportInput(headers, ["Ruth", "Boaz", "3/14/1985", "June 21, 2008", "Married"], mapping, 3);
  assert.equal(value.anniversary, "June 21, 2008");
  const result = normalizeImportPerson(value, TODAY);
  assert.ok(result.ok);
  assert.equal(result.person.anniversary, "2008-06-21");
  assert.equal(result.person.birthdate, "1985-03-14");
  assert.equal(value.notes, "Marital Status: Married");

  const unreadable = normalizeImportPerson(input({ firstName: "Ana", anniversary: "next spring" }), TODAY);
  assert.ok(unreadable.ok);
  assert.equal(unreadable.person.anniversary, null);
  assert.match(unreadable.warnings[0], /anniversary/);
  const future = normalizeImportPerson(input({ firstName: "Ana", anniversary: "6/1/2030" }), TODAY);
  assert.ok(future.ok);
  assert.equal(future.person.anniversary, null);
});

test("family roles never grant pickup rights by guess", () => {
  assert.equal(parseFamilyRole("Head of Household", null, TODAY), "guardian");
  assert.equal(parseFamilyRole("Daughter", null, TODAY), "dependent");
  assert.equal(parseFamilyRole("", "2015-06-01", TODAY), "dependent");
  assert.equal(parseFamilyRole("", "1980-06-01", TODAY), "other");
});

test("bad details are warnings; a missing name refuses the row", () => {
  const result = normalizeImportPerson(input({ firstName: "Ana", phone: "555-01", email: "ana@", birthdate: "soon" }), TODAY);
  assert.ok(result.ok);
  assert.equal(result.person.phone, null);
  assert.equal(result.person.email, null);
  assert.equal(result.warnings.length, 3);
  assert.deepEqual(normalizeImportPerson(input({ email: "x@y.com" }), TODAY), { ok: false, error: "No name." });
});

test("duplicates: same email or phone with the same first name, or same name without conflicts", () => {
  const index = new DuplicateIndex([
    { id: "1", first_name: "John", last_name: "Smith", email: "john@x.com", phone: "+12705550100" },
    { id: "2", first_name: "Mary", last_name: "Jones", email: null, phone: null },
  ]);
  assert.equal(index.find({ firstName: "John", lastName: "Smyth", email: "john@x.com", phone: null })?.id, "1");
  // Spouses share the family email: not the same person.
  assert.equal(index.find({ firstName: "Jane", lastName: "Smith", email: "john@x.com", phone: null }), null);
  assert.equal(index.find({ firstName: "mary", lastName: "JONES", email: "m@x.com", phone: null })?.id, "2");
  // Same name, different email on both sides: two different people.
  assert.equal(index.find({ firstName: "John", lastName: "Smith", email: "other@x.com", phone: null }), null);
});
