import assert from "node:assert/strict";
import test from "node:test";
import type { ChurchSmsSender } from "@/lib/sms/church-sender";
import { emailFollowUpText, textAfterEmail } from "@/lib/sms/email-follow-up";

type Row = Record<string, unknown>;

function database(enabled: boolean | null) {
  const tables: Record<string, Row[]> = {
    church_email_text_settings: enabled === null ? [] : [{ church_id: "church", enabled }],
    email_text_followups: [],
  };
  const client = {
    from(table: string) {
      const filters: ((row: Row) => boolean)[] = [];
      let changes: Row | null = null;
      const run = () => {
        const rows = tables[table].filter((row) => filters.every((filter) => filter(row)));
        if (changes) for (const row of rows) Object.assign(row, changes);
        return { data: rows, error: null };
      };
      const builder = {
        select: () => builder,
        eq: (key: string, value: unknown) => {
          filters.push((row) => row[key] === value);
          return builder;
        },
        update: (value: Row) => {
          changes = value;
          return builder;
        },
        insert: async (row: Row) => {
          const clash = tables[table].some((r) => r.church_id === row.church_id && r.dedupe_key === row.dedupe_key);
          if (clash) return { error: { code: "23505", message: "duplicate key" } };
          tables[table].push({ ...row });
          return { error: null };
        },
        maybeSingle: async () => ({ data: run().data[0] ?? null, error: null }),
        then: (resolve: (value: unknown) => unknown) => resolve(run()),
      };
      return builder;
    },
  };
  return { tables, client: client as never };
}

const sender: ChurchSmsSender = { gateway: "quo", apiKey: "test", from: "+15555550100", fromNumber: "+15555550100", deviceSid: null, source: "server" };

function fakeSend(ok = true) {
  const sent: { phone: string; body: string }[] = [];
  const send = async (_sender: ChurchSmsSender, phone: string, body: string) => {
    sent.push({ phone, body });
    return ok ? { ok: true as const, messageId: "m1", from: null } : { ok: false as const, error: "nope", from: null };
  };
  return { sent, send };
}

const base = {
  churchId: "church",
  churchName: "Grace Church",
  firstName: "Sam",
  phone: "555-123-4567",
  what: "the plan for Sunday, Dec 14",
  url: "https://faithform.example/plan/abc",
  dedupeKey: "plan-share:share-1:3",
  sender,
};

test("the text names the church and the link", () => {
  const body = emailFollowUpText(base);
  assert.equal(body, "Hi Sam, it's Grace Church via FaithForm. We just emailed you the plan for Sunday, Dec 14: https://faithform.example/plan/abc");
  assert.ok(body.length - base.url.length <= 160);
  assert.match(emailFollowUpText({ ...base, firstName: null }), /^Hi there, /);
});

test("off (or never set) sends nothing and claims nothing", async () => {
  for (const enabled of [false, null]) {
    const db = database(enabled);
    const { sent, send } = fakeSend();
    assert.equal(await textAfterEmail({ ...base, client: db.client, send }), "off");
    assert.equal(sent.length, 0);
    assert.equal(db.tables.email_text_followups.length, 0);
  }
});

test("no usable phone or no FaithForm number sends nothing", async () => {
  const db = database(true);
  const { sent, send } = fakeSend();
  assert.equal(await textAfterEmail({ ...base, phone: null, client: db.client, send }), "no_phone");
  assert.equal(await textAfterEmail({ ...base, phone: "12", client: db.client, send }), "no_phone");
  assert.equal(await textAfterEmail({ ...base, sender: null, client: db.client, send }), "no_sender");
  assert.equal(sent.length, 0);
  assert.equal(db.tables.email_text_followups.length, 0);
});

test("sent path claims the email once and records the result", async () => {
  const db = database(true);
  const { sent, send } = fakeSend();
  assert.equal(await textAfterEmail({ ...base, client: db.client, send }), "sent");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].phone, "555-123-4567");
  assert.deepEqual(db.tables.email_text_followups, [{ church_id: "church", dedupe_key: "plan-share:share-1:3", status: "sent" }]);
  // No phone number or message body is stored.
  assert.ok(!JSON.stringify(db.tables.email_text_followups).includes("555"));
});

test("a retried email with the same key never texts twice", async () => {
  const db = database(true);
  const { sent, send } = fakeSend();
  await textAfterEmail({ ...base, client: db.client, send });
  assert.equal(await textAfterEmail({ ...base, client: db.client, send }), "duplicate");
  assert.equal(sent.length, 1);
});

test("a failed or uncertain send is recorded as failed and not retried", async () => {
  const db = database(true);
  const failing = fakeSend(false);
  assert.equal(await textAfterEmail({ ...base, client: db.client, send: failing.send }), "failed");
  assert.equal(db.tables.email_text_followups[0].status, "failed");
  const throwing = async () => {
    throw new Error("network");
  };
  assert.equal(await textAfterEmail({ ...base, dedupeKey: "other", client: db.client, send: throwing }), "failed");
  assert.equal(db.tables.email_text_followups[1].status, "failed");
  const { sent, send } = fakeSend();
  assert.equal(await textAfterEmail({ ...base, client: db.client, send }), "duplicate");
  assert.equal(sent.length, 0);
});
