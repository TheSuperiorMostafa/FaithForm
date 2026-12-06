# FaithForm Finance — Phase 1 Build Spec (Giving → Finance: Expenses, Budgets, Reports)

**Owner:** JB (product) · **Build:** Mostafa · **Status:** Draft v1 for estimation · **Date:** Dec 6, 2026

> **Added to this build (Dec 6, 2026):** Bills / AP. Recurring bills (utilities, insurance, mortgage) with due dates and reminders. Feeds "committed" on the Overview. (This moves "bills/AP" out of §9 Non-goals.)
>
> **Implementation notes** (how the build maps to this spec) are in [`IMPLEMENTATION.md`](./IMPLEMENTATION.md).

---

## 0. TL;DR for Mostafa

We're turning **Giving** into a full **Finance** section: giving (already built), expenses, budgets, and financial reports, all running on one ledger. The deliverable is something a volunteer church treasurer could run a 50–250 person church on in place of QuickBooks or Aplos. The pastor gets a one-screen answer to "how are we doing?" and the board gets a monthly packet that builds itself.

**The non-negotiable architecture decision:** build a **double-entry, fund-aware ledger underneath**, even though the UI looks like simple budgeting software. Every screen (expenses, giving, budgets, reports) reads from and writes to `ledger_entries`. If we ship a flat "expenses table" first and bolt accounting on later, that's a rewrite. Getting the data model right is the whole job; the UI can stay simple.

This document covers Phase 1 only, and Phase 1 has to be correct. Before you estimate, read §10 (open decisions) and flag anything that blocks.

---

## 1. Why we're building this

- **It closes switches.** Planning Center has no accounting. It only exports CSVs, and churches on it pay separately for Aplos ($79–$229/mo) or QuickBooks. Folding accounting into the FaithForm subscription cancels a line item, and that number goes straight into the Software Cost Calculator.
- **It's the data layer for denominational reporting.** The UMC year-end reporting demo needs 49 of its 158 fields (Tables 2 and 3: assets, expenses, income, apportionments) from a treasurer's month-end close. Once the ledger exists, those fields can come straight from it. Nazarene annual pastor/district reports work the same way.
- **It goes after real pastor pain** (from "Issues Pastors Face" → Finances & Stewardship): understanding the current financial position, separating available money from designated money, explaining finances to non-financial leaders, preparing board updates, and deciding what to spend when income is uncertain.

**Product filter:** every feature has to cut pastor or treasurer minutes. If a feature only adds data entry, it doesn't ship.

---

## 2. Naming & navigation

