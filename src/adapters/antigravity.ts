/**
 * Read agy-reader's trajectory JSON contract. This adapter never opens native
 * Antigravity databases or connects to its daemon.
 * https://github.com/mjacobs/agy-reader/blob/main/docs/sidecar-contract.md
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { SessionRef } from "../core/types.ts";
import { clip, cleanText, isDeniedPath, redact } from "../security.ts";
import { emptyFidelity, type DetectionResult, type ExternalSession, type SessionDetail } from "../types.ts";
import { readSessionJson, toolCounter, transcriptMessages, TRANSCRIPT_FORMAT_NOTE } from "./reader.ts";
import { ScopedSearchText } from "./search-content.ts";
import type { ListOptions, NativeResumeAction, SessionAdapter, SessionReadOptions } from "./types.ts";
import { addSearchText, deriveRepo, isoFromMs, listFileSessions, parseIso, probePath, pushCommand, pushMessage,
  pushToolCall, pushToolResult, searchTextFrom, titleFromPreview, walkFiles } from "./util.ts";

import { ANTIGRAVITY_ID, ANTIGRAVITY_JSON, ANTIGRAVITY_SUMMARY, antigravityId, antigravityStores } from "./antigravity-paths.ts";

function nativeIdFor(file: string): string | null { return antigravityId(file, ANTIGRAVITY_JSON); }

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function string(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function workingDirectory(metadata: Record<string, unknown> | undefined): string | null {
  const uris = array(metadata?.workspaceUris);
  const values = uris.length ? uris : array(metadata?.workspaces).map(workspace => record(workspace)?.workspaceFolderAbsoluteUri);
  const unique = new Set(values);
  // A single declared local workspace is the only unambiguous cwd. A
  // command's cwd may be a completely different directory.
  if (unique.size !== 1) return null;
  try {
    const uri = new URL(string(values[0]));
    if (uri.protocol !== "file:" || uri.hostname || uri.search || uri.hash) return null;
    const cwd = fileURLToPath(uri);
    return path.isAbsolute(cwd) && !cwd.includes("\0") && !isDeniedPath(cwd) ? cwd : null;
  } catch { return null; }
}

function replyText(planner: Record<string, unknown>): string {
  const legacy = string(planner.response);
  const parts = array(planner.steps).map(value => {
    const step = record(value);
    const blocks = [step?.content, step?.modelOutput].flatMap(part => array(record(part)?.content));
    return blocks.map(item => string(record(record(item)?.text)?.text)).join("") + string(record(step?.text)?.text);
  }).filter(Boolean).join("\n\n");
  return [...new Set([legacy, parts])].filter(Boolean).join("\n\n");
}

function statFile(file: string): fs.Stats | null {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !isDeniedPath(file) && !isDeniedPath(fs.realpathSync(file)) ? stat : null;
  } catch { return null; }
}

type Summary = { title: string; child: boolean; mtimeMs: number };

function readSummary(cache: string, id: string): Summary | undefined {
  const file = path.join(cache, id + ANTIGRAVITY_SUMMARY);
  const stat = statFile(file);
  if (!stat || stat.size > 8192) return;
  const row = record(JSON.parse(fs.readFileSync(file, "utf8")));
  return { title: cleanText(string(row?.title)), child: row?.child === true, mtimeMs: stat.mtimeMs };
}

function userText(input: Record<string, unknown> | undefined): string {
  const response = string(input?.userResponse);
  return response.trim() ? response : array(input?.items).map(item => string(record(item)?.text)).join("");
}

export class AntigravityAdapter implements SessionAdapter {
  id = "antigravity" as const;
  displayName = "Antigravity";
  private readonly stores: ReturnType<typeof antigravityStores>;

  constructor(home: string) { this.stores = antigravityStores(home); }

  private files(opts?: ListOptions, summaries = new Map<string, Summary>()): string[] {
    return this.stores.flatMap(store => {
      const files = new Map<string, string>();
      for (const root of [store.native, store.cache]) {
        for (const file of walkFiles(root, { exts: [ANTIGRAVITY_JSON], recursive: false, onIncomplete: opts?.onIncomplete })) {
          const id = nativeIdFor(file);
          if (id) files.set(id, file); // Prefer the automatically refreshed export within each store.
        }
      }
      for (const [id, file] of files) {
        const summary = readSummary(store.cache, id);
        if (summary?.child) files.delete(id);
        else if (summary) summaries.set(file, summary);
      }
      return [...files.values()];
    });
  }

  async detect(): Promise<DetectionResult> {
    const roots = this.stores.flatMap(store => [store.native, store.cache]);
    const probes = roots.map(probePath);
    const root = roots[probes.indexOf("directory")] ?? roots[0]!;
    const status = probes.includes("denied") ? "permission_denied" : probes.includes("directory") ? "available" : "path_missing";
    return { harness: this.id, status, root, sessionCount: status === "available" ? this.files().length : 0 };
  }

  async listSessions(opts?: ListOptions): Promise<ExternalSession[]> {
    const summaries = new Map<string, Summary>();
    const files = this.files(opts, summaries);
    // A title edit changes the summary but not the trajectory. Use the same
    // composite fingerprint here and in parse() for incremental scans.
    const reuse = opts?.reuseUnchanged;
    return listFileSessions(files, file => this.parse(file, undefined, summaries.get(file)), {
      ...opts, reuseUnchanged: reuse && ((file, stat) => reuse(file, {
        size: stat.size, mtimeMs: Math.max(stat.mtimeMs, summaries.get(file)?.mtimeMs ?? 0),
      })),
    });
  }

  async getSession(nativeId: string, opts: SessionReadOptions = {}): Promise<SessionDetail | null> {
    if (!ANTIGRAVITY_ID.test(nativeId)) return null;
    for (const file of this.files()) {
      if (nativeIdFor(file) !== nativeId.toLowerCase()) continue;
      const detail = this.parse(file, opts, this.summary(file));
      if (detail) return detail;
    }
    return null;
  }

  async getSessionByRef(ref: SessionRef, opts: SessionReadOptions = {}): Promise<SessionDetail | null> {
    return this.matches(ref) ? this.parse(ref.path, opts, this.summary(ref.path)) || null : null;
  }

  private summary(file: string): Summary | undefined {
    const store = this.storeFor(file);
    const id = nativeIdFor(file);
    return store && id ? readSummary(store.cache, id) : undefined;
  }

  private matches(ref: SessionRef): boolean {
    return ref.harness === this.id && Boolean(this.storeFor(ref.path)) &&
      nativeIdFor(ref.path) === ref.nativeId && ref.uid === `antigravity:${ref.nativeId}`;
  }

  private storeFor(file: string) {
    const dir = path.dirname(file);
    return this.stores.find(store => dir === store.native || dir === store.cache);
  }

  async buildNativeResume(nativeId: string): Promise<NativeResumeAction | null> {
    const detail = await this.getSession(nativeId);
    return detail ? this.resumeAction(detail) : null;
  }

  async buildNativeResumeByRef(ref: SessionRef): Promise<NativeResumeAction | null> {
    const detail = this.matches(ref) && this.storeFor(ref.path)?.cli ? this.parse(ref.path, undefined, this.summary(ref.path)) : null;
    return detail ? this.resumeAction(detail) : null;
  }

  private resumeAction(session: SessionDetail): NativeResumeAction | null {
    const store = this.storeFor(session.path);
    if (!store?.cli || !session.cwd || probePath(session.cwd) !== "directory") return null;
    const stem = path.join(store.native, path.basename(session.path, ANTIGRAVITY_JSON));
    if (![".db", ".pb"].some(ext => statFile(stem + ext))) return null;
    return {
      command: "agy", args: ["--conversation", session.nativeId], cwd: session.cwd,
      verificationBasis: "cli-help", verificationNote: "Flag documented in `agy --help` (--conversation).",
      verified: true, requiresConfirmation: true, description: `Resume session ${session.nativeId} with Antigravity CLI`,
    };
  }

  private parse(file: string, options?: SessionReadOptions, summary?: Summary): SessionDetail | null | false {
    if (summary?.child) return false;
    const nativeId = nativeIdFor(file);
    const stat = nativeId && statFile(file);
    if (!nativeId || !stat) return null;

    const notes = ["Antigravity JSON: recovers text, planner tool calls and recorded shell activity; other step types and attachments may be omitted"];
    if (options) notes.push(TRANSCRIPT_FORMAT_NOTE);
    const messages = transcriptMessages(notes);
    const tools = toolCounter(notes);
    const commands: string[] = [];
    const search = new ScopedSearchText();
    const prose: string[] = [];
    let firstTime: string | null = null, lastTime: string | null = null;
    let preview: string | null = null, messageCount = 0, hasReasoning = false, hasToolResults = false;

    const addMessage = (role: "user" | "assistant", text: string) => {
      const clean = cleanText(text);
      if (!clean) return;
      if (role === "user") preview ??= clean;
      messageCount++;
      search.add(role, text);
      addSearchText(prose, role, text);
      if (options) pushMessage(messages, role, text, Infinity, options.preserveFormatting);
    };
    const addCall = (name: string, input: unknown, id?: unknown) => {
      const label = redact(name);
      tools.push(label);
      search.call(label, input);
      if (options?.includeToolActivity) pushToolCall(messages, label, input, id, Infinity, options.locale);
    };
    const parsed = readSessionJson(file, raw => {
      const step = record(raw);
      if (!step) throw new Error("Invalid trajectory step");
      const timestamp = parseIso(record(step.metadata)?.createdAt);
      if (timestamp) {
        if (!firstTime || timestamp < firstTime) firstTime = timestamp;
        if (!lastTime || timestamp > lastTime) lastTime = timestamp;
      }
      switch (step.type) {
        case "CORTEX_STEP_TYPE_USER_INPUT":
          addMessage("user", userText(record(step.userInput)));
          break;
        case "CORTEX_STEP_TYPE_PLANNER_RESPONSE": {
          const planner = record(step.plannerResponse);
          if (!planner) break;
          addMessage("assistant", replyText(planner));
          const thinking = string(planner.thinking);
          if (thinking) { hasReasoning = true; search.reasoning(thinking); }
          for (const rawCall of array(planner.toolCalls)) {
            const call = record(rawCall);
            const name = string(call?.name);
            if (name) addCall(name, call?.argumentsJson, call?.id);
          }
          break;
        }
        case "CORTEX_STEP_TYPE_RUN_COMMAND": {
          const run = record(step.runCommand);
          if (!run) break;
          const command = string(run.commandLine);
          addCall("run_command", { command: command || run.proposedCommandLine, cwd: run.cwd });
          if (options && command) pushCommand(commands, clip(redact(command), 4000));
          const output = record(run.combinedOutput);
          const result = typeof run.combinedOutput === "string" ? run.combinedOutput
            : ["full", "stdout", "stderr", "output", "text"].map(key => string(output?.[key])).filter(Boolean).join("\n");
          if (result || typeof run.exitCode === "number") {
            hasToolResults = true;
            const value = { output: result, exitCode: run.exitCode };
            search.result(value);
            if (options?.includeToolActivity) pushToolResult(messages, value, "run_command", undefined, Infinity, options.locale);
          }
          break;
        }
      }
    }, "steps", ["cascadeId", "metadata", "agyReader", "sessionHubTextOnly", "model", "generatorMetadata"]);
    if (!parsed || parsed.truncated || string(parsed.doc.cascadeId).toLowerCase() !== nativeId) return null;

    if (parsed.doc.sessionHubTextOnly === true) notes[0] = "Antigravity text-only recovery: only prompts and replies were imported; unavailable turns and tool activity were omitted";
    const metadata = record(parsed.doc.metadata);
    // Exports without a summary DB can still declare their own parent.
    if (string(metadata?.parentConversationId).trim() || Number(metadata?.nestingDepth) > 0) return false;
    const last = record(array(parsed.doc.generatorMetadata).at(-1));
    const model = cleanText(string(parsed.doc.model) || string(record(last?.plannerConfig)?.modelName)
      || string(record(last?.chatModel)?.modelDisplayName));
    const reader = record(parsed.doc.agyReader);
    if (record(reader?.completeness)?.state === "unverified") notes.push("agy-reader marked this transcript as unverified");
    const cwd = workingDirectory(metadata);
    const createdAt = parseIso(metadata?.createdAt) ?? firstTime;
    return {
      uid: `antigravity:${nativeId}`, harness: this.id, nativeId, path: file,
      title: summary?.title || titleFromPreview(preview, `Antigravity session ${nativeId.slice(0, 8)}`),
      createdAt, updatedAt: lastTime ?? createdAt ?? isoFromMs(stat.mtimeMs), cwd, repo: deriveRepo(cwd), model: model ? clip(model, 160) : null,
      messageCount, toolCount: tools.length, preview: preview ? clip(preview, 160) : null,
      searchText: searchTextFrom(prose), searchScopes: search.finish(),
      fidelity: { ...emptyFidelity(notes), hasToolCalls: tools.length > 0, hasToolResults, hasReasoning },
      mtimeMs: Math.max(stat.mtimeMs, summary?.mtimeMs ?? 0), size: stat.size, messages, commands,
      tools: options ? Array.from(tools.counts, ([name, count]) => ({ name, count })) : [],
    };
  }
}
