/**
 * The default chart of accounts (spec §5), seeded at setup and editable.
 *
 * Categories are parent accounts that cannot take postings; line items are
 * their children. `systemKey` marks the accounts FaithForm posts to on its own
 * (Stripe Clearing, Bank & Processing Fees, …) so renaming never breaks it.
 *
 * `reportTag` is a denomination-neutral meaning ("apportionments",
 * "pastor_salary") that a later phase maps to each denomination's report
 * lines (UMC Tables 2/3, Nazarene annual report). Nothing reads it yet; it is
 * here so that mapping needs no backfill.
 */

export type AccountType = "asset" | "liability" | "net_assets" | "income" | "expense";

export type SystemKey =
  | "operating_checking"
  | "savings"
  | "stripe_clearing"
  | "undeposited_funds"
  | "payroll_liabilities"
  | "loans_payable"
  | "net_assets_unrestricted"
  | "net_assets_restricted"
  | "interfund_transfers"
  | "general_tithes"
  | "online_giving"
  | "loose_plate"
  | "other_designated"
  | "bank_fees";

export type ChartLine = { name: string; code: string; systemKey?: SystemKey; reportTag?: string };
export type ChartCategory = {
  name: string;
  code: string;
  type: AccountType;
  reportTag?: string;
  lines: ChartLine[];
};

export const DENOMINATIONS = [
  { value: "nazarene", label: "Church of the Nazarene" },
  { value: "umc", label: "United Methodist" },
  { value: "baptist", label: "Baptist" },
  { value: "non_denominational", label: "Non-denominational" },
  { value: "other", label: "Another denomination" },
] as const;

export type Denomination = (typeof DENOMINATIONS)[number]["value"];

export const DEFAULT_CHART: ChartCategory[] = [
  // ---- Balance sheet (system; mostly invisible to the pastor) -------------
  {
    name: "Cash & Bank",
    code: "1000",
    type: "asset",
    lines: [
      { name: "Operating Checking", code: "1010", systemKey: "operating_checking", reportTag: "cash" },
      { name: "Savings", code: "1020", systemKey: "savings", reportTag: "cash" },
      { name: "Stripe Clearing", code: "1050", systemKey: "stripe_clearing", reportTag: "cash" },
      { name: "Undeposited Funds", code: "1060", systemKey: "undeposited_funds", reportTag: "cash" },
    ],
  },
  {
    name: "Liabilities",
    code: "2000",
    type: "liability",
    lines: [
      { name: "Payroll Liabilities", code: "2100", systemKey: "payroll_liabilities" },
      { name: "Loans Payable", code: "2500", systemKey: "loans_payable", reportTag: "debt" },
    ],
  },
  {
    name: "Net Assets",
    code: "3000",
    type: "net_assets",
    lines: [
      { name: "Net Assets — Unrestricted", code: "3100", systemKey: "net_assets_unrestricted" },
      { name: "Net Assets — Restricted", code: "3200", systemKey: "net_assets_restricted" },
      { name: "Interfund Transfers", code: "3900", systemKey: "interfund_transfers" },
    ],
  },

  // ---- Income ---------------------------------------------------------------
  {
    name: "Tithes & Offerings",
    code: "4000",
    type: "income",
    reportTag: "income_tithes",
    lines: [
      { name: "General Tithes & Offerings", code: "4010", systemKey: "general_tithes" },
      { name: "Online Giving", code: "4020", systemKey: "online_giving" },
      { name: "Loose Plate/Cash", code: "4030", systemKey: "loose_plate" },
    ],
  },
  {
    name: "Designated & Special Offerings",
    code: "4100",
    type: "income",
    reportTag: "income_designated",
    lines: [
      { name: "Easter", code: "4110" },
      { name: "Christmas", code: "4120" },
      { name: "Missions Offerings", code: "4130", reportTag: "income_missions" },
      { name: "Building Fund", code: "4140", reportTag: "income_capital" },
      { name: "Benevolence", code: "4150" },
      { name: "Other Designated", code: "4190", systemKey: "other_designated" },
    ],
  },
  {
    name: "Facility Income",
    code: "4200",
    type: "income",
    reportTag: "income_facility",
    lines: [
      { name: "Building/Gym Rentals", code: "4210" },
      { name: "Parsonage Rent", code: "4220" },
    ],
  },
  {
    name: "Events & Fundraisers",
    code: "4300",
    type: "income",
    reportTag: "income_events",
    lines: [
      { name: "Event Registrations", code: "4310" },
      { name: "Fundraisers", code: "4320" },
      { name: "VBS/Camp Fees", code: "4330" },
    ],
  },
  {
    name: "Other Income",
    code: "4900",
    type: "income",
    reportTag: "income_other",
    lines: [
      { name: "Interest", code: "4910" },
      { name: "Grants", code: "4920" },
      { name: "Miscellaneous Income", code: "4990" },
    ],
  },

  // ---- Expenses ---------------------------------------------------------------
  {
    name: "Church General & Admin",
    code: "5000",
    type: "expense",
    reportTag: "expense_admin",
    lines: [
      { name: "Office Supplies", code: "5010" },
      { name: "Kitchen Supplies", code: "5020" },
      { name: "Furniture & Equipment", code: "5030" },
      { name: "Postage & Printing", code: "5040" },
      { name: "Software & Subscriptions", code: "5050" },
      { name: "Bank & Processing Fees", code: "5060", systemKey: "bank_fees" },
      { name: "Insurance — Property & Liability", code: "5070", reportTag: "insurance" },
      { name: "Professional Services", code: "5080" },
      { name: "Advertising & Communications", code: "5090" },
    ],
  },
  {
    name: "Church Repairs & Maintenance",
    code: "5100",
    type: "expense",
    reportTag: "expense_facilities",
    lines: [
      { name: "Building & Property Improvements", code: "5110", reportTag: "capital_improvements" },
      { name: "Equipment Maintenance", code: "5120" },
      { name: "Janitorial", code: "5130" },
      { name: "Grounds & Lawn Care", code: "5140" },
      { name: "Snow Removal", code: "5150" },
      { name: "HVAC Service", code: "5160" },
      { name: "Pest Control", code: "5170" },
    ],
  },
  {
    name: "Church Utilities",
    code: "5200",
    type: "expense",
    reportTag: "expense_facilities",
    lines: [
      { name: "Electric", code: "5210" },
      { name: "Gas", code: "5220" },
      { name: "Water & Sewer", code: "5230" },
      { name: "Garbage", code: "5240" },
      { name: "Phone & Internet", code: "5250" },
      { name: "Streaming & Media Services", code: "5260" },
    ],
  },
  {
    name: "Salary & Benefits",
    code: "5300",
    type: "expense",
    reportTag: "expense_staff",
    lines: [
      { name: "Pastor Salary", code: "5310", reportTag: "pastor_salary" },
      { name: "Pastor Housing Allowance", code: "5315", reportTag: "pastor_housing" },
      { name: "Staff Salaries & Wages", code: "5320", reportTag: "staff_salary" },
      { name: "Contract Labor (1099)", code: "5330" },
      { name: "Payroll Taxes", code: "5340" },
      { name: "Health Insurance", code: "5350", reportTag: "health_benefits" },
      { name: "Retirement/Pension", code: "5360", reportTag: "pension" },
      { name: "Continuing Education", code: "5370" },
      { name: "Mileage & Expense Reimbursements", code: "5380" },
    ],
  },
  {
    name: "Parsonage Expenses",
    code: "5400",
    type: "expense",
    reportTag: "expense_parsonage",
    lines: [
      { name: "Parsonage Utilities", code: "5410" },
      { name: "Parsonage Repairs & Maintenance", code: "5420" },
      { name: "Parsonage Insurance", code: "5430" },
      { name: "Parsonage Mortgage/Rent", code: "5440" },
      { name: "Parsonage Furnishings", code: "5450" },
    ],
  },
  {
    name: "Ministries",
    code: "5500",
    type: "expense",
    reportTag: "expense_ministries",
    lines: [
      { name: "Children's Ministry", code: "5510" },
      { name: "Youth Ministry", code: "5520" },
      { name: "Worship & Music", code: "5530" },
      { name: "Adult Discipleship / Small Groups", code: "5540" },
      { name: "Missions & Outreach", code: "5550", reportTag: "local_missions" },
      { name: "Benevolence", code: "5560", reportTag: "benevolence" },
      { name: "Hospitality & Fellowship", code: "5570" },
      { name: "Events (VBS, revivals)", code: "5580" },
    ],
  },
  {
    name: "Denominational & Missions Giving",
    code: "5600",
    type: "expense",
    reportTag: "expense_connectional",
    lines: [
      { name: "District/Conference Apportionments", code: "5610", reportTag: "apportionments" },
      { name: "World/General Missions", code: "5620", reportTag: "world_missions" },
      { name: "Other Denominational Giving", code: "5690", reportTag: "other_connectional" },
    ],
  },
  {
    name: "Other Expenses",
    code: "5900",
    type: "expense",
    reportTag: "expense_other",
    lines: [
      { name: "Debt Interest", code: "5910", reportTag: "debt_interest" },
      { name: "Miscellaneous Expense", code: "5990" },
    ],
  },
];

