"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Download, FileSpreadsheet, Upload } from "lucide-react";

import { importMembersBatch, type ImportDuplicateMode } from "@/app/dashboard/people/import-actions";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ErrorState } from "@/components/ui/error-state";
import { Select } from "@/components/ui/select";
import { SuccessState } from "@/components/ui/success-state";
import { toUserError } from "@/lib/errors/user-error";
import {
  DuplicateIndex,
  guessImportMapping,
  IMPORT_BATCH_SIZE,
  IMPORT_FIELDS,
  IMPORT_TEMPLATE_EXAMPLE,
  IMPORT_TEMPLATE_HEADERS,
  mappingProblem,
  MAX_IMPORT_PEOPLE,
  normalizeImportPerson,
  rowToImportInput,
  type ImportField,
  type ImportPersonInput,
  type NormalizedImport,
} from "@/lib/people/import-members";
import { MEMBERSHIP_STATUSES } from "@/lib/people/membership-status";
import type { ChurchMember } from "@/lib/queries/members";
import { readSpreadsheetFile, SpreadsheetError, type Spreadsheet } from "@/lib/spreadsheet/read-sheet";
import { formatUsPhoneDisplay } from "@/lib/sms/phone";
import { cn } from "@/lib/utils";

type Step = "choose" | "match" | "review" | "importing" | "done";

type Totals = {
  added: number;
  updated: number;
  skipped: number;
  familiesCreated: number;
  addedToFamilies: number;
  failed: { row: number; error: string }[];
  unavailable: string[];
};

const EMPTY_TOTALS: Totals = { added: 0, updated: 0, skipped: 0, familiesCreated: 0, addedToFamilies: 0, failed: [], unavailable: [] };

const UNAVAILABLE_LABELS: Record<string, string> = {
  notes: "notes",
  birthdate: "birthdays",
  anniversary: "anniversaries",
  address: "addresses",
  gender: "gender",
  membership_status: "church status",
};

function plural(count: number, one: string, many = `${one}s`) {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
}

