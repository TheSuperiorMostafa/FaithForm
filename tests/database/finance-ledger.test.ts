import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { asUser, connect, one, refused, staffUser, suiteOptions, type Client } from "./groups-fixtures";

/**
 * Migration 0188 (Finance ledger) against the whole migration chain: the spec's
 * acceptance tests that live in the database (§12), attacked through the
 * browser's own door (the `authenticated` role) and through the service-only
 * commands.
 */

type Books = {
  church: string;
  treasurer: string;
  board: string;
  general: string;
  building: string;
  a: Record<string, string>;
};

const ACCOUNTS: [string, string, string | null][] = [
  ["checking", "asset", "operating_checking"],
  ["clearing", "asset", "stripe_clearing"],
  ["undeposited", "asset", "undeposited_funds"],
  ["na_unrestricted", "net_assets", "net_assets_unrestricted"],
  ["na_restricted", "net_assets", "net_assets_restricted"],
  ["transfers", "net_assets", "interfund_transfers"],
  ["online", "income", "online_giving"],
  ["fees", "expense", "bank_fees"],
  ["supplies", "expense", null],
  ["kitchen", "expense", null],
  ["electric", "expense", null],
];

async function books(client: Client, featureOn = true): Promise<Books> {
  const church = randomUUID();
  await client.query(`insert into public.churches (id, name, slug, timezone) values ($1, 'Finance Church', $2, 'America/New_York')`, [
    church,
    `fin-${church.slice(0, 8)}`,
  ]);
  if (featureOn) {
    await client.query(`insert into public.church_features (church_id, feature_key, enabled) values ($1, 'finance', true)`, [church]);
  }
  const treasurer = await staffUser(client, church, { role: "admin" });
  const board = await staffUser(client, church, { role: "viewer", features: ["finance"] });
  const general = (
    await one<{ id: string }>(
      client,
      `insert into public.giving_funds (church_id, name, slug, is_default, finance_restriction) values ($1, 'General', 'general', true, 'unrestricted') returning id`,
      [church],
    )
  ).id;
  const building = (
    await one<{ id: string }>(
      client,
      `insert into public.giving_funds (church_id, name, slug, finance_restriction) values ($1, 'Building', 'building', 'donor_restricted') returning id`,
      [church],
    )
  ).id;
  const a: Record<string, string> = {};
  for (const [name, type, key] of ACCOUNTS) {
    a[name] = (
      await one<{ id: string }>(
        client,
        `insert into public.finance_accounts (church_id, name, type, system_key) values ($1, $2, $3, $4) returning id`,
        [church, name, type, key],
      )
    ).id;
  }
  return { church, treasurer, board, general, building, a };
}

async function cleanup(client: Client, church: string) {
  await client.query("reset role");
  await client.query(`delete from auth.users where id in (select user_id from public.church_users where church_id = $1)`, [church]);
  await client.query(`delete from public.churches where id = $1`, [church]);
}

function line(account: string, fund: string, cents: number, memo?: string) {
  return { account_id: account, fund_id: fund, amount_cents: cents, memo };
}

async function post(client: Client, b: Books, actor: string | null, header: Record<string, unknown>, lines: unknown[]) {
  return (
    await one<{ id: string }>(client, `select public.finance_post_transaction($1, $2, $3::jsonb, $4::jsonb) as id`, [
      b.church,
      actor,
      JSON.stringify({ txn_date: "2027-01-15", description: "Test", source: "manual", ...header }),
      JSON.stringify(lines),
    ])
  ).id;
}

async function errorOf(client: Client, run: () => Promise<unknown>): Promise<string> {
  await client.query("savepoint probe");
  try {
    await run();
    await client.query("release savepoint probe");
    return "";
  } catch (error) {
    await client.query("rollback to savepoint probe");
    return (error as Error).message;
  }
}

async function balance(client: Client, b: Books, account: string, fund?: string): Promise<number> {
  const row = await one<{ total: string | null }>(
    client,
    `select sum(amount_cents) as total from public.finance_account_totals($1, null, null)
      where account_id = $2 and ($3::uuid is null or fund_id = $3)`,
    [b.church, account, fund ?? null],
  );
  return Number(row.total ?? 0);
}