Rename the **Giving** nav item to **Finance**. "Accounting" scares pastors and suggests CPA-grade liability. "Finance" is neutral. (JB's final call, see §10.)

```
Finance
├── Overview        (pastor/board dashboard)
├── Giving          (existing: donations, donors, statements, batches)
├── Expenses        (new: transactions, receipts, vendors)
├── Budgets         (new: annual budget, builder, budget vs actual)
├── Reports         (new: income & expense, by fund, balance sheet, board packet)
├── Funds           (new: general + designated/restricted funds)
└── Settings        (chart of accounts, fiscal year, roles, board packet)
```

---

## 3. Users & permissions

The day-to-day user is the **treasurer** (often a volunteer or retired bookkeeper), not the pastor. Design for the treasurer's workflow and the pastor's glance.

| Role | Can do | Can't do |
|---|---|---|
| **Treasurer / Finance Admin** | Everything: entries, budgets, chart of accounts, close periods, board packet | — |
| **Pastor** | Overview, reports, view budgets, optional board-packet review | Edit posted entries (configurable) |
| **Finance Committee / Board** | Read reports, budgets, board packet; comment | Any writes |

**Donor-level privacy:** a church setting controls whether the pastor can see individual giving. Many churches deliberately keep it hidden, and that's a real pastoral norm. Finance reports default to **aggregate only**. Donor detail stays in Giving behind its own permission.

**Supabase:** every table carries `church_id`, and **RLS policies are written and tested before any finance table hits production.** This is financial data, so "RLS enabled, zero policies" (the NYI stopgap) is not acceptable here. Build it in the dev environment first, following the deploy rule.

---

## 4. Data model (Supabase / Postgres)

All money is stored as **integer cents**. All tables get `church_id`, `created_at`, `created_by`, `updated_at`.

### 4.1 Chart of accounts

JB's "categories" are **parent accounts**, and "line items" are **child accounts**. The UI shows exactly that.

```sql
finance_accounts (
  id uuid pk,
  church_id uuid,
  parent_id uuid null,          -- category → line item
  code text,                    -- e.g. 6100, optional for display
  name text,
  type text check (type in ('asset','liability','net_assets','income','expense')),
  is_category bool,             -- parent rows (not postable)
  is_system bool,               -- seeded defaults (renamable, not deletable if used)
  is_active bool default true,
  report_tag text null,         -- denominational report line key, see 4.8
  sort_order int
)
```

### 4.2 Funds (fund accounting)

```sql
funds (
  id uuid pk, church_id uuid,
  name text,                    -- "General Fund", "Building Fund", "Youth Mission Trip", "Benevolence"
  restriction text check (restriction in ('unrestricted','board_designated','donor_restricted')),
  description text, target_cents bigint null, is_active bool
)
```
Every church gets a **General Fund** (unrestricted) at creation. Every ledger line carries a `fund_id`.

### 4.3 The ledger (source of truth)

```sql
ledger_transactions (            -- journal header
  id uuid pk, church_id uuid,
  txn_date date,
  description text,
  source text check (source in ('manual','expense','giving','cash_batch','import','budget_adjustment','closing','transfer')),
  source_ref uuid null,          -- FK-ish pointer to expense/donation/batch
  status text check (status in ('draft','posted','void')),
  vendor_id uuid null,
  posted_at timestamptz, posted_by uuid,
  void_reason text null
)

ledger_entries (                 -- lines; must balance per transaction
  id uuid pk, transaction_id uuid, church_id uuid,
  account_id uuid,
  fund_id uuid,
  ministry_id uuid null,         -- optional ministry tag for reporting
  amount_cents bigint,           -- signed: debit +, credit −
  memo text
)
```
**Invariant (enforce in a DB function/trigger on post):** `sum(amount_cents) = 0` per transaction. Also enforce that **each fund balances** within a transaction, or auto-insert interfund lines. Posted transactions are **never edited**. Corrections are voids or reversing entries. That's the audit trail.

### 4.4 Expenses (UI object that generates ledger entries)

```sql
expenses (
  id uuid pk, church_id uuid,
  expense_date date, vendor_id uuid null,
  amount_cents bigint,
  payment_method text,           -- check, card, ach, cash, reimbursement
  check_number text null,
  status text check (status in ('draft','posted','void')),
  transaction_id uuid null,      -- set when posted
  notes text
)
expense_splits (expense_id, account_id, fund_id, ministry_id, amount_cents)  -- one receipt, multiple lines
attachments (id, church_id, owner_type, owner_id, storage_path, mime, uploaded_by)
vendors (id, church_id, name, email, phone, address, is_1099 bool, default_account_id null)
```

### 4.5 Giving → ledger (existing data, new postings)

- **Stripe donation:** credit income (account from the donation's fund/designation), debit **Stripe Clearing** (asset). Processing fee: debit **Bank & Processing Fees** (expense), credit Stripe Clearing. **Payout:** debit Operating Checking, credit Stripe Clearing. This is what makes the books tie to the bank, and it shows the board real fee costs (backs up our no-markup claim).
- **Cash/check batch:** credit income per fund, debit **Undeposited Funds**. Deposit to the bank: debit Checking, credit Undeposited Funds.
- **Designated gifts** post to the restricted fund, not General. This is the most important correctness rule in the whole system.

### 4.6 Budgets

```sql
budgets (
  id uuid pk, church_id uuid,
  fiscal_year int, name text,          -- "2027 Budget", "2027 — Conservative"
  status text check (status in ('draft','proposed','adopted','archived')),
  based_on text,                       -- 'prior_actuals','prior_budget','blank'
  assumptions jsonb,                   -- {income_pct: 8, expense_pct: 4, overrides: {...}, seasonality: 'prior_year'}
  adopted_at timestamptz null, adopted_by uuid null, adoption_note text   -- e.g. "Board vote 11/17"
)
budget_lines (budget_id, account_id, fund_id, ministry_id null, month int 1..12, amount_cents bigint)
```
Only one `adopted` budget per fiscal year. Drafts can be compared side by side.

### 4.7 Periods, board packets, audit

```sql
fiscal_settings (church_id pk, fiscal_year_start_month int default 1, basis text default 'cash',
                 reconciled_through date null)                         -- manual, printed on the board packet
period_closes (church_id, period_end date, closed_at, closed_by)     -- locks posting on/before date
board_packets (id, church_id, period_end date, status ('draft','approved','sent'),
               narrative_draft text, narrative_final text, pdf_path text,
               approved_by uuid null, approved_at timestamptz null, sent_at timestamptz null, recipients jsonb)
audit_log (id, church_id, actor_id, action, entity_type, entity_id, before jsonb, after jsonb, at timestamptz)
```

### 4.8 Denominational report tags

Seed default accounts with `report_tag`s (e.g., UMC Table 2/3 line keys, Nazarene report lines) at onboarding based on the church's denomination. Nothing reads these in Phase 1. It's a single column now that saves a painful backfill later.

---

## 5. Default chart of accounts (seeded, editable)

Churches can rename, add, deactivate, and reorder. Categories in **bold**. ★ marks additions to JB's original list, each with the reason.

### Income
- **Tithes & Offerings:** General Tithes & Offerings, Online Giving, Loose Plate/Cash
- **Designated & Special Offerings:** Easter, Christmas, Missions Offerings, Building Fund, Benevolence, Other Designated
- **Facility Income** ★: Building/Gym Rentals, Parsonage Rent
- **Events & Fundraisers:** Event Registrations, Fundraisers, VBS/Camp Fees
- **Other Income:** Interest, Grants, Miscellaneous

### Expenses
- **Church General & Admin:** Office Supplies, Kitchen Supplies, Furniture & Equipment, Postage & Printing, Software & Subscriptions ★, Bank & Processing Fees ★ (Stripe fees land here automatically), Insurance — Property & Liability ★, Professional Services (accounting/legal) ★, Advertising & Communications ★
- **Church Repairs & Maintenance:** Building & Property Improvements, Equipment Maintenance, Janitorial, Grounds & Lawn Care ★, Snow Removal ★, HVAC Service ★, Pest Control ★
- **Church Utilities:** Electric ★, Gas, Water & Sewer, Garbage, Phone & Internet, Streaming & Media Services
- **Salary & Benefits:** Pastor Salary, Pastor Housing Allowance ★ (see §8), Staff Salaries & Wages, Contract Labor (1099), Payroll Taxes, Health Insurance, Retirement/Pension, Continuing Education ★, Mileage & Expense Reimbursements ★
- **Parsonage Expenses:** Parsonage Utilities, Parsonage Repairs & Maintenance, Parsonage Insurance, Parsonage Mortgage/Rent, Parsonage Furnishings
- **Ministries:** Children's, Youth, Worship & Music, Adult Discipleship / Small Groups, Missions & Outreach, Benevolence, Hospitality & Fellowship, Events (VBS, revivals)
- **Denominational & Missions Giving** ★ (*recommended 8th category*): District/Conference Apportionments or Budgets, World/General Missions, Other Denominational Giving. *Why:* for Nazarene and UMC churches this is often one of the largest lines, it's reported separately on denominational forms, and burying it under "Other" breaks the report mapping.
- **Other Expenses:** Debt Interest ★, Miscellaneous

### Balance sheet (system, mostly invisible to the pastor)
Operating Checking, Savings, Stripe Clearing, Undeposited Funds, Payroll Liabilities, Loans Payable, Net Assets — Unrestricted, Net Assets — Restricted.

---

## 6. Phase 1 features (correct, simple, usable weekly)

### 6.1 Setup wizard (≤15 minutes)
1. Fiscal year start, cash basis (default).
2. Pick denomination → seeds chart of accounts + report tags.
3. Funds: General is created automatically; add any designated funds in use ("Do you hold money for a specific purpose? Building fund, missions trip…").
4. **Opening balances:** bank balance + each fund's balance as of the start date. Without this, fund reports are wrong forever. Keep it to one screen.
5. Optional: import last year's actuals (CSV from QuickBooks/Aplos/spreadsheet) so the budget builder has history.

### 6.2 Expenses
- Quick-add: date, vendor (typeahead, creates on the fly), amount, category → line item, fund (defaults to General), payment method, receipt photo.
- **Split** one receipt across lines/funds (e.g., Walmart: kitchen + VBS).
- Vendor memory: the last-used account pre-fills.
- List view with filters (date, category, fund, ministry, vendor, missing receipt).
- **"Missing receipt" flag** shown in the list and the treasurer's to-do.
- Void and reverse instead of delete once posted.

### 6.3 Giving into the ledger
- Backfill: post existing Stripe donations + manual/cash batches as ledger transactions (idempotent job keyed on donation id).
- Going forward: post on donation success / payout / batch save.

### 6.4 Budgets
- **Create from:** last year's actuals, last year's budget, or blank.
- **Global assumptions:** income % change, expense % change (JB's example: +8% / +4%).
- **Per-category and per-line overrides** (e.g., salary is a fixed number the board set; utilities +10%).
- **Lock** lines so global % doesn't touch them.
- **Seasonality:** spread annual amounts evenly (1/12) or by last year's monthly pattern. This matters: summer giving dips, December spikes.
- Live **surplus/(deficit)** at the top while editing.
- **Versions:** duplicate a draft ("Conservative" vs "Growth") and compare side by side.
- **Adopt:** records date + note ("Board approved 11/17"), locks the budget, and makes it the comparison baseline. Mid-year amendments create a new version with an audit trail.

### 6.5 Reports
- **Income & Expense Statement** (budget vs actual): month / quarter / YTD / custom range, columns Actual · Budget · Variance $ · Variance %, collapsible to categories. Label it **"Income & Expense"** or **"Statement of Activities,"** not "Profit & Loss." Churches don't have profit, and boards and auditors will notice. Bottom line reads **Net Surplus / (Deficit)**.
- **Quarterly and annual** versions of the same report (JB's ask) via period presets.
- **Fund Balances:** beginning balance, + income, − expenses, ± transfers, = ending, for every fund. This is the "how much of our cash can we actually spend" report.
- **Expense detail** by category/vendor/ministry with drill-down to the receipt.
- **Simple Balance Sheet** (Statement of Financial Position): cash accounts, liabilities, net assets split unrestricted/restricted.
- Export: PDF + CSV for every report.

### 6.6 Board packet, auto-built monthly
- **One PDF per month, generated automatically after month-end:** cover page (church name, month, prepared by), Income & Expense vs budget (month + YTD), Fund Balances, Balance Sheet, reconciliation status, and a **plain-English narrative** written by Claude from the numbers. Example: "Giving is 6% behind budget YTD, driven by a weaker July–August. Utilities are 18% over budget, mostly the October HVAC repair…"
- **Reconciliation status:** the treasurer sets a manual "reconciled through [date]" field, and the packet prints it.
- **Narrative guardrails:** Claude only gets the report numbers (aggregates, no donor names or individual giving), only states figures that appear in the attached reports, and flags anything it can't explain as "ask the treasurer" instead of guessing at a cause. Generate it as a draft every time. Nothing goes out without treasurer approval.
- **Workflow:** packet draft ready → treasurer edits the narrative inline → approves → sends to a saved board/finance committee list (email with the PDF attached + a link in FaithForm for board-role users). Store every sent version.
- **Settings:** which reports to include, recipient list, send day (e.g., 5 days before the monthly board meeting), and optional pastor review before sending.
- *Why it's here:* it's the most visible proof of value to the board, which approves the software spend, and it replaces an evening of spreadsheet work every month starting with the first month-end.

### 6.7 Overview (pastor/board dashboard)
Four numbers and a chart, nothing more:
1. **Available to spend** = unrestricted cash balance
2. **YTD income vs budget** (% and $)
3. **YTD expenses vs budget**
4. **Net surplus/(deficit) YTD**
+ 12-month giving vs expense trend line + "3 things to know" (pulled from the latest board-packet narrative; between packets, rule-based: categories >10% over budget).

### 6.8 Controls
- Period close/lock by the treasurer.
- Audit log on every create/post/void/edit of budgets and settings.
- Restricted-fund guardrail: warn (don't block) when an expense posted to a restricted fund would push it negative, or when a General-fund expense is coded to a line that normally belongs to a designated fund.

---

## 7. Church-specific rules to get right

- **Fund accounting is the core.** Designated gifts must only be spent on their purpose, and the books must show it. Mixing them up is both a trust failure and a legal one.
- **Cash basis.** Most small churches run cash basis, and that's all Phase 1 supports.
- **Minister's housing allowance (IRC §107).** It has to be **designated by the board in advance** of the year it applies to. The budget builder should prompt for it: "Has your board designated the 2027 housing allowance?" Store the designation (amount, date, minutes note) and track it as its own line. **We record and remind. We do not give tax advice or compute the minister's taxes.**
- **Payroll: integrate, don't build.** Post payroll journals (from Gusto/QuickBooks Payroll export or a manual summary) into Salary & Benefits and Payroll Liabilities. Don't calculate withholding. Ministers have dual tax status, and that liability isn't ours to carry.
- **Churches aren't required to file a Form 990**, but boards, denominations, and lenders still want clean statements. Make the reports look like what a CPA would expect.
- **Interfund transfers** (board moves money from General to Building) are a first-class action, not a hack.
- **Liability posture in copy:** "FaithForm keeps your records and builds your reports. Your treasurer and accountant remain responsible for filings." Put it in the ToS and onboarding.

---

## 8. Sequencing, pilot & ship gate

**Scope:** §4 data model, §5 chart, §6 (setup, expenses, giving postings, budgets, 5 reports, monthly board packet, overview, controls), RLS + audit. Mostafa to estimate.

**Ship gate:** one pilot church's treasurer runs a full month-end on it, the numbers tie to the bank, and the board receives the packet.

**Pilot:** run it with one founding church whose treasurer is engaged, ideally someone with bookkeeping experience who will be blunt. Run in parallel with their current system for one month before they switch.

**Deploy rule applies:** dev environment → build → test → review → production → pilot church. Ledger migrations get extra care. A bad migration on financial data is the kind of mistake that ends the relationship with a church.

---

## 9. Non-goals (this build)

- Bank feeds, auto-categorization, receipt capture by text/email, bank reconciliation screen
- Purchase/reimbursement approvals, ministry-leader budget views, ~~bills/AP~~ (added to this build), 1099 reporting, two-counter cash flow
- Payroll processing or tax calculation
- Tax filing of any kind
- Multi-entity / multi-campus consolidation
- Accrual accounting
- Two-way QuickBooks/Xero sync
- Investment/endowment management

---

## 10. Open decisions (JB) — blockers marked 🔴

1. 🔴 **System of record or sync layer?** Recommendation: FaithForm *is* the books for 50–250 churches, with a QuickBooks/CPA export (CSV/IIF + trial balance) for churches that keep an outside accountant. Building a two-way QuickBooks sync is a maintenance trap.
2. **Name:** Finance (recommended) vs Accounting vs Stewardship.
3. **Pricing:** included in the median tier (switch-closer, replaces Aplos/QuickBooks cost) vs paid add-on. Recommendation: included.
4. **Pastor sees individual giving?** Per-church setting, default OFF.
5. **Ministries as a dimension** (`ministry_id` tag) vs only as expense accounts. Recommendation: both. Accounts for reporting, the tag for per-ministry views across accounts.
6. **Migration offer:** do we do white-glove imports (Emory/JB) for the first 10 churches? Recommendation: yes. It's the switching cost, and it teaches us the edge cases.

---

## 11. When to cut scope

If it runs long, cut in this order: balance sheet report → budget version compare → seasonality (ship even 1/12 first) → board packet auto-send (keep generate + download; the treasurer emails it) → expense splits. **Never cut:** funds on every line, the balanced-entry invariant, opening balances, RLS, the audit log, void-not-delete.

## 12. Acceptance tests

- Recording a $100 designated Building Fund gift via Stripe shows: income in Building Fund, fee in Processing Fees, payout clears Stripe Clearing to zero.
- Fund Balances ending balance = opening + income − expenses ± transfers, for every fund, every period.
- Sum of all fund balances = sum of cash accounts (cash basis, no liabilities).
- Budget built from last year +8% income / +4% expense with salary locked reproduces those numbers exactly, and monthly lines sum to the annual figure.
- A posted entry can't be edited, only voided, and the void shows up in the audit log and is reversed in reports.
- Posting into a closed period is rejected.
- A board-role session can't write anything or read any donor record, and a church can never read another church's rows (RLS tests, not just UI).
- Income & Expense for Q1 = Jan + Feb + Mar month reports.
- Every dollar figure in the board-packet narrative matches a figure in the attached reports (automated check before the draft is shown), and the narrative input contains no donor-level data.
- A board packet can't be sent until a treasurer-role user approves it.
