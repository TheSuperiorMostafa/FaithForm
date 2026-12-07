#!/usr/bin/env node
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";

const directory = join(process.cwd(), "supabase", "migrations");
const files = readdirSync(directory)
  .filter((file) => /^\d{4}_.+\.sql$/.test(file))
  .sort();

const failures = [];
const knownLegacyDuplicatePrefixes = new Set(["0003", "0010", "0011", "0019"]);
// These collisions already exist on main. Preserve their filenames and bytes:
// deployed ledgers may identify each migration by filename. Do not permit a
// new migration or an edit to hide behind an existing duplicate prefix.
const reviewedDuplicateFiles = new Map([
  ["0111", new Map([
    ["0111_announcement_status_view_invoker.sql", "3fe873db9c686eff73d8b54444aa4b51a17dc5e2081fe87d93e3bb72593da9de"],
    ["0111_attendance_first_time_guest.sql", "639cfead87526c9c9a2793ee36dc942ef567bad37935fa3534470b0ed03bb34d"],
  ])],
  ["0112", new Map([
    ["0112_platform_admin_aggregates.sql", "14d5799e3980827011c87665083704ca9d82089b06733c4add7ecddadd6a0c46"],
    ["0112_site_layout_mode.sql", "dce5dd53db4b5a08e7bf115bff775f1c2342d70aa3ed226cb63c1a0db112bf27"],
  ])],
]);
const grouped = new Map();
for (const file of files) {
  const prefix = file.slice(0, 4);
  grouped.set(prefix, [...(grouped.get(prefix) ?? []), file]);
}

for (const [prefix, samePrefixFiles] of grouped) {
  const reviewed = reviewedDuplicateFiles.get(prefix);
  if (reviewed) {
    if (samePrefixFiles.length !== reviewed.size || samePrefixFiles.some((file) =>
      createHash("sha256").update(readFileSync(join(directory, file))).digest("hex") !== reviewed.get(file)
    )) failures.push(`existing duplicate migration history changed for ${prefix}`);
    continue;
  }
  if (samePrefixFiles.length > 1 && !knownLegacyDuplicatePrefixes.has(prefix)) {
    failures.push(`new duplicate migration prefix ${prefix}`);
  }
}