test("finance ledger (0188)", suiteOptions, async (t) => {
  const client = await connect();
  const b = await books(client);
  const other = await books(client);
  try {
    await t.test("a balanced entry posts; unbalanced and fund-unbalanced entries are refused", async () => {
      await client.query("begin");
      try {
        const id = await post(client, b, b.treasurer, {}, [
          line(b.a.checking, b.general, 5000),
          line(b.a.na_unrestricted, b.general, -5000),
        ]);
        assert.ok(id);
        assert.match(
          await errorOf(client, () => post(client, b, b.treasurer, {}, [line(b.a.checking, b.general, 5000), line(b.a.na_unrestricted, b.general, -4000)])),
          /finance_unbalanced/,
        );
        assert.match(
          await errorOf(client, () =>
            post(client, b, b.treasurer, {}, [line(b.a.checking, b.building, 5000), line(b.a.na_unrestricted, b.general, -5000)]),
          ),
          /finance_fund_unbalanced/,
        );
        assert.match(
          await errorOf(client, () => post(client, b, b.treasurer, {}, [line(b.a.checking, other.general, 5000), line(b.a.na_unrestricted, other.general, -5000)])),
          /finance_invalid_fund/,
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("a $100 Building gift via Stripe: income in Building, fee in Processing Fees, payout clears to zero", async () => {
      await client.query("begin");
      try {
        await post(client, b, null, { source: "giving", source_key: "donation:1" }, [
          line(b.a.clearing, b.building, 10000),
          line(b.a.online, b.building, -10000),
          line(b.a.fees, b.building, 320),
          line(b.a.clearing, b.building, -320),
        ]);
        // Idempotent: the same donation never posts twice.
        await post(client, b, null, { source: "giving", source_key: "donation:1" }, [
          line(b.a.clearing, b.building, 10000),
          line(b.a.online, b.building, -10000),
        ]);
        await post(client, b, null, { source: "giving", source_key: "payout:1" }, [
          line(b.a.checking, b.building, 9680),
          line(b.a.clearing, b.building, -9680),
        ]);
        assert.equal(await balance(client, b, b.a.online, b.building), -10000);
        assert.equal(await balance(client, b, b.a.online, b.general), 0);
        assert.equal(await balance(client, b, b.a.fees, b.building), 320);
        assert.equal(await balance(client, b, b.a.clearing), 0);
        assert.equal(await balance(client, b, b.a.checking, b.building), 9680);
        // A null actor may only post automatic sources.
        assert.match(
          await errorOf(client, () => post(client, b, null, { source: "manual" }, [line(b.a.checking, b.general, 1), line(b.a.na_unrestricted, b.general, -1)])),
          /finance_treasurer_required/,
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("posted entries cannot be edited, only voided; the void is audited and reverses in reports", async () => {
      await client.query("begin");
      try {
        const id = await post(client, b, b.treasurer, { txn_date: "2027-02-10" }, [
          line(b.a.supplies, b.general, 2500),
          line(b.a.checking, b.general, -2500),
        ]);
        assert.match(await errorOf(client, () => client.query(`update public.finance_ledger_entries set amount_cents = 1 where transaction_id = $1`, [id])), /never edited/);
        assert.match(await errorOf(client, () => client.query(`delete from public.finance_ledger_entries where transaction_id = $1`, [id])), /never edited/);
        assert.match(await errorOf(client, () => client.query(`update public.finance_ledger_transactions set description = 'x' where id = $1`, [id])), /cannot be edited/);
        assert.match(await errorOf(client, () => client.query(`delete from public.finance_ledger_transactions where id = $1`, [id])), /never deleted/);

        const reversal = (
          await one<{ id: string }>(client, `select public.finance_void_transaction($1, $2, $3, 'Entered twice', '2027-03-01') as id`, [b.church, b.treasurer, id])
        ).id;
        const original = await one<{ status: string; reversed_by: string }>(client, `select status, reversed_by from public.finance_ledger_transactions where id = $1`, [id]);
        assert.equal(original.status, "void");
        assert.equal(original.reversed_by, reversal);
        assert.equal(await balance(client, b, b.a.supplies), 0);
        const feb = await one<{ total: string }>(
          client,
          `select coalesce(sum(amount_cents), 0) as total from public.finance_account_totals($1, '2027-02-01', '2027-02-28') where account_id = $2`,
          [b.church, b.a.supplies],
        );
        assert.equal(Number(feb.total), 2500, "February still shows the original");
        const audit = await one<{ n: string }>(
          client,
          `select count(*) as n from public.finance_audit_log where church_id = $1 and action = 'void' and entity_id = $2`,
          [b.church, id],
        );
        assert.equal(Number(audit.n), 1);
        assert.match(await errorOf(client, () => client.query(`update public.finance_audit_log set action = 'x' where church_id = $1`, [b.church])), /cannot be changed/);
        assert.match(
          await errorOf(client, () => client.query(`select public.finance_void_transaction($1, $2, $3, 'again', '2027-03-01')`, [b.church, b.treasurer, id])),
          /finance_already_void/,
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("posting into a closed period is rejected; only the latest close reopens", async () => {
      await client.query("begin");
      try {
        await client.query(`select public.finance_close_period($1, $2, '2027-01-31')`, [b.church, b.treasurer]);
        assert.match(
          await errorOf(client, () => post(client, b, b.treasurer, { txn_date: "2027-01-31" }, [line(b.a.supplies, b.general, 100), line(b.a.checking, b.general, -100)])),
          /finance_period_closed/,
        );
        await post(client, b, b.treasurer, { txn_date: "2027-02-01" }, [line(b.a.supplies, b.general, 100), line(b.a.checking, b.general, -100)]);
        await client.query(`select public.finance_close_period($1, $2, '2027-02-28')`, [b.church, b.treasurer]);
        assert.match(
          await errorOf(client, () => client.query(`select public.finance_close_period($1, $2, '2027-01-31', true)`, [b.church, b.treasurer])),
          /finance_reopen_latest_only/,
        );
        await client.query(`select public.finance_close_period($1, $2, '2027-02-28', true)`, [b.church, b.treasurer]);
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("an expense splits across funds, balances per fund, and paying a bill moves it to the next due date", async () => {
      await client.query("begin");
      try {
        const bill = (
          await one<{ id: string }>(
            client,
            `insert into public.finance_bills (church_id, name, account_id, fund_id, amount_cents, frequency, first_due_date, next_due_date)
             values ($1, 'Electric', $2, $3, 41000, 'monthly', '2027-01-31', '2027-01-31') returning id`,
            [b.church, b.a.electric, b.general],
          )
        ).id;
        const expense = (
          await one<{ id: string }>(
            client,
            `select public.finance_record_expense($1, $2, $3::jsonb, $4::jsonb) as id`,
            [
              b.church,
              b.treasurer,
              JSON.stringify({ expense_date: "2027-01-28", paid_from_account_id: b.a.checking, payment_method: "ach", bill_id: bill, bill_due_date: "2027-01-31" }),
              JSON.stringify([{ account_id: b.a.electric, fund_id: b.general, amount_cents: 41250 }]),
            ],
          )
        ).id;
        assert.ok(expense);
        const next = await one<{ next_due_date: string }>(client, `select next_due_date::text from public.finance_bills where id = $1`, [bill]);
        assert.equal(next.next_due_date, "2027-02-28", "Jan 31 + 1 month stays on the last day");
        assert.match(
          await errorOf(client, () =>
            client.query(`select public.finance_record_expense($1, $2, $3::jsonb, $4::jsonb)`, [
              b.church,
              b.treasurer,
              JSON.stringify({ expense_date: "2027-01-29", paid_from_account_id: b.a.checking, bill_id: bill, bill_due_date: "2027-01-31" }),
              JSON.stringify([{ account_id: b.a.electric, fund_id: b.general, amount_cents: 41250 }]),
            ]),
          ),
          /finance_bill_already_paid/,
        );

        const split = (
          await one<{ id: string }>(client, `select public.finance_record_expense($1, $2, $3::jsonb, $4::jsonb) as id`, [
            b.church,
            b.treasurer,
            JSON.stringify({ expense_date: "2027-01-20", paid_from_account_id: b.a.checking, payment_method: "card", description: "Walmart" }),
            JSON.stringify([
              { account_id: b.a.kitchen, fund_id: b.general, amount_cents: 4000 },
              { account_id: b.a.supplies, fund_id: b.building, amount_cents: 2500 },
            ]),
          ])
        ).id;
        const exp = await one<{ amount_cents: string; transaction_id: string }>(client, `select amount_cents, transaction_id from public.finance_expenses where id = $1`, [split]);
        assert.equal(Number(exp.amount_cents), 6500);
        assert.equal(await balance(client, b, b.a.checking, b.building), -2500);
        assert.equal(await balance(client, b, b.a.checking, b.general), -45250);
        assert.match(
          await errorOf(client, () =>
            client.query(`select public.finance_record_expense($1, $2, $3::jsonb, $4::jsonb)`, [
              b.church,
              b.treasurer,
              JSON.stringify({ expense_date: "2027-01-20", paid_from_account_id: b.a.checking }),
              JSON.stringify([{ account_id: b.a.online, fund_id: b.general, amount_cents: 100 }]),
            ]),
          ),
          /finance_invalid_account/,
          "an expense can only post to expense lines",
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("sum of fund balances equals cash, and interfund transfers keep each fund balanced", async () => {
      await client.query("begin");
      try {
        await post(client, b, b.treasurer, { source: "opening", txn_date: "2026-12-31" }, [
          line(b.a.checking, b.general, 100000),
          line(b.a.na_unrestricted, b.general, -100000),
          line(b.a.checking, b.building, 30000),
          line(b.a.na_restricted, b.building, -30000),
        ]);
        await post(client, b, b.treasurer, { source: "transfer" }, [
          line(b.a.transfers, b.general, 20000),
          line(b.a.checking, b.general, -20000),
          line(b.a.checking, b.building, 20000),
          line(b.a.transfers, b.building, -20000),
        ]);
        const funds = await one<{ total: string }>(
          client,
          `select coalesce(sum(amount_cents), 0) as total from public.finance_account_totals($1, null, null) t
             join public.finance_accounts a on a.id = t.account_id where a.type in ('asset', 'liability')`,
          [b.church],
        );
        assert.equal(Number(funds.total), 130000);
        assert.equal(await balance(client, b, b.a.checking, b.building), 50000);
        assert.equal(await balance(client, b, b.a.transfers), 0);
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("a budget adopts once per year and its lines freeze", async () => {
      await client.query("begin");
      try {
        const first = (await one<{ id: string }>(client, `insert into public.finance_budgets (church_id, fiscal_year, name) values ($1, 2027, 'Conservative') returning id`, [b.church])).id;
        const second = (await one<{ id: string }>(client, `insert into public.finance_budgets (church_id, fiscal_year, name) values ($1, 2027, 'Growth') returning id`, [b.church])).id;
        await client.query(`select public.finance_replace_budget_lines($1, $2, $3, '{}'::jsonb, $4::jsonb)`, [
          b.church,
          b.treasurer,
          first,
          JSON.stringify([{ account_id: b.a.supplies, fund_id: b.general, month: 1, amount_cents: 1000 }]),
        ]);
        await client.query(`select public.finance_adopt_budget($1, $2, $3, '2026-11-17', 'Board vote 11/17')`, [b.church, b.treasurer, first]);
        assert.match(
          await errorOf(client, () => client.query(`update public.finance_budget_lines set amount_cents = 5 where budget_id = $1`, [first])),
          /finance_budget_locked/,
        );
        await client.query(`select public.finance_adopt_budget($1, $2, $3, '2027-06-01', 'Amended')`, [b.church, b.treasurer, second]);
        const statuses = await client.query(`select id, status from public.finance_budgets where church_id = $1 order by name`, [b.church]);
        assert.deepEqual(
          statuses.rows.map((r) => r.status),
          ["archived", "adopted"],
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("board members read but never write; nobody reads another church", async () => {
      // Seed something to read.
      await client.query("begin");
      try {
        await post(client, b, b.treasurer, {}, [line(b.a.checking, b.general, 700), line(b.a.na_unrestricted, b.general, -700)]);
        await client.query("savepoint seeded");
        await actAsBoard(client, b.board);
        const role = await one<{ role: string }>(client, `select public.finance_role($1) as role`, [b.church]);
        assert.equal(role.role, "board");
        const read = await client.query(`select id from public.finance_ledger_transactions where church_id = $1`, [b.church]);
        assert.equal(read.rowCount, 1);
        assert.ok(await refused(client, `insert into public.finance_vendors (church_id, name) values ($1, 'Sneaky')`, [b.church]));
        assert.ok(await refused(client, `update public.finance_accounts set name = 'x' where church_id = $1`, [b.church]));
        assert.ok(await refused(client, `delete from public.finance_budgets where church_id = $1`, [b.church]));
        assert.ok(
          await refused(client, `select public.finance_post_transaction($1, $2, '{}'::jsonb, '[]'::jsonb)`, [b.church, b.board]),
          "the posting command is service-only",
        );
        const audit = await client.query(`select id from public.finance_audit_log where church_id = $1`, [b.church]);
        assert.equal(audit.rowCount, 0, "board cannot read the audit log");
        const gifts = await client.query(`select id from public.giving_donations where church_id = $1`, [b.church]);
        assert.equal(gifts.rowCount, 0, "board cannot read donor records");
        await client.query("rollback to savepoint seeded");
      } finally {
        await client.query("rollback");
      }

      await asUser(client, b.treasurer, async () => {
        const mine = await one<{ role: string }>(client, `select public.finance_role($1) as role`, [b.church]);
        assert.equal(mine.role, "treasurer");
        const theirs = await one<{ role: string | null }>(client, `select public.finance_role($1) as role`, [other.church]);
        assert.equal(theirs.role, null);
        for (const table of ["finance_accounts", "finance_ledger_entries", "finance_settings", "finance_budgets", "finance_bills"]) {
          const rows = await client.query(`select 1 from public.${table} where church_id = $1`, [other.church]);
          assert.equal(rows.rowCount, 0, `${table} stays in its church`);
        }
      });

      await client.query("begin");
      try {
        assert.match(
          await errorOf(client, () =>
            client.query(`select public.finance_post_transaction($1, $2, $3::jsonb, $4::jsonb)`, [
              other.church,
              b.treasurer,
              JSON.stringify({ txn_date: "2027-01-01", description: "x", source: "manual" }),
              JSON.stringify([line(other.a.checking, other.general, 1), line(other.a.na_unrestricted, other.general, -1)]),
            ]),
          ),
          /finance_treasurer_required/,
          "a treasurer of one church cannot post to another",
        );
      } finally {
        await client.query("rollback");
      }
    });

    await t.test("with the feature off, nobody has a finance role", async () => {
      const off = await books(client, false);
      try {
        await asUser(client, off.treasurer, async () => {
          const role = await one<{ role: string | null }>(client, `select public.finance_role($1) as role`, [off.church]);
          assert.equal(role.role, null);
        });
      } finally {
        await cleanup(client, off.church);
      }
    });

    await t.test("deleting a church takes its books with it", async () => {
      const gone = await books(client);
      await post(client, gone, gone.treasurer, {}, [line(gone.a.checking, gone.general, 100), line(gone.a.na_unrestricted, gone.general, -100)]);
      await client.query(`select public.finance_close_period($1, $2, '2027-12-31')`, [gone.church, gone.treasurer]);
      await cleanup(client, gone.church);
      const left = await client.query(`select 1 from public.finance_ledger_entries where church_id = $1`, [gone.church]);
      assert.equal(left.rowCount, 0);
    });
  } finally {
    await cleanup(client, b.church);
    await cleanup(client, other.church);
    await client.end();
  }
});

async function actAsBoard(client: Client, userId: string) {
  await client.query(`set local role authenticated`);
  await client.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId]);
}
