# Finance Phase 1: how the build maps to the spec

Spec: [`PHASE_1_SPEC.md`](./PHASE_1_SPEC.md). Migration: `supabase/migrations/0188_finance_ledger.sql`.

## Rollout

- `finance` is a feature key that **ships off** (`defaultEnabled: false`). A platform admin turns it on per church
  (dev environment, then the pilot church). Until then nothing changes for anyone.
- When it is on, the sidebar's **Giving** row becomes **Finance** (`hiddenWhenAny` in `nav-items.ts`). Giving keeps
  its own pages and its own `giving` grant, so donor records never open to someone who only has Finance.
- Migration 0188 is additive. It must be applied to the target database (dev first) before the feature is enabled.

## Names

The spec's tables carry a `finance_` prefix: `finance_ledger_transactions`, `finance_ledger_entries`,
`finance_expenses`, `finance_bills`, and so on. **Funds are the existing `giving_funds`**, extended with
`finance_restriction`, `finance_description`, `finance_target_cents` and `finance_income_account_id`. One fund
list serves the giving page and the books, so a designated gift lands in the same fund it was given to.

## Roles

| Finance role | Who | How |
|---|---|---|
| Treasurer | Church admins, always. A team member with the Finance grant and `finance_members.role = 'treasurer'`. | Writes. |
| Pastor | A team member with the Finance grant and `finance_members.role = 'pastor'`. | Reads. |
| Board | A team member with the Finance grant and no finance role set (the default). | Reads. |

`public.finance_role(church)` (RLS) and `lib/finance/server.ts` (`requireFinance`, `requireTreasurer`) agree on this.
Platform admins who step into a church act as treasurer through `finance_actor_can_write` (service role only).

## The database's rules (tested in `tests/database/finance-ledger.test.ts`)

- Posted transactions balance in total **and per fund** (deferred constraint trigger).
- Posted lines are never edited or deleted. Headers change only from posted to void.
- `finance_void_transaction` marks the original void and posts a reversing transaction on the void date. Reports
  count both, so closed months never move and the void nets to zero from its date.
- Nothing posts on or before the latest `finance_period_closes.period_end`.
- Browsers only read (`select` for any finance role, the audit log for treasurers only). Writes go through server
  actions with the service role, or the atomic functions `finance_post_transaction`, `finance_record_expense`,
  `finance_void_transaction`, `finance_skip_bill`, `finance_close_period`, `finance_replace_budget_lines` and
  `finance_adopt_budget`, which each check the actor themselves.
- Adopted budgets are frozen (one adopted per fiscal year). Amendments are a new version.
- The audit log can't be edited. Deleting a person's account clears their id from records and leaves the records.

## Bills (added to this build)

`finance_bills` is a schedule: frequency, first due date (the anchor, so the 31st stays the last day of short months),
next due date, and an expected amount (`is_variable` for utilities). Paying a bill records an expense through
`finance_record_expense` with `bill_id` and `bill_due_date`, which also marks that due date paid and moves the bill
forward. Cash basis: nothing reaches the ledger until a bill is paid.

**Committed** (`lib/finance/bills.ts → committedBills`) is every owed due date from today through the church's
horizon (30 days by default), overdue ones included. The Overview shows **Available to spend** as unrestricted cash
minus bills committed from unrestricted funds.

Reminders go through the existing staff notifications (`finance_bills_due` event), sent by the daily Finance cron.

## Giving → ledger

`lib/finance/giving-sync.ts` reads `giving_donations` and `giving_payouts` and posts each one once (a `source_key`
such as `donation:<id>` is unique per church). It never writes to Giving's tables and doesn't change the Stripe
webhook path. It runs from the Finance cron and when the Overview loads.

## Library map

| File | What |
|---|---|
| `lib/finance/money.ts` | Cents formatting and parsing, exact proportional allocation |
| `lib/finance/dates.ts` | Calendar-date math, fiscal years (named for the year they end), period presets |
| `lib/finance/chart.ts` | Default chart of accounts (§5), system keys, report tags |
| `lib/finance/reports.ts` | Income & Expense, Fund Balances, Balance Sheet, trend, "things to know" (pure) |
| `lib/finance/budget-math.ts` | Budget builder arithmetic (pure) |
| `lib/finance/bills.ts` | Bill schedules, committed total, reminders (pure) |
| `lib/finance/server.ts` | Access checks, reads, error wording, audit helper |
| `lib/finance/giving-sync.ts` | Giving postings |
| `lib/finance/giving-postings.ts` | The ledger lines for gifts, refunds and payouts (pure, unit-tested) |
| `lib/finance/overview.ts` | Everything the Overview shows, in one read |
| `lib/finance/bill-reminders.ts` | Queues `finance_bills_due` staff notifications |
| `lib/finance/board-packet.ts` | Board packet figures, narrative, PDF, email, monthly draft |
| `lib/finance/report-data.ts`, `report-csv.ts` | Report reads and CSV export |
| `lib/finance/budget-builder.ts` | Budget builder reads and writes |
| `lib/finance/spending-queries.ts`, `expense-input.ts` | Spending lists, expense form validation |
| `lib/finance/settings-queries.ts`, `audit-labels.ts` | Settings reads, plain-words audit history |

## Daily job

`/api/webhooks/finance/daily` (Vercel cron, 11:00 UTC, `CRON_SECRET`) runs for every church with Finance on and
the books set up: Giving sync, bill reminders, then last month's board packet draft. Each step is idempotent and
one church's failure doesn't stop the rest.

## Not in this build

- Importing last year's actuals from a CSV into the budget builder (the builder starts from this year's actuals or
  a blank sheet).
- Bank feeds and automatic reconciliation: the treasurer marks the date the bank statement was matched.
