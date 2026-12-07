import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import test from "node:test";

import { actAs, authUser, connect, one, refused, staffUser, suiteOptions, type Client } from "./groups-fixtures";

/**
 * The watch page's privacy rules, on the migration chain that ships (0192):
 *
 *   - sermon notes are readable and writable only by the member who wrote
 *     them; no church staff, admins included, and no other member;
 *   - prayer requests, reminders, settings and app sign-in codes are closed
 *     to every client role (server code only);
 *   - an app sign-in code works once, and never after it expires;
 *   - prayer requests are deleted after the church's retention period.
 */

/** True when the statement breaks a table rule (check constraint). */
async function violates(client: Client, text: string, values?: unknown[]): Promise<boolean> {
  await client.query("savepoint rule");
  try {
    await client.query(text, values);
    await client.query("release savepoint rule");
    return false;
  } catch (error) {
    await client.query("rollback to savepoint rule");
    return (error as { code?: string }).code === "23514";
  }
}

async function church(client: Client): Promise<string> {
  const id = randomUUID();
  await client.query(`insert into public.churches (id, name, slug) values ($1, 'Watch Church', $2)`, [
    id,
    `watch-${id.slice(0, 8)}`,
  ]);
  return id;
}

async function service(client: Client, churchId: string): Promise<string> {
  return (
    await one<{ id: string }>(
      client,
      `insert into public.stream_events (church_id, title, starts_at) values ($1, 'Sunday', now() + interval '1 day') returning id`,
      [churchId],
    )
  ).id;
}

async function note(client: Client, churchId: string, userId: string, eventId: string, text: string): Promise<string> {
  return (
    await one<{ id: string }>(
      client,
      `insert into public.watch_notes (church_id, user_id, subject_kind, subject_id, content, content_text)
       values ($1, $2, 'service', $3, '{"type":"doc"}'::jsonb, $4) returning id`,
      [churchId, userId, eventId, text],
    )
  ).id;
}

test("sermon notes are private to the member who wrote them", suiteOptions, async () => {
  const client = await connect();
  try {
    const churchId = await church(client);
    const eventId = await service(client, churchId);
    const memberA = await authUser(client);
    const memberB = await authUser(client);
    const admin = await staffUser(client, churchId, { role: "admin" });
    const noteA = await note(client, churchId, memberA, eventId, "A's private notes");

    await client.query("begin");
    try {
      await actAs(client, memberA);
      const own = await client.query(`select content_text from public.watch_notes where id = $1`, [noteA]);
      assert.equal(own.rows[0]?.content_text, "A's private notes");
      assert.equal(
        (await client.query(`update public.watch_notes set content_text = 'edited' where id = $1`, [noteA])).rowCount,
        1,
      );
      // A member cannot write a note in someone else's name.
      assert.ok(
        await refused(
          client,
          `insert into public.watch_notes (church_id, user_id, subject_kind, subject_id, content_text)
           values ($1, $2, 'service', $3, 'forged')`,
          [churchId, memberB, eventId],
        ),
      );
    } finally {
      await client.query("rollback");
    }

    for (const outsider of [memberB, admin, null]) {
      await client.query("begin");
      try {
        await actAs(client, outsider);
        assert.ok(
          await refused(client, `select id from public.watch_notes where id = $1`, [noteA]),
          `note visible to ${outsider ?? "anon"}`,
        );
        assert.ok(await refused(client, `update public.watch_notes set content_text = 'x' where id = $1`, [noteA]));
        assert.ok(await refused(client, `delete from public.watch_notes where id = $1`, [noteA]));
      } finally {
        await client.query("rollback");
      }
    }
  } finally {
    await client.end();
  }
});

