import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import type { Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { ANTIGRAVITY_ID, ANTIGRAVITY_JSON, ANTIGRAVITY_SUMMARY, antigravityId, antigravityStores } from "../../src/adapters/antigravity-paths.ts";
import { findExecutable } from "../../src/core/new-session.ts";
import { assertWritableTarget, isDeniedPath } from "../../src/security.ts";
import { openReadOnly } from "../../src/sqlite.ts";
import { exportAntigravityText } from "./antigravityText.ts";

const NATIVE_SUFFIXES = [".db", ".pb"] as const;
const STAMP = ".source-stamp";
const EXPORT_TIMEOUT_MS = 30_000;

async function optional<T>(work: Promise<T>): Promise<T | undefined> {
  try { return await work; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

function identity(stat?: Stats): string | null {
  return stat ? `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : null;
}

async function regular(file: string): Promise<Stats | undefined> {
  const stat = await optional(fs.lstat(file));
  return stat?.isFile() ? stat : undefined;
}

/** Cheap metadata only. No body reads on the extension host; polling works
 * when a remote home filesystem does not deliver file watch notifications. */
export async function antigravityRevision(home: string): Promise<string> {
  const rows = await Promise.all(antigravityStores(home).map(async ({ native, summaries }) => {
    const entries = await optional(fs.readdir(native, { withFileTypes: true })) ?? [];
    const files = entries.filter(entry => entry.isFile() &&
      [...NATIVE_SUFFIXES, ".db-wal", ANTIGRAVITY_JSON].some(suffix => antigravityId(entry.name, suffix)))
      .map(entry => entry.name).sort();
    return Promise.all([summaries, summaries + "-wal", ...files.map(name => path.join(native, name))]
      .map(async file => [file, identity(await regular(file))]));
  }));
  return JSON.stringify(rows);
}

async function privateCache(home: string, dir: string): Promise<void> {
  assertWritableTarget(dir, home);
  let parent = await fs.realpath(home);
  for (const part of path.relative(home, dir).split(path.sep)) {
    parent = path.join(parent, part);
    try { await fs.mkdir(parent, { mode: 0o700 }); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error; }
    // Never follow a redirected cache path when publishing private transcripts.
    if (!(await fs.lstat(parent)).isDirectory()) throw new Error("Antigravity cache directory is not a regular directory");
  }
}

async function nativeState(file: string): Promise<{ fingerprint: string; wal: boolean } | undefined> {
  const stat = await regular(file);
  if (!stat || isDeniedPath(file) || isDeniedPath(await fs.realpath(file))) return undefined;
  const wal = file.endsWith(".db") ? await regular(file + "-wal") : undefined;
  return { fingerprint: `${identity(stat)}:${identity(wal)}`, wal: Boolean(wal) };
}

// Keep only the native list metadata. Never query the summary DB's FTS bodies
// or treat its chunks as conversations. A failed snapshot leaves the last
// good sidecars intact; older stores can still import without this database.
async function syncSummaries(source: string, cache: string, ids: Set<string>): Promise<Set<string>> {
  const children = new Set<string>();
  const before = await nativeState(source);
  if (!before) return children;
  const temp = await fs.mkdtemp(path.join(cache, ".summaries-"));
  try {
    const copy = path.join(temp, "summary.db");
    await fs.copyFile(source, copy);
    if (before.wal) await fs.copyFile(source + "-wal", copy + "-wal");
    if ((await nativeState(source))?.fingerprint !== before.fingerprint) return children;
    const db = await openReadOnly(copy);
    if (!db) throw new Error("Unreadable Antigravity summaries");
    type Row = { id: string; title: string; child: number };
    let rows: Row[];
    try {
      rows = db.all<Row>(`SELECT lower(conversation_id) AS id, substr(title,1,1024) AS title,
        (parent_conversation_id <> '' OR nesting_depth > 0) AS child FROM conversation_summaries`);
    } finally { db.close(); }
    for (const row of rows) {
      if (!ANTIGRAVITY_ID.test(row.id) || !ids.has(row.id)) continue;
      if (row.child) children.add(row.id);
      const output = path.join(cache, row.id + ANTIGRAVITY_SUMMARY);
      const json = JSON.stringify({ title: row.child ? "" : row.title, child: Boolean(row.child) });
      const old = await regular(output);
      if (old && old.size === Buffer.byteLength(json) && await fs.readFile(output, "utf8") === json) continue;
      const staged = path.join(temp, row.id);
      await fs.writeFile(staged, json, { flag: "wx", mode: 0o600 });
      await fs.rename(staged, output);
    }
    return children;
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}

// A rename changes ctime; inode, size and mtime identify the published output.
function published(stamp: string, stat: Stats): string {
  return `${stamp}:${stat.ino}:${stat.size}:${stat.mtimeMs}`;
}

export interface AntigravityImportResult {
  imported: number;
  textOnly: number;
  unchanged: number;
  failed: number;
  missingHelper: number;
}

/** Headless, offline import. SQLite works on temporary copies so neither WAL
 * coordination files nor decoded transcripts are written to Antigravity's store. */
export async function importAntigravity(home: string, force = false): Promise<AntigravityImportResult> {
  const result = { imported: 0, textOnly: 0, unchanged: 0, failed: 0, missingHelper: 0 };
  const command = findExecutable("agy-reader", path.join(home, ".local", "bin") + path.delimiter + (process.env.PATH ?? ""));
  const commandStat = command ? await fs.stat(command).catch(() => undefined) : undefined;
  for (const store of antigravityStores(home)) {
    try {
      const entries = await optional(fs.readdir(store.native, { withFileTypes: true })) ?? [];
      const sources = new Map<string, string>();
      const manual = new Set<string>();
      for (const entry of entries) {
        if (!entry.isFile()) continue;
        const exported = antigravityId(entry.name, ANTIGRAVITY_JSON);
        if (exported) manual.add(exported);
        const id = antigravityId(entry.name, ".db") ?? antigravityId(entry.name, ".pb");
        // Prefer the database where a migrated session has both formats.
        if (id && (entry.name.endsWith(".db") || !sources.has(id))) sources.set(id, entry.name);
      }
      if (!sources.size && !manual.size && !await optional(fs.lstat(store.cache))) continue;
      await privateCache(home, store.cache);
      const ids = new Set([...sources.keys(), ...manual]);
      const children = await syncSummaries(store.summaries, store.cache, ids).catch(() => {
        result.failed++;
        return new Set<string>();
      });
      const keep = new Set<string>();
      for (const [id, name] of sources) {
        const file = path.join(store.native, name);
        const outputName = name.slice(0, -3) + ANTIGRAVITY_JSON;
        const output = path.join(store.cache, outputName);
        keep.add(outputName);
        if (children.has(id)) continue;
        try {
          const before = await nativeState(file);
          if (!before) continue;
          const stamp = createHash("sha256").update(`v2:${name}:${identity(commandStat)}:${before.fingerprint}`).digest("hex");
          const old = await regular(output);
          const stampFile = output + STAMP;
          const oldStamp = !force && old && await regular(stampFile);
          if (old && oldStamp && oldStamp.size < 512 && await fs.readFile(stampFile, "utf8") === published(stamp, old)) {
            result.unchanged++;
            continue;
          }
          if ((!command || !commandStat) && name.endsWith(".pb")) {
            if (!old && !manual.has(id)) result.missingHelper++;
            continue;
          }
          const temp = await fs.mkdtemp(path.join(store.cache, ".export-"));
          try {
            const copy = path.join(temp, name);
            const decoded = path.join(temp, id + ANTIGRAVITY_JSON);
            await fs.copyFile(file, copy);
            if (before.wal) await fs.copyFile(file + "-wal", copy + "-wal");
            if ((await nativeState(file))?.fingerprint !== before.fingerprint) continue;
            const child = command && commandStat ? spawnSync(command,
              ["export-offline", "--format=json", `--out=${decoded}`, copy],
              { cwd: temp, stdio: "ignore", shell: false, timeout: EXPORT_TIMEOUT_MS }) : undefined;
            let decodedStat = child?.status === 0 ? await regular(decoded) : undefined;
            const textOnly = !decodedStat?.size;
            if (textOnly && name.endsWith(".db") && !manual.has(id)) {
              await fs.rm(decoded, { force: true });
              if (await exportAntigravityText(copy, id, decoded)) decodedStat = await regular(decoded);
            }
            if (!decodedStat?.size) { if (!manual.has(id)) result.failed++; continue; }
            if ((await nativeState(file))?.fingerprint !== before.fingerprint) continue;
            await fs.chmod(decoded, 0o600);
            const completedStamp = path.join(temp, "stamp");
            await fs.writeFile(completedStamp, published(stamp, decodedStat), { mode: 0o600, flag: "wx" });
            await fs.rename(decoded, output);
            await fs.rename(completedStamp, stampFile);
            result.imported++;
            if (textOnly) result.textOnly++;
          } finally { await fs.rm(temp, { recursive: true, force: true }); }
        } catch { if (!manual.has(id)) result.failed++; }
      }
      // Only remove previous generated exports after an authoritative listing.
      for (const entry of await fs.readdir(store.cache, { withFileTypes: true })) {
        const summaryId = antigravityId(entry.name, ANTIGRAVITY_SUMMARY);
        if (entry.isFile() && summaryId && !ids.has(summaryId)) {
          await fs.rm(path.join(store.cache, entry.name), { force: true });
        }
        if (entry.isFile() && antigravityId(entry.name, ANTIGRAVITY_JSON) && !keep.has(entry.name)) {
          const stem = path.join(store.native, entry.name.slice(0, -ANTIGRAVITY_JSON.length));
          if (await regular(stem + ".db") || await regular(stem + ".pb")) continue;
          const output = path.join(store.cache, entry.name);
          await fs.rm(output, { force: true });
          await fs.rm(output + STAMP, { force: true });
        }
      }
    } catch { result.failed++; }
  }
  return result;
}