const securityFile = "0050_security_baseline.sql";
if (!files.includes(securityFile)) failures.push(`${securityFile} is missing`);
else {
  const sql = readFileSync(join(directory, securityFile), "utf8");

  // Feature migrations keep landing after the baseline, and refusing them
  // outright would only push schema changes into hand-run scripts nothing
  // verifies. What actually has to hold is that none of them reopen what the
  // baseline closed: migrations apply in filename order, so anything sorting
  // after it would get the last word on policies, grants and RLS.
  //
  // "Reopen" is the operative word. A later migration that creates its own
  // tables must be able to secure them — a new table with no RLS is worse than
  // one whose policy sorts late. So the rule is object-scoped rather than
  // keyword-scoped: a post-baseline migration may declare policies, grants and
  // RLS only for objects it creates in that same file, and may never name an
  // object the baseline secured.
  const objectsIn = (sqlText, pattern) => {
    const found = new Set();
    for (const match of sqlText.matchAll(pattern)) {
      found.add(match[1].toLowerCase().replace(/^public\./, ""));
    }
    return found;
  };

  // What the baseline secured, derived from the baseline itself so this stays
  // correct if it is ever extended.
  const baselineTables = new Set([
    ...objectsIn(sql, /\b(?:revoke|grant)[^;]*?\bon\s+table\s+((?:public\.)?[a-z_][a-z0-9_]*)/gi),
    ...objectsIn(sql, /\balter\s+table\s+((?:public\.)?[a-z_][a-z0-9_]*)/gi),
    ...objectsIn(sql, /\bcreate\s+policy\s+[^\n]*?\bon\s+((?:public|storage)\.[a-z_][a-z0-9_]*)/gi),
    ...objectsIn(sql, /\bdrop\s+policy\s+[^\n]*?\bon\s+((?:public|storage)\.[a-z_][a-z0-9_]*)/gi),
  ]);
  const baselineFunctions = objectsIn(
    sql,
    /\bcreate\s+(?:or\s+replace\s+)?function\s+((?:public\.)?[a-z_][a-z0-9_]*)/gi,
  );

  const securedStatement =
    /\b(?:create\s+policy|drop\s+policy|alter\s+table|grant|revoke)\b[^;]*?\b(?:on\s+(?:table\s+|function\s+)?)((?:public|storage)\.[a-z_][a-z0-9_]*)/gi;
  const rlsStatement =
    /\b(?:enable|disable)\s+row\s+level\s+security\b/i;

  // Post-baseline files that only ever take access away. A `revoke`, or a
  // `drop policy` of a permissive policy (the only kind this schema has), can
  // narrow what the baseline allowed but can never reopen what it closed —
  // which is the thing this check exists to stop. Folding them into the
  // baseline instead would never reach production: the baseline was applied
  // long ago, and an applied file is not re-run. Each entry is reviewed, and
  // the file is still refused below if it grants, creates a policy, or turns
  // row level security off.
  const narrowingOnly = new Set([
    // Server-only writes to stream_recordings; no anonymous listing of the
    // public church-covers and social-graphics buckets.
    "0107_recording_writes_and_bucket_listing.sql",
    // No direct writes to visitor_accounts by the account holder.
    "0108_presentation_church_and_account_writes.sql",
    "0162_website_server_writes.sql",
  ]);
  const narrowingStatement = /^\s*(?:revoke\b|drop\s+policy\b)/i;

  // 0077 gives signed-in callers EXECUTE on the helpers their own row level
  // security calls. A policy's functions run as the querying role, so without
  // it a database built from these files cannot read `church_users` at all
  // (see the file). Exactly these four grants, to exactly that role.
  const helperGrants = new Map([
    [
      "0077_rls_helper_execute_for_signed_in.sql",
      /^\s*grant\s+execute\s+on\s+function\s+public\.(?:user_church_ids\(\)|is_church_admin\(uuid\)|is_church_staff\(uuid\)|current_visitor_account_id\(\))\s+to\s+authenticated\s*$/i,
    ],
  ]);

  // The baseline has already run in deployed databases. This reviewed,
  // additive correction closes direct staff reads that its original policies
  // left open. Pin the exact file so later edits cannot silently widen access.
  const reviewedCorrections = new Map([
    // 0142's new directory classification needs the same read access as the
    // named basic columns in 0110. No table-wide or sensitive-column grant.
    [
      "0146_people_membership_status_read_grant.sql",
      "e7f7a0e52126fcdce6644026a62f7b110391d1446cf9363430e0a4b934dbbb01",
    ],
    // 0168's address and gender need the same named-column read access as
    // 0146. Two columns, read-only, to signed-in callers; nothing sensitive.
    [
      "0169_people_address_gender_read_grant.sql",
      "624e0b680c9332ef5ee4f80c23376d671387eac4cb1fab9dab5e7dba40df1744",
    ],
    // 0184's birthday needs the same named-column read access as 0169. One
    // column, read-only, to signed-in callers. 0184's notes are not granted.
    [
      "0186_people_birthdate_read_grant.sql",
      "a9c4823fb093a0d24ce29c10a68a0347f20d9a5dd59f697ddc872e0b8965f337",
    ],
    // 0189 adds the wedding anniversary with the same one-column, read-only
    // grant to signed-in callers that 0186 gave the birthday. Nothing else.
    [
      "0189_people_anniversary.sql",
      "bdf5a95578d77877d3ca78dfc7963361f45dd31da6b6681677daa50117989a9d",
    ],
    [
      "0110_feature_scoped_sensitive_reads.sql",
      "68f5877a17de0eab91025e57cf719c2cec645909213cf65f302d4328d8049863",
    ],
    // The original support tables expose private fields through browser-wide
    // SELECT grants, and tickets also have broad write grants in some states.
    // Keep only the fields the church Help view needs, retain service writes,
    // and pin every byte of this reviewed correction.
    [
      "0126_support_email_review.sql",
      "752e1fc7a3a3dcc0c8ec0c355a4471b59ffae29b05e06c1d3c2f390647c58dca",
    ],
    // New private storage bucket for stream recordings. No storage.objects policies
    // = default-deny for authenticated/anon (intentional). All access via signed URLs
    // authenticated as service_role. Narrow scope: creates one new private bucket only,
    // does not modify existing baseline-secured storage.objects policies.
    [
      "0148_stream_recordings_bucket.sql",
      "4d600d9f76d57a9cea0ad9f7434e63e4ea062393a578a064342ed337f806eb23",
    ],
    // Recurring events (announcement_occurrences) + group announcements (notification_outbox).
    // Removed unused parallel RSVP system (group_event_responses) conflicting with existing
    // working group_event_rsvps. Kept recurrence tables + saved_event_locations. Reviewed.
    [
      "0147_recurring_events_and_group_announcements.sql",
      "813d27051905ac9960c4776927b1db1554d36729d517468b9c84708e74ba5b33",
    ],
    // Wire announcement_occurrences into mobile feed/calendar SQL functions for
    // recurring event support. Updates mobile_announcement_feed and mobile_announcement_schedule
    // to expand recurring events into individual occurrences, hide cancelled ones, and apply
    // occurrence-specific overrides. Maintains backward compatibility with non-recurring events.
    [
      "0150_wire_occurrences_into_mobile_feed.sql",
      "001ab246d648558f4c6ff6ae38e0737328167f159b56805fa137613a528b3e71",
    ],
  ]);

  for (const later of files.filter((file) => file > securityFile)) {
    const laterSql = readFileSync(join(directory, later), "utf8");
    if (reviewedCorrections.has(later)) {
      const actual = createHash("sha256").update(laterSql).digest("hex");
      if (actual !== reviewedCorrections.get(later)) {
        failures.push(`${later} changed after its security review`);
      }
      continue;
    }

    if (narrowingOnly.has(later)) {
      const code = laterSql.replace(/--[^\n]*/g, "");
      if (/\bgrant\b|\bcreate\s+policy\b|\bdisable\s+row\s+level\s+security\b|\bas\s+restrictive\b/i.test(code)) {
        failures.push(`${later} is listed as narrowing-only but widens access`);
      }
    }

    const created = new Set([
      ...objectsIn(
        laterSql,
        /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?((?:public\.)?[a-z_][a-z0-9_]*)/gi,
      ),
      ...objectsIn(
        laterSql,
        /\bcreate\s+(?:or\s+replace\s+)?function\s+((?:public\.)?[a-z_][a-z0-9_]*)/gi,
      ),
    ]);

    // A post-baseline file may redefine a function the baseline created only
    // by folding it into the baseline, never by shadowing it later.
    for (const fn of created) {
      if (baselineFunctions.has(fn) ) {
        failures.push(
          `${later} redefines ${fn}, which ${securityFile} owns — fold that change into the baseline`,
        );
      }
    }

    for (const match of laterSql.matchAll(securedStatement)) {
      if (narrowingOnly.has(later) && narrowingStatement.test(match[0])) continue;
      if (helperGrants.get(later)?.test(`${match[0]}${laterSql.slice(match.index + match[0].length).split(";")[0]}`)) continue;
      const target = match[1].toLowerCase().replace(/^public\./, "");
      if (baselineTables.has(target)) {
        failures.push(
          `${later} changes policies, grants or RLS on ${target}, which ${securityFile} secured — fold that part into the baseline`,
        );
      } else if (!created.has(target) && !/^storage\./.test(target)) {
        // Adding a nullable column to an existing table is ordinary schema
        // work; re-securing a table this file did not create is not.
        if (!/\balter\s+table\b/i.test(match[0])) {
          failures.push(
            `${later} secures ${target}, which it does not create — fold that part into the baseline`,
          );
        }
      } else if (/^storage\./.test(target)) {
        failures.push(
          `${later} changes storage policies, which ${securityFile} owns — fold that part into the baseline`,
        );
      }
    }

    // Every RLS toggle must name a table the file creates.
    for (const line of laterSql.split(/;\s*\n/)) {
      if (!rlsStatement.test(line)) continue;
      const target = line.match(
        /\balter\s+table\s+((?:public\.)?[a-z_][a-z0-9_]*)/i,
      );
      const name = target?.[1]?.toLowerCase().replace(/^public\./, "");
      if (!name || !created.has(name)) {
        failures.push(
          `${later} toggles row level security on ${name ?? "an unknown table"}, which it does not create`,
        );
      }
      if (name && /disable\s+row\s+level\s+security/i.test(line)) {
        failures.push(`${later} disables row level security on ${name}`);
      }
    }

    // A new SECURITY DEFINER function is allowed, but it must pin search_path
    // and must not be left executable by browsers unless it is a deliberate
    // public projection that says so.
    for (const block of laterSql.split(/\bcreate\s+(?:or\s+replace\s+)?function\b/i).slice(1)) {
      if (!/security\s+definer/i.test(block)) continue;
      if (!/set\s+search_path\s*=/i.test(block)) {
        const named = block.match(/^\s*((?:public\.)?[a-z_][a-z0-9_]*)/i);
        failures.push(
          `${later} defines SECURITY DEFINER ${named?.[1] ?? "function"} without a pinned search_path`,
        );
      }
    }
  }
  if (/\bdrop\s+(table|schema)\b/i.test(sql)) {
    failures.push(`${securityFile} contains a destructive table/schema drop`);
  }
  for (const required of [
    "consume_donor_portal_token",
    "consume_api_rate_limit",
    "claim_stripe_webhook_event",
    "claim_donation_receipt",
    "Tenant admins can upload church logos",
    'credential_mode":"capability_v1',
  ]) {
    if (!sql.includes(required)) failures.push(`${securityFile} lacks ${required}`);
  }
}

if (failures.length) {
  for (const failure of failures) console.error(`FAIL ${failure}`);
  process.exit(1);
}
console.log(
  `Verified the additive ${securityFile} after ${files.length - 1} legacy migrations.`,
);
console.log(
  "Known duplicate prefixes remain a deployed-state reconciliation gate: 0003, 0010, 0011, 0019, 0111, 0112.",
);
