import type { AccountType, SystemKey } from "@/lib/finance/chart";
import type { Ymd } from "@/lib/finance/dates";

export type FinanceRole = "treasurer" | "pastor" | "board";

export type FundRestriction = "unrestricted" | "board_designated" | "donor_restricted";

export const RESTRICTION_LABELS: Record<FundRestriction, string> = {
  unrestricted: "Available for anything",
  board_designated: "Set aside by the board",
  donor_restricted: "Given for a purpose",
};

export type PaymentMethod = "check" | "card" | "ach" | "cash" | "reimbursement";

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  check: "Check",
  card: "Church card",
  ach: "Bank transfer",
  cash: "Cash",
  reimbursement: "Reimbursement",
};

export type BillFrequency = "once" | "weekly" | "monthly" | "quarterly" | "annually";

export const BILL_FREQUENCY_LABELS: Record<BillFrequency, string> = {
  once: "One time",
  weekly: "Every week",
  monthly: "Every month",
  quarterly: "Every 3 months",
  annually: "Every year",
};

export type FinanceSettings = {
  churchId: string;
  fiscalYearStartMonth: number;
  booksStartDate: Ymd | null;
  denomination: string | null;
  reconciledThrough: Ymd | null;
  pastorSeesIndividualGiving: boolean;
  setupCompletedAt: string | null;
  billReminderDays: number;
  committedHorizonDays: number;
  boardPacket: BoardPacketSettings;
};

export type BoardPacketSettings = {
  recipients?: { name: string; email: string }[];
  sendDayOfMonth?: number | null;
  pastorReview?: boolean;
  include?: { incomeExpense?: boolean; fundBalances?: boolean; balanceSheet?: boolean };
};

export type Account = {
  id: string;
  parentId: string | null;
  code: string | null;
  name: string;
  type: AccountType;
  isCategory: boolean;
  isSystem: boolean;
  systemKey: SystemKey | null;
  isActive: boolean;
  reportTag: string | null;
  sortOrder: number;
};

export type Fund = {
  id: string;
  name: string;
  restriction: FundRestriction;
  description: string | null;
  targetCents: number | null;
  incomeAccountId: string | null;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
};

export type Ministry = { id: string; name: string; isActive: boolean };

export type Vendor = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  is1099: boolean;
  defaultAccountId: string | null;
  isActive: boolean;
};

/** One aggregate row from finance_account_totals: signed cents, debit +. */
export type TotalsRow = {
  accountId: string;
  fundId: string;
  ministryId: string | null;
  month: Ymd;
  amountCents: number;
};

export type BudgetStatus = "draft" | "proposed" | "adopted" | "archived";

export type Budget = {
  id: string;
  fiscalYear: number;
  name: string;
  status: BudgetStatus;
  basedOn: "prior_actuals" | "prior_budget" | "blank";
  assumptions: BudgetAssumptions;
  adoptedAt: string | null;
  adoptionNote: string | null;
  updatedAt: string;
};

export type BudgetLineRow = {
  accountId: string;
  fundId: string;
  ministryId: string | null;
  month: number;
  amountCents: number;
};

export type BudgetAssumptions = {
  incomePct?: number;
  expensePct?: number;
  /** Per category account id: percent change instead of the global one. */
  categoryPct?: Record<string, number>;
  /** Per line key ("accountId:fundId"): a fixed annual amount the board set. */
  lineAmounts?: Record<string, number>;
  /** Per line key: percent change instead of the category/global one. */
  linePct?: Record<string, number>;
  /** Line keys the global % never touches. */
  locked?: string[];
  seasonality?: "even" | "prior_year";
};

export type Bill = {
  id: string;
  name: string;
  vendorId: string | null;
  vendorName: string | null;
  accountId: string;
  fundId: string;
  ministryId: string | null;
  amountCents: number;
  isVariable: boolean;
  frequency: BillFrequency;
  firstDueDate: Ymd;
  nextDueDate: Ymd | null;
  endDate: Ymd | null;
  paymentMethod: PaymentMethod;
  autopay: boolean;
  reminderDays: number | null;
  notes: string | null;
  isActive: boolean;
};