/** Denomination-specific names for the same lines; everything else is shared. */
const DENOMINATION_RENAMES: Partial<Record<Denomination, Record<string, string>>> = {
  nazarene: {
    "District/Conference Apportionments": "District Ministry Budget",
    "World/General Missions": "World Evangelism Fund",
  },
  umc: {
    "District/Conference Apportionments": "Conference Apportionments",
    "World/General Missions": "General Church Apportionments",
  },
};

export type SeedAccount = {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  type: AccountType;
  isCategory: boolean;
  isSystem: boolean;
  systemKey: SystemKey | null;
  reportTag: string | null;
  sortOrder: number;
};

/** Flattens the default chart into rows ready to insert, with fresh ids. */
export function buildSeedAccounts(
  denomination: Denomination | null,
  newId: () => string = () => crypto.randomUUID(),
): SeedAccount[] {
  const renames = (denomination && DENOMINATION_RENAMES[denomination]) || {};
  const rows: SeedAccount[] = [];
  let order = 0;
  for (const category of DEFAULT_CHART) {
    const categoryId = newId();
    rows.push({
      id: categoryId,
      parentId: null,
      code: category.code,
      name: category.name,
      type: category.type,
      isCategory: true,
      isSystem: true,
      systemKey: null,
      reportTag: category.reportTag ?? null,
      sortOrder: order++,
    });
    for (const line of category.lines) {
      rows.push({
        id: newId(),
        parentId: categoryId,
        code: line.code,
        name: renames[line.name] ?? line.name,
        type: category.type,
        isCategory: false,
        isSystem: true,
        systemKey: line.systemKey ?? null,
        reportTag: line.reportTag ?? category.reportTag ?? null,
        sortOrder: order++,
      });
    }
  }
  return rows;
}

/** Cash accounts: what "how much money do we have" counts. */
export const CASH_SYSTEM_KEYS: SystemKey[] = [
  "operating_checking",
  "savings",
  "stripe_clearing",
  "undeposited_funds",
];
