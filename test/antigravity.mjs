import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createJiti } from "jiti";
import { writeAntigravityFixture, antigravityId } from "./fixtures/antigravity-home.mjs";

const jiti = createJiti(import.meta.url);
const { SessionHubService } = await jiti.import("../src/core/service.ts");
const { AntigravityAdapter } = await jiti.import("../src/adapters/antigravity.ts");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "hub-antigravity-"));
const hub = new SessionHubService({ home });
try {
  const adapter = new AntigravityAdapter(home);
  assert.equal((await adapter.detect()).status, "path_missing");
  const cwd = path.join(home, "sample workspace");
  fs.mkdirSync(cwd);
  const cli = writeAntigravityFixture(home, { cwd });
  const ide = writeAntigravityFixture(home, { id: "5ae376ed-c1e2-4627-a0bb-80b57f57e2a8", store: "antigravity", cwd });
  const desktop = writeAntigravityFixture(home, { id: "ec6d07b7-28af-426d-8679-7e82461ef408", store: "antigravity-ide" });
  const cliRoot = path.dirname(cli.file);
  fs.writeFileSync(path.join(cliRoot, "6a76896f-f197-4f7d-935c-08fb4ca90267.db"), "");
  fs.writeFileSync(path.join(cliRoot, "settings.trajectory.json"), JSON.stringify(cli.data));
  const symlink = path.join(cliRoot, "ad9a0715-3b6e-4e8e-97be-dd09d7bc660a.trajectory.json");
  fs.symlinkSync(cli.file, symlink);

  assert.equal((await adapter.detect()).sessionCount, 3);
  assert.equal((await adapter.listSessions({ maxSessions: 0 })).length, 0);
  const scan = await hub.refresh();
  assert.equal(scan.perHarness.antigravity, 3);
  assert.deepEqual(scan.errors, []);
  const metadata = await hub.getSessionMetadata(cli.uid);
  assert.equal(metadata.cwd, cwd);
  assert.equal(metadata.createdAt, "2026-01-01T00:00:00.000Z");
  assert.equal(metadata.updatedAt, "2026-01-01T00:00:09.000Z");
  assert.equal((await hub.getSessionMetadata(desktop.uid)).cwd, null);
  assert.equal(await adapter.getSessionByRef({ ...metadata, path: symlink }), null);
  const search = async (text, searchScope) => (await hub.listSessions({ harness: "antigravity", text, searchScope })).length;
  assert.equal(await search("gravitypromptneedle", "user"), 3);
  assert.equal(await search("gravityreplyneedle", "user"), 0);
  assert.equal(await search("gravityreplyneedle", "conversation"), 3);
  assert.equal(await search("gravityresultneedle", "conversation"), 0);
  assert.equal(await search("gravityresultneedle", "all"), 3);
  assert.equal(await search("gravityunknownneedle", "all"), 0);
  assert.equal(await search("syntheticsecret", "all"), 0);
  const detail = await hub.getSession(cli.uid, { preserveFormatting: true, includeToolActivity: true, locale: "en" });
  assert.deepEqual(detail.messages.map(m => m.role), ["user", "assistant", "toolCall", "toolCall", "toolResult"]);
  assert.ok(detail.messages[0].text.includes("\n\n`return 503`"));
  assert.ok(detail.messages[2].text.includes("Arguments:") && !detail.messages[2].text.includes("syntheticsecret"));
  assert.deepEqual(detail.commands, ["go test ./internal/health"]);
  assert.equal((await hub.getSession(cli.uid)).messages.length, 2);
  assert.deepEqual((await hub.resolveResume(cli.uid)).action.args, ["--conversation", antigravityId]);
  assert.equal((await hub.resolveResume(cli.uid)).action.cwd, cwd);
  assert.equal(await hub.resolveResume(ide.uid), null);
  assert.equal(await hub.resolveResume(desktop.uid), null);
  assert.equal(fs.readFileSync(cli.file, "utf8"), JSON.stringify(cli.data));
  assert.equal(fs.readFileSync(cli.native, "utf8"), "unreadable as SQLite on purpose");
  assert.equal((await hub.refresh()).skipped, 3);

  // Full JSON exports can also contain only items after compaction.
  fs.writeFileSync(cli.file, JSON.stringify({ ...cli.data,
    generatorMetadata: [{ plannerConfig: { modelName: "model-high" } }],
    steps: [{ type: "CORTEX_STEP_TYPE_USER_INPUT", userInput: { items: [{ text: "earlier" }, { item: {} }, { text: " turn" }] } },
      { type: "CORTEX_STEP_TYPE_CHECKPOINT" }, ...cli.data.steps] }));
  const compacted = await adapter.getSession(antigravityId);
  assert.equal(compacted.model, "model-high");
  assert.equal(compacted.messages[0].text, "earlier turn");
  assert.equal(compacted.messages.length, 3);
  const child = writeAntigravityFixture(home, { id: "25e92e38-42d0-4230-a10f-d0b5fcb74e1a", cwd });
  fs.writeFileSync(child.file, JSON.stringify({ ...child.data, metadata: { parentConversationId: antigravityId } }));
  assert.equal(await adapter.getSession(child.data.cascadeId), null);
  const roots = await hub.refresh();
  assert.equal(roots.perHarness.antigravity, 3);
  assert.deepEqual(roots.incomplete, []);
  fs.rmSync(child.file);

  // Wrong ID and malformed shape fail closed. An incomplete scan preserves indexed rows.
  fs.writeFileSync(cli.file, JSON.stringify({ ...cli.data, cascadeId: ide.data.cascadeId }));
  fs.writeFileSync(ide.file, JSON.stringify({ ...ide.data, steps: {} }));
  assert.equal(await hub.getSession(cli.uid), null);
  assert.equal(await hub.getSession(ide.uid), null);
  assert.ok((await hub.refresh()).incomplete.includes("antigravity"));
  assert.ok(await hub.getSessionMetadata(cli.uid));
  assert.ok(await hub.getSessionMetadata(ide.uid));

  fs.rmSync(cli.native);
  fs.writeFileSync(cli.file, JSON.stringify(cli.data));
  assert.equal(await hub.resolveResume(cli.uid), null);
  fs.rmSync(ide.file);
  // Live sidecars may omit steps for an empty conversation.
  fs.writeFileSync(desktop.file, JSON.stringify({ cascadeId: desktop.data.cascadeId }));
  const final = await hub.refresh();
  assert.equal(final.removed, 1);
  assert.equal((await hub.getSession(desktop.uid)).messageCount, 0);
  console.log("PASS Antigravity CLI/IDE discovery, index caching, search, transcript, and safe resume");
} finally {
  hub.close();
  fs.rmSync(home, { recursive: true, force: true });
}