test("prayer requests and other watch tables are closed to every client role", suiteOptions, async () => {
  const client = await connect();
  try {
    const churchId = await church(client);
    const admin = await staffUser(client, churchId, { role: "admin" });
    const member = await authUser(client);
    const prayer = await one<{ id: string }>(
      client,
      `insert into public.prayer_requests (church_id, body) values ($1, 'Please pray for my mother') returning id`,
      [churchId],
    );

    for (const who of [admin, member, null]) {
      await client.query("begin");
      try {
        await actAs(client, who);
        for (const table of ["prayer_requests", "church_watch_settings", "watch_reminders", "watch_session_codes"]) {
          assert.ok(await refused(client, `select 1 from public.${table} limit 1`), `${table} readable by ${who ?? "anon"}`);
        }
        assert.ok(
          await refused(client, `insert into public.prayer_requests (church_id, body) values ($1, 'spam')`, [churchId]),
        );
        assert.ok(await refused(client, `update public.prayer_requests set status = 'closed' where id = $1`, [prayer.id]));
      } finally {
        await client.query("rollback");
      }
    }
  } finally {
    await client.end();
  }
});

test("prayer request rules: length, contact details, status", suiteOptions, async () => {
  const client = await connect();
  try {
    const churchId = await church(client);
    await client.query("begin");
    try {
      assert.ok(await violates(client, `insert into public.prayer_requests (church_id, body) values ($1, repeat('x', 2001))`, [churchId]));
      // Asking to be contacted needs a way to be contacted.
      assert.ok(await violates(client, `insert into public.prayer_requests (church_id, body, wants_contact) values ($1, 'hi', true)`, [churchId]));
      assert.ok(await violates(client, `insert into public.prayer_requests (church_id, body, status) values ($1, 'hi', 'deleted')`, [churchId]));
    } finally {
      await client.query("rollback");
    }
  } finally {
    await client.end();
  }
});

test("an app sign-in code works once and never after it expires", suiteOptions, async () => {
  const client = await connect();
  try {
    const churchId = await church(client);
    const member = await authUser(client);
    const hash = (code: string) => createHash("sha256").update(code).digest("hex");
    await client.query(
      `insert into public.watch_session_codes (code_hash, user_id, church_id, expires_at)
       values ($1, $3, $4, now() + interval '2 minutes'), ($2, $3, $4, now() - interval '1 second')`,
      [hash("fresh"), hash("stale"), member, churchId],
    );

    const first = await client.query(`select * from public.consume_watch_session_code($1)`, [hash("fresh")]);
    assert.equal(first.rows[0]?.user_id, member);
    const replay = await client.query(`select * from public.consume_watch_session_code($1)`, [hash("fresh")]);
    assert.equal(replay.rowCount, 0);
    const expired = await client.query(`select * from public.consume_watch_session_code($1)`, [hash("stale")]);
    assert.equal(expired.rowCount, 0);

    await client.query("begin");
    try {
      await actAs(client, member);
      assert.ok(await refused(client, `select * from public.consume_watch_session_code($1)`, [hash("fresh")]));
    } finally {
      await client.query("rollback");
    }
  } finally {
    await client.end();
  }
});

test("prayer requests are deleted after the church's retention period", suiteOptions, async () => {
  const client = await connect();
  try {
    const shortChurch = await church(client);
    const defaultChurch = await church(client);
    await client.query(`insert into public.church_watch_settings (church_id, prayer_retention_days) values ($1, 30)`, [shortChurch]);
    const insert = (churchId: string, daysAgo: number) =>
      one<{ id: string }>(
        client,
        `insert into public.prayer_requests (church_id, body, created_at) values ($1, 'req', now() - make_interval(days => $2)) returning id`,
        [churchId, daysAgo],
      );
    const shortOld = await insert(shortChurch, 31);
    const shortNew = await insert(shortChurch, 29);
    const defaultOld = await insert(defaultChurch, 181);
    const defaultNew = await insert(defaultChurch, 179);

    await client.query(`select public.purge_expired_prayer_requests()`);
    const left = await client.query(`select id from public.prayer_requests where id = any($1::uuid[])`, [
      [shortOld.id, shortNew.id, defaultOld.id, defaultNew.id],
    ]);
    const ids = new Set(left.rows.map((row) => row.id));
    assert.deepEqual([ids.has(shortOld.id), ids.has(shortNew.id), ids.has(defaultOld.id), ids.has(defaultNew.id)], [false, true, false, true]);
  } finally {
    await client.end();
  }
});
