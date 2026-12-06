import { DENOMINATIONS } from "@/lib/finance/chart";
import { formatDay, formatMonth, isYmd } from "@/lib/finance/dates";
import { formatCents } from "@/lib/finance/money";
import { RESTRICTION_LABELS, type FundRestriction } from "@/lib/finance/types";

/**
 * Turns `finance_audit_log` rows into plain sentences for the History list:
 * "Mostafa voided an expense: Entered twice". Pure, so it is unit-tested.
 *
 * Gift descriptions are never quoted (they can carry a giver's name); Finance
 * history stays in totals, like the reports.
 */

export type AuditRowInput = {
  action: string;
  entityType: string;
  before: unknown;
  after: unknown;
  /** For transaction rows: the transaction's source, read alongside the log. */
  transactionSource?: string | null;
};

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

type Json = Record<string, unknown>;

function obj(value: unknown): Json {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {};
}

function text(value: unknown, max = 120): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function cents(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function day(value: unknown): string | null {
  return isYmd(value) ? formatDay(value) : null;
}

function withDetail(phrase: string, detail: string | null): string {
  return detail ? `${phrase}: ${detail}` : phrase;
}

/** Sources whose rows may be posted with no person behind them. */
const AUTOMATIC_SOURCES = new Set(["giving", "cash_batch", "deposit"]);
/** Sources whose descriptions can name a giver: never quoted. */
const PRIVATE_SOURCES = new Set(["giving", "cash_batch", "deposit"]);

const SOURCE_NOUNS: Record<string, string> = {
  expense: "an expense",
  giving: "a gift",
  cash_batch: "a cash and check batch",
  deposit: "a deposit",
  transfer: "a transfer between funds",
  opening: "opening balances",
  payroll: "payroll",
  manual: "a journal entry",
  import: "imported amounts",
  reversal: "a reversal",
  budget_adjustment: "a budget adjustment",
  closing: "a closing entry",
};

const ENTITY_NOUNS: Record<string, string> = {
  transaction: "an entry",
  expense: "an expense",
  bill: "a bill",
  budget: "a budget",
  vendor: "a payee",
  fund: "a fund",
  account: "a line",
  ministry: "a ministry",
  settings: "Finance settings",
  period: "the books",
  member: "a Finance role",
  board_packet: "a board packet",
  housing_allowance: "a housing allowance",
  transfer: "a transfer",
  attachment: "a receipt",
};

const GENERIC_VERBS: Record<string, string> = {
  create: "added",
  add: "added",
  update: "changed",
  edit: "changed",
  rename: "renamed",
  delete: "deleted",
  remove: "removed",
  void: "voided",
  post: "recorded",
  record: "recorded",
  adopt: "adopted",
  approve: "approved",
  send: "sent",
  pay: "paid",
  skip: "skipped",
  archive: "archived",
  deactivate: "turned off",
  reactivate: "turned back on",
  import: "imported",
};

export function entityNoun(entityType: string): string {
  return ENTITY_NOUNS[entityType] ?? entityType.replace(/_/g, " ").trim();
}

function sourceNoun(source: string | null | undefined): string {
  return (source && SOURCE_NOUNS[source]) || "an entry";
}

const ROLE_WORDS: Record<string, string> = {
  treasurer: "a treasurer",
  pastor: "a pastor",
  board: "a board member",
};

function denominationLabel(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  return DENOMINATIONS.find((d) => d.value === value)?.label ?? value;
}

function settingsPhrase(before: Json, after: Json): string {
  const changed = Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]));
  if (changed.length !== 1) return "updated Finance settings";
  const key = changed[0];
  const value = after[key];
  switch (key) {
    case "fiscal_year_start_month": {
      const month = MONTHS[(Number(value) - 1 + 12) % 12];
      return month ? `changed the fiscal year to start in ${month}` : "changed the fiscal year";
    }
    case "denomination": {
      const label = denominationLabel(value);
      return label ? `changed the denomination to ${label}` : "cleared the denomination";
    }
    case "reconciled_through": {
      const date = day(value);
      return date ? `marked the books reconciled through ${date}` : "cleared the reconciled date";
    }
    case "committed_horizon_days":
      return `set bills to count as committed for the next ${Number(value)} days`;
    case "bill_reminder_days":
      return Number(value) === 0
        ? "set bill reminders for the day they're due"
        : `set bill reminders to ${Number(value)} ${Number(value) === 1 ? "day" : "days"} before they're due`;
    case "pastor_sees_individual_giving":
      return value ? "let pastors see individual giving" : "hid individual giving from pastors";
    default:
      return "updated Finance settings";
  }
}

function accountPhrase(action: string, before: Json, after: Json): string | null {
  const isCategory = Boolean(after.is_category ?? before.is_category);
  const kind = isCategory ? "category" : "line";
  const name = text(after.name) ?? text(before.name);
  const named = name ? `${kind} ${name}` : `a ${kind}`;
  switch (action) {
    case "create":
      return `added the ${named}`;
    case "delete":
      return `deleted the ${named}`;
    case "deactivate":
      return `turned off the ${named}`;
    case "reactivate":
      return `turned the ${named} back on`;
    case "reorder":
      return `moved the ${named}`;
    case "update": {
      const oldName = text(before.name);
      if (oldName && name && oldName !== name) return `renamed the ${kind} ${oldName} to ${name}`;
      if ("code" in after && after.code !== before.code) {
        return after.code ? `set the code for ${name ?? `a ${kind}`} to ${String(after.code)}` : `cleared the code for ${name ?? `a ${kind}`}`;
      }
      return `changed the ${named}`;
    }
    default:
      return null;
  }
}

