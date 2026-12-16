import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { importAntigravity } = await jiti.import("../vscode-extension/src/antigravityImport.ts");
const { watchAntigravity } = await jiti.import("../vscode-extension/src/antigravityWatch.ts");
const { antigravityStores } = await jiti.import("../src/adapters/antigravity-paths.ts");
const { SessionHubService } = await jiti.import("../src/core/service.ts");

function varint(value) {
  const bytes = [];
  while (value >= 128) { bytes.push(value % 128 + 128); value = Math.floor(value / 128); }
  return Buffer.from([...bytes, value]);
}
const num = (tag, n) => Buffer.concat([varint(tag * 8), varint(n)]);
const blob = (tag, value) => {
  const data = Buffer.from(value);
  return Buffer.concat([varint(tag * 8 + 2), varint(data.length), data]);
};

const home = fs.mkdtempSync(path.join(os.tmpdir(), "hub-vscode-agy-"));
const hub = new SessionHubService({ home });
const signal = new AbortController();
try {
  const { native, cache, summaries } = antigravityStores(home)[0];
  fs.mkdirSync(native, { recursive: true });
  const id = "1146b556-37bf-4cd0-bf6c-538a8f464193";
  const legacyId = "dee47366-3f25-40fa-8d09-2a6c8b76caff";
  const dbFile = path.join(native, id + ".db");
  const pb = path.join(native, legacyId + ".pb");
  const helper = path.join(home, ".local", "bin", "agy-reader");
  fs.mkdirSync(path.dirname(helper), { recursive: true });
  fs.writeFileSync(helper, `#!${process.execPath}\n` + `
    const fs = require('node:fs'), path = require('node:path');
    const [cmd, format, out, src] = process.argv.slice(2);
    if (cmd !== 'export-offline' || format !== '--format=json' || !out.startsWith('--out=') || path.dirname(src) !== process.cwd()) process.exit(1);
    if (src.endsWith('.db')) process.exit(2); // refusal triggers text recovery
    fs.copyFileSync(src, out.slice(6));
  `, { mode: 0o700 });

  const db = new DatabaseSync(dbFile);
  db.exec(`PRAGMA user_version=1;
    CREATE TABLE gen_metadata(idx INTEGER PRIMARY KEY, data BLOB);
    CREATE TABLE trajectory_meta(cascade_id TEXT);
    CREATE TABLE trajectory_metadata_blob(id TEXT, data BLOB);
    CREATE TABLE steps(idx INTEGER PRIMARY KEY, step_type INTEGER, step_format INTEGER, has_subtrajectory INTEGER, step_payload BLOB);`);
  db.prepare("INSERT INTO trajectory_meta VALUES (?)").run(id);
  db.prepare("INSERT INTO trajectory_metadata_blob VALUES ('main', ?)").run(blob(7, pathToFileURL(home).href));
  const insert = db.prepare("INSERT INTO steps VALUES (?, ?, 0, 0, ?)");
  db.prepare("INSERT INTO gen_metadata VALUES (1, ?)").run(blob(3, blob(28, "example-model-high")));
  const items = Buffer.concat([blob(3, blob(1, "before ")), blob(3, blob(2, "not prose")), blob(3, blob(1, "compaction"))]);
  insert.run(0, 14, Buffer.concat([num(1, 14), blob(19, items)]));
  insert.run(1, 23, num(1, 23)); // checkpoint inside one UUID
  insert.run(2, 14, Buffer.concat([num(1, 14), blob(19, Buffer.concat([blob(2, "antigravitypromptneedle"), items])), blob(900, "unsupported extra field")]));
  const longReply = "长回复".repeat(3000) + "antigravityreplyneedle";
  const structured = blob(21, blob(2, blob(1, blob(10, blob(3, longReply)))));
  insert.run(3, 15, Buffer.concat([num(1, 15), blob(20, structured)]));
  insert.run(4, 15, Buffer.concat([num(1, 14), blob(20, blob(1, "mismatched header omitted"))]));
  db.close();
  const source = fs.readFileSync(dbFile);
  const writeLegacy = response => fs.writeFileSync(pb, JSON.stringify({ cascadeId: legacyId, steps: [{
    type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", plannerResponse: { response },
  }] }));
  writeLegacy("legacyfirstneedle");

  assert.deepEqual(await importAntigravity(home), { imported: 2, textOnly: 1, unchanged: 0, failed: 0, missingHelper: 0 });
  for (const name of [id, legacyId]) assert.equal(fs.statSync(path.join(cache, name + ".trajectory.json")).mode & 0o777, 0o600);
  assert.deepEqual(fs.readdirSync(native).sort(), [id + ".db", legacyId + ".pb"].sort());
  assert.ok(source.equals(fs.readFileSync(dbFile)));
  assert.deepEqual(await importAntigravity(home), { imported: 0, textOnly: 0, unchanged: 2, failed: 0, missingHelper: 0 });
  await hub.refresh();
  const fallback = await hub.getSession("antigravity:" + id);
  assert.deepEqual(fallback.messages.map(m => m.text), ["before compaction", "antigravitypromptneedle", longReply]);
  assert.equal(fallback.model, "example-model-high");
  assert.match(fallback.fidelity.notes[0], /text-only recovery/);
  assert.equal(fallback.cwd, home);
  assert.equal((await hub.resolveResume(fallback.uid)).action.args[1], id);

  let refreshed = 0;
  watchAntigravity(home, signal.signal, async () => {
    await importAntigravity(home);
    await hub.refresh();
    refreshed++;
  }, () => assert.fail("Antigravity change detector failed"), 25);
  await sleep(70);
  assert.equal(refreshed, 0);
  writeLegacy("legacyupdatedneedle");
  for (let i = 0; i < 100 && !refreshed; i++) await sleep(20);
  assert.equal(refreshed, 1);
  const [updated] = await hub.listSessions({ harness: "antigravity", text: "legacyupdatedneedle", searchScope: "conversation" });
  assert.equal(updated.uid, "antigravity:" + legacyId);
  signal.abort();

  // An existing installation already indexed both files before learning
  // the native title and that one of the records is a child.
  function writeSummaries(title) {
    const db = new DatabaseSync(summaries);
    db.exec(`CREATE TABLE IF NOT EXISTS conversation_summaries(
      conversation_id TEXT PRIMARY KEY, title TEXT, parent_conversation_id TEXT, nesting_depth INTEGER)`);
    const write = db.prepare("INSERT OR REPLACE INTO conversation_summaries VALUES (?, ?, ?, ?)");
    write.run(id, title, "", 0);
    write.run(legacyId, "Child entry", id, 1);
    db.close();
  }
  writeSummaries("Native project discussion");
  const raw = fs.readFileSync(summaries);
  assert.equal((await importAntigravity(home)).unchanged, 1);
  const rescanned = await hub.refresh();
  assert.equal(rescanned.removed, 1);
  assert.equal(rescanned.perHarness.antigravity, 1);
  assert.equal(await hub.getSessionMetadata("antigravity:" + legacyId), null);
  assert.equal((await hub.getSession(fallback.uid)).title, "Native project discussion");
  assert.equal((await hub.getSessionMetadata(fallback.uid)).title, "Native project discussion");
  assert.ok(raw.equals(fs.readFileSync(summaries)));
  assert.equal((await hub.refresh()).skipped, 1);
  await sleep(15);
  writeSummaries("Renamed native thread");
  await importAntigravity(home);
  await hub.refresh();
  const hits = await hub.listSessions({ text: "renamed native thread", searchScope: "all" });
  assert.deepEqual(hits.map(s => s.uid), [fallback.uid]);
  assert.equal((await hub.resolveResume(fallback.uid)).action.args[1], id);
  fs.writeFileSync(dbFile, "corrupt native database");
  assert.equal((await importAntigravity(home)).failed, 1);
  assert.ok(await hub.getSession(fallback.uid), "a failed reread keeps the previous export");
  fs.rmSync(dbFile);
  await importAntigravity(home);
  await hub.refresh();
  assert.equal(await hub.getSessionMetadata(fallback.uid), null);
  assert.equal(fs.existsSync(path.join(cache, id + ".trajectory.json")), false);
  console.log("PASS automatic Antigravity import, text fallback, cache, source isolation, updates and deletion");
} finally {
  signal.abort();
  hub.close();
  fs.rmSync(home, { recursive: true, force: true });
}