function downloadTemplate() {
  const quote = (value: string) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  const csv = "﻿" + [IMPORT_TEMPLATE_HEADERS, IMPORT_TEMPLATE_EXAMPLE].map((row) => row.map(quote).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "FaithForm people template.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * "Import from a spreadsheet": choose the church's own .xlsx or .csv, match
 * its columns to People's fields, review every row, then save in batches.
 * The file is read in the browser; only the reviewed rows are sent.
 */
export function ImportPeopleDialog({
  open,
  onOpenChange,
  existingMembers,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  existingMembers: ChurchMember[];
}) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>("choose");
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState("");
  const [workbook, setWorkbook] = useState<Spreadsheet | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [mapping, setMapping] = useState<ImportField[]>([]);
  const [duplicates, setDuplicates] = useState<ImportDuplicateMode>("skip");
  const [progress, setProgress] = useState(0);
  const [totals, setTotals] = useState<Totals>(EMPTY_TOTALS);
  const [importError, setImportError] = useState<string | null>(null);

  const rows = workbook?.sheets[sheetIndex]?.rows;
  const headers = useMemo(() => rows?.[0] ?? [], [rows]);
  const body = useMemo(() => rows?.slice(1) ?? [], [rows]);

  function reset() {
    setStep("choose");
    setFileError(null);
    setFileName("");
    setWorkbook(null);
    setSheetIndex(0);
    setMapping([]);
    setDuplicates("skip");
    setProgress(0);
    setTotals(EMPTY_TOTALS);
    setImportError(null);
  }

  function close(next: boolean) {
    if (!next && step === "importing") return;
    onOpenChange(next);
    if (!next) {
      if (step === "done") router.refresh();
      reset();
    }
  }

  function selectSheet(sheet: Spreadsheet, index: number) {
    const columns = sheet.sheets[index]?.rows[0] ?? [];
    setSheetIndex(index);
    setMapping(guessImportMapping(columns.map(String)));
  }

  async function chooseFile(file: File | undefined) {
    if (!file) return;
    setReading(true);
    setFileError(null);
    try {
      const sheet = await readSpreadsheetFile(file);
      const first = sheet.sheets.findIndex((candidate) => candidate.rows.length > 1);
      if (first === -1) {
        throw new SpreadsheetError("This file has no people in it. The first row should be column names, with one person on each row below.");
      }
      setWorkbook(sheet);
      setFileName(file.name);
      selectSheet(sheet, first);
      setStep("match");
    } catch (error) {
      setFileError(error instanceof SpreadsheetError ? error.message : "That file couldn't be read. Save it as .xlsx or .csv and try again.");
    } finally {
      setReading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const problem = mapping.length ? mappingProblem(mapping) : null;

  const review = useMemo(() => {
    if (step !== "review" && step !== "match") return null;
    if (problem || body.length === 0) return null;
    const index = new DuplicateIndex(existingMembers);
    const seen = new DuplicateIndex();
    const people: { input: ImportPersonInput; result: NormalizedImport; duplicate: "existing" | "sheet" | null }[] = [];
    body.forEach((row, offset) => {
      const input = rowToImportInput(headers, row, mapping, offset + 2);
      const result = normalizeImportPerson(input);
      let duplicate: "existing" | "sheet" | null = null;
      if (result.ok) {
        if (index.find(result.person)) duplicate = "existing";
        else if (seen.find(result.person)) duplicate = "sheet";
        seen.add({ id: String(offset), first_name: result.person.firstName, last_name: result.person.lastName, email: result.person.email, phone: result.person.phone });
      }
      people.push({ input, result, duplicate });
    });
    const valid = people.filter((person) => person.result.ok);
    const families = new Set(valid.flatMap((person) => (person.result.ok && person.result.person.family ? [person.result.person.family.toLowerCase()] : [])));
    return {
      people,
      newPeople: valid.filter((person) => !person.duplicate).length,
      existing: valid.filter((person) => person.duplicate === "existing").length,
      repeated: valid.filter((person) => person.duplicate === "sheet").length,
      refused: people.length - valid.length,
      warned: valid.filter((person) => person.result.ok && person.result.warnings.length > 0).length,
      families: families.size,
    };
  }, [step, problem, body, headers, mapping, existingMembers]);

  async function runImport() {
    if (!review) return;
    const toSend = review.people.filter((person) => person.result.ok).map((person) => person.input);
    setStep("importing");
    setProgress(0);
    setImportError(null);
    const sum: Totals = { ...EMPTY_TOTALS, failed: [], unavailable: [] };
    for (const person of review.people) {
      if (!person.result.ok) sum.failed.push({ row: person.input.row, error: person.result.error });
    }
    for (let start = 0; start < toSend.length; start += IMPORT_BATCH_SIZE) {
      const batch = toSend.slice(start, start + IMPORT_BATCH_SIZE);
      let result: Awaited<ReturnType<typeof importMembersBatch>>;
      try {
        result = await importMembersBatch({ people: batch, duplicates });
      } catch (error) {
        result = { ok: false, error: toUserError(error, "The connection dropped while importing.") };
      }
      if (!result.ok) {
        setTotals(sum);
        setImportError(
          start === 0
            ? result.error
            : `${result.error} ${plural(sum.added, "person was", "people were")} added before this stopped. Importing the same file again skips them.`,
        );
        setStep("done");
        return;
      }
      sum.added += result.added;
      sum.updated += result.updated;
      sum.skipped += result.skipped;
      sum.familiesCreated += result.familiesCreated;
      sum.addedToFamilies += result.addedToFamilies;
      sum.failed.push(...result.failed);
      sum.unavailable = [...new Set([...sum.unavailable, ...result.unavailable])];
      setProgress(Math.min(toSend.length, start + batch.length) / Math.max(1, toSend.length));
    }
    sum.failed.sort((a, b) => a.row - b.row);
    setTotals(sum);
    setStep("done");
  }

  const tooMany = body.length > MAX_IMPORT_PEOPLE;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent
        aria-labelledby="import-people-title"
        className="max-w-3xl"
        showClose={step !== "importing"}
        onRequestClose={() => step !== "importing"}
      >
        <DialogHeader className="pr-16">
          <DialogTitle id="import-people-title">Import people from a spreadsheet</DialogTitle>
          <DialogDescription>
            {step === "choose" && "Bring in the member list you already keep in Excel, Google Sheets or Numbers."}
            {step === "match" && `Tell FaithForm what each column in “${fileName}” holds.`}
            {step === "review" && "Check the list below. Nothing is saved until you choose Import."}
            {step === "importing" && "Adding your people. Keep this window open."}
            {step === "done" && (importError ? "The import stopped part way." : "Your people are in FaithForm.")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-auto flex-col overflow-y-auto px-6 py-5">
          {step === "choose" ? (
            <div className="flex flex-col gap-5">
              <div
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragging(false);
                  void chooseFile(event.dataTransfer.files?.[0]);
                }}
                className={cn(
                  "flex flex-col items-center gap-4 rounded-2xl border-2 border-dashed px-6 py-10 text-center transition-colors",
                  dragging ? "border-accent bg-accent/10" : "border-border bg-muted/40",
                )}
              >
                <span className="flex size-14 items-center justify-center rounded-2xl bg-card text-primary shadow-sm dark:text-accent">
                  <FileSpreadsheet className="size-7" aria-hidden />
                </span>
                <div className="space-y-1">
                  <p className="text-base font-semibold">Drop your spreadsheet here</p>
                  <p className="text-sm text-muted-foreground">Excel (.xlsx) or CSV. The first row should be the column names.</p>
                </div>
                <input
                  ref={fileInput}
                  id="import-people-file"
                  type="file"
                  accept=".xlsx,.csv,.tsv,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                  className="sr-only"
                  onChange={(event) => void chooseFile(event.target.files?.[0])}
                />
                <Button type="button" size="lg" disabled={reading} onClick={() => fileInput.current?.click()}>
                  <Upload aria-hidden />
                  {reading ? "Reading your file…" : "Choose a file"}
                </Button>
              </div>
              {fileError ? (
                <p role="alert" className="flex gap-2 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {fileError}
                </p>
              ) : null}
              <ul className="space-y-2 text-[15px] text-muted-foreground">
                <li>Names, emails, phone numbers, addresses, birthdays, anniversaries, status, families and notes all come across.</li>
                <li>Columns FaithForm has no place for are kept in each person&apos;s notes, so nothing is lost.</li>
                <li>People already in FaithForm are recognised by email, phone or name, and are never added twice.</li>
              </ul>
              <Button type="button" variant="link" className="self-start" onClick={downloadTemplate}>
                <Download aria-hidden />
                Download a template to fill in
              </Button>
            </div>
          ) : null}

          {step === "match" && workbook ? (
            <div className="flex flex-col gap-5">
              {workbook.sheets.length > 1 ? (
                <div className="space-y-2">
                  <label htmlFor="import-sheet" className="text-base font-semibold">Which sheet has your people?</label>
                  <Select id="import-sheet" value={String(sheetIndex)} onChange={(event) => selectSheet(workbook, Number(event.target.value))}>
                    {workbook.sheets.map((sheet, index) => (
                      <option key={`${sheet.name}-${index}`} value={index}>
                        {sheet.name} ({plural(Math.max(0, sheet.rows.length - 1), "row")})
                      </option>
                    ))}
                  </Select>
                </div>
              ) : null}
              <p className="text-[15px] text-muted-foreground">
                {plural(body.length, "row")} found. FaithForm matched the columns it recognised; change any that are wrong.
              </p>
              <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
                {headers.map((header, column) => {
                  const samples = body.map((row) => (row[column] ?? "").trim()).filter(Boolean).slice(0, 2);
                  const id = `import-column-${column}`;
                  return (
                    <li key={column} className="grid gap-3 px-4 py-4 sm:grid-cols-[1fr_15rem] sm:items-center">
                      <div className="min-w-0">
                        <label htmlFor={id} className="block truncate font-semibold">
                          {header.trim() || `Column ${column + 1}`}
                        </label>
                        <p className="truncate text-sm text-muted-foreground">
                          {samples.length ? samples.join(" · ") : "Empty"}
                        </p>
                      </div>
                      <Select
                        id={id}
                        value={mapping[column] ?? "skip"}
                        onChange={(event) =>
                          setMapping((current) => current.map((value, index) => (index === column ? (event.target.value as ImportField) : value)))
                        }
                      >
                        {IMPORT_FIELDS.map((field) => (
                          <option key={field.value} value={field.value}>{field.label}</option>
                        ))}
                      </Select>
                    </li>
                  );
                })}
              </ul>
              {problem ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">{problem}</p>
              ) : null}
              {tooMany ? (
                <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                  This sheet has {plural(body.length, "row")}. Import up to {MAX_IMPORT_PEOPLE.toLocaleString("en-US")} people at a time — split the sheet and import each part.
                </p>
              ) : null}
            </div>
          ) : null}

          {step === "review" && review ? (
            <div className="flex flex-col gap-5">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { label: "New people", value: review.newPeople },
                  { label: "Already in People", value: review.existing },
                  { label: "Families", value: review.families },
                  { label: "Can't be added", value: review.refused },
                ].map((item) => (
                  <div key={item.label} className="rounded-2xl border border-border bg-card px-4 py-3">
                    <dt className="text-sm text-muted-foreground">{item.label}</dt>
                    <dd className="font-heading text-2xl font-semibold">{item.value.toLocaleString("en-US")}</dd>
                  </div>
                ))}
              </dl>

              {review.existing > 0 ? (
                <fieldset className="space-y-3 rounded-2xl border border-border px-4 py-4">
                  <legend className="px-1 text-base font-semibold">
                    {plural(review.existing, "person is", "people are")} already in People
                  </legend>
                  {([
                    { value: "skip", label: "Leave them as they are", hint: "Only new people are added." },
                    { value: "fill", label: "Fill in what they're missing", hint: "Adds a phone, email, address, birthday, anniversary or note only where theirs is blank. Nothing is overwritten." },
                  ] as const).map((option) => (
                    <label key={option.value} className="flex min-h-11 cursor-pointer gap-3 rounded-xl px-2 py-2 hover:bg-accent/10">
                      <input
                        type="radio"
                        name="import-duplicates"
                        value={option.value}
                        checked={duplicates === option.value}
                        onChange={() => setDuplicates(option.value)}
                        className="mt-1 size-5 accent-primary"
                      />
                      <span>
                        <span className="block font-medium">{option.label}</span>
                        <span className="block text-sm text-muted-foreground">{option.hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : null}

              {review.families > 0 ? (
                <p className="text-[15px] text-muted-foreground">
                  People with the same family name go into one family. Children are recognised by their role or birthday; other adults
                  without a role are added as “Other” so you can choose who may pick children up.
                </p>
              ) : null}

              <div>
                <h3 className="mb-2 text-base font-semibold">
                  {review.people.length > 200 ? `First 200 of ${review.people.length.toLocaleString("en-US")} rows` : "Every row"}
                </h3>
                <ul className="flex flex-col divide-y divide-border rounded-2xl border border-border">
                  {review.people.slice(0, 200).map(({ input, result, duplicate }) => (
                    <li key={input.row} className="flex flex-col gap-1 px-4 py-3">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="font-medium">
                          {result.ok ? `${result.person.firstName} ${result.person.lastName}`.trim() : <span className="text-muted-foreground">Row {input.row}</span>}
                        </span>
                        <span
                          className={cn(
                            "text-sm",
                            !result.ok ? "text-destructive" : duplicate ? "text-muted-foreground" : "text-foreground/70",
                          )}
                        >
                          {!result.ok
                            ? `Skipped: ${result.error}`
                            : duplicate === "existing"
                              ? duplicates === "fill" ? "Already in People · fill in blanks" : "Already in People"
                              : duplicate === "sheet"
                                ? "Listed twice · added once"
                                : "New"}
                        </span>
                      </div>
                      {result.ok ? (
                        <p className="text-sm text-muted-foreground">
                          {[
                            result.person.email,
                            formatUsPhoneDisplay(result.person.phone),
                            result.person.address,
                            result.person.birthdate,
                            result.person.anniversary ? `Anniversary ${result.person.anniversary}` : null,
                            result.person.status ? MEMBERSHIP_STATUSES.find((status) => status.value === result.person.status)?.label : null,
                            result.person.family ? `Family: ${result.person.family}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Name only"}
                        </p>
                      ) : null}
                      {result.ok && result.warnings.length ? (
                        <ul className="text-sm text-amber-700 dark:text-amber-400">
                          {result.warnings.map((warning) => (
                            <li key={warning}>{warning}</li>
                          ))}
                        </ul>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : null}

          {step === "importing" ? (
            <div className="flex flex-col gap-4 py-6" role="status" aria-live="polite">
              <p className="text-base font-semibold">Importing… {Math.round(progress * 100)}%</p>
              <div className="h-3 w-full overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none dark:bg-accent"
                  style={{ width: `${Math.max(4, progress * 100)}%` }}
                />
              </div>
            </div>
          ) : null}

          {step === "done" ? (
            <div className="flex flex-col gap-5">
              {importError ? (
                <ErrorState compact title="The import stopped" description={importError} />
              ) : (
                <SuccessState
                  title={totals.added > 0 ? `${plural(totals.added, "person", "people")} added to People` : "No new people to add"}
                  description={[
                    totals.updated ? `${plural(totals.updated, "person", "people")} had missing details filled in.` : null,
                    totals.skipped ? `${plural(totals.skipped, "person was", "people were")} already in People and left as they were.` : null,
                    totals.familiesCreated || totals.addedToFamilies
                      ? `${plural(totals.addedToFamilies, "person", "people")} put in families (${plural(totals.familiesCreated, "new family", "new families")}).`
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" ")}
                />
              )}
              {totals.unavailable.length ? (
                <p className="rounded-xl bg-muted px-4 py-3 text-sm">
                  FaithForm couldn&apos;t save {totals.unavailable.map((field) => UNAVAILABLE_LABELS[field] ?? field).join(", ")} yet. Everything
                  else was saved; import the file again after the next update to fill these in.
                </p>
              ) : null}
              {totals.failed.length ? (
                <div>
                  <h3 className="mb-2 text-base font-semibold">{plural(totals.failed.length, "row")} weren&apos;t added</h3>
                  <ul className="max-h-60 space-y-1 overflow-y-auto rounded-2xl border border-border px-4 py-3 text-sm">
                    {totals.failed.map((failure, index) => (
                      <li key={`${failure.row}-${index}`}>
                        {failure.row ? <span className="font-medium">Row {failure.row}: </span> : null}
                        {failure.error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          {step === "match" ? (
            <>
              <Button type="button" variant="outline" size="lg" onClick={reset}>
                <ArrowLeft aria-hidden />
                Choose another file
              </Button>
              <Button type="button" size="lg" disabled={Boolean(problem) || tooMany || !review} onClick={() => setStep("review")}>
                Review {plural(body.length, "row")}
              </Button>
            </>
          ) : step === "review" && review ? (
            <>
              <Button type="button" variant="outline" size="lg" onClick={() => setStep("match")}>
                <ArrowLeft aria-hidden />
                Back to columns
              </Button>
              <Button
                type="button"
                size="lg"
                disabled={review.newPeople === 0 && (duplicates === "skip" || review.existing === 0)}
                onClick={() => void runImport()}
              >
                {review.newPeople > 0 ? `Import ${plural(review.newPeople, "person", "people")}` : "Fill in missing details"}
              </Button>
            </>
          ) : step === "done" ? (
            <Button type="button" size="lg" onClick={() => close(false)}>
              Done
            </Button>
          ) : step === "choose" ? (
            <Button type="button" variant="outline" size="lg" onClick={() => close(false)}>
              Cancel
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