function fundPhrase(action: string, before: Json, after: Json): string | null {
  const name = text(after.name) ?? text(before.name) ?? "a fund";
  switch (action) {
    case "create":
      return `added the fund ${name}`;
    case "deactivate":
      return `turned off the fund ${name}`;
    case "reactivate":
      return `turned the fund ${name} back on`;
    case "update": {
      const changed = Object.keys(after).filter((key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]));
      if (changed.length !== 1) return `updated the fund ${name}`;
      switch (changed[0]) {
        case "name":
          return `renamed the fund ${text(before.name) ?? "a fund"} to ${name}`;
        case "finance_restriction": {
          const label = RESTRICTION_LABELS[after.finance_restriction as FundRestriction];
          return label ? `marked ${name} as ${label.toLowerCase()}` : `changed how ${name} can be spent`;
        }
        case "finance_target_cents": {
          const target = cents(after.finance_target_cents);
          return target === null ? `cleared the goal for ${name}` : `set the goal for ${name} to ${formatCents(target)}`;
        }
        case "finance_description":
          return `edited the description of ${name}`;
        case "finance_income_account_id":
          return `changed which income line gifts to ${name} count as`;
        default:
          return `updated the fund ${name}`;
      }
    }
    default:
      return null;
  }
}

function ministryPhrase(action: string, before: Json, after: Json): string | null {
  const name = text(after.name) ?? text(before.name) ?? "a ministry";
  switch (action) {
    case "create":
      return `added the ministry ${name}`;
    case "deactivate":
      return `turned off the ministry ${name}`;
    case "reactivate":
      return `turned the ministry ${name} back on`;
    case "update": {
      const oldName = text(before.name);
      return oldName && oldName !== name ? `renamed the ministry ${oldName} to ${name}` : `changed the ministry ${name}`;
    }
    default:
      return null;
  }
}

function memberPhrase(action: string, after: Json): string | null {
  if (action !== "set_role" && action !== "update") return null;
  const who = text(after.label) ?? "a team member";
  const role = ROLE_WORDS[String(after.role)];
  return role ? `made ${who} ${role} in Finance` : `changed the Finance role for ${who}`;
}

/** The sentence without its subject: "voided an expense: Entered twice". */
export function auditPhrase(row: AuditRowInput): string {
  const before = obj(row.before);
  const after = obj(row.after);
  const { action, entityType } = row;

  if (entityType === "transaction") {
    if (action === "void") {
      return withDetail(`voided ${sourceNoun(row.transactionSource)}`, text(after.reason));
    }
    if (action === "post") {
      const header = obj(after.header);
      const source = typeof header.source === "string" ? header.source : row.transactionSource;
      const detail = source && PRIVATE_SOURCES.has(source) ? null : text(header.description);
      return withDetail(`recorded ${sourceNoun(source)}`, detail);
    }
  }

  if (entityType === "expense" && action === "create") {
    const expense = obj(after.expense);
    const amount = cents(expense.amount_cents);
    const phrase = amount === null ? "recorded an expense" : `recorded an expense of ${formatCents(amount)}`;
    return withDetail(phrase, text(expense.description));
  }

  if (entityType === "period") {
    const end = obj(after).period_end;
    if (action === "close_period") return day(end) ? `closed the books through ${day(end)}` : "closed a month";
    if (action === "reopen_period") return isYmd(end) ? `reopened ${formatMonth(end)}` : "reopened a month";
  }

  if (entityType === "budget") {
    if (action === "adopt") return withDetail("adopted a budget", text(after.note));
    if (action === "update_lines") return "edited a budget's amounts";
  }

  if (entityType === "bill" && action === "skip") {
    const due = day(after.due_date);
    return due ? `skipped a bill due ${due}` : "skipped a bill";
  }

  if (entityType === "settings" && action === "update") return settingsPhrase(before, after);

  const specific =
    entityType === "account"
      ? accountPhrase(action, before, after)
      : entityType === "fund"
        ? fundPhrase(action, before, after)
        : entityType === "ministry"
          ? ministryPhrase(action, before, after)
          : entityType === "member"
            ? memberPhrase(action, after)
            : null;
  if (specific) return specific;

  const verb = GENERIC_VERBS[action];
  return `${verb ?? "changed"} ${entityNoun(entityType)}`;
}

/** Who to name when the log has no person (automatic postings, deleted accounts). */
export function auditActorFallback(row: AuditRowInput): string {
  const source = row.transactionSource ?? (obj(obj(row.after).header).source as string | undefined);
  if (row.entityType === "transaction" && row.action === "post" && source && AUTOMATIC_SOURCES.has(source)) {
    return "FaithForm";
  }
  return "Someone";
}

/** "Mostafa voided an expense: Entered twice". */
export function auditSentence(row: AuditRowInput, actorName: string | null): string {
  const subject = actorName?.trim() || auditActorFallback(row);
  return `${subject} ${auditPhrase(row)}`;
}

/** A first name for the sentence: "Mostafa Mubarak" → "Mostafa"; an email → its local part. */
export function shortActorName(name: string | null, email: string | null): string | null {
  const first = name?.trim().split(/\s+/)[0];
  if (first) return first;
  const local = email?.split("@")[0]?.trim();
  return local || null;
}
