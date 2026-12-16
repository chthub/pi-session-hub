import fs from "node:fs/promises";
import { openReadOnly } from "../../src/sqlite.ts";

// Text-only fallback for SQLite v1 / step_format 0 when agy-reader refuses
// an otherwise readable conversation. Tags come from agy-reader's public
// agy-1.5.9 schema snapshot (gemini_coder.Step, cortex.proto and genai.Step)
// and its 1.5.16 planner-response overlay. Never guess at unknown fields.
const USER_INPUT = 14;
const PLANNER_RESPONSE = 15;
const MAX_RECORD_BYTES = 16 * 1024 * 1024;
const MAX_TEXT = 8 * 1024 * 1024;
const utf8 = new TextDecoder("utf-8", { fatal: true });

function* fields(bytes: Uint8Array, wanted: number): Generator<bigint | Uint8Array> {
  let offset = 0;
  function varint(): bigint {
    let value = 0n;
    for (let i = 0; i < 10; i++) {
      const part = bytes[offset++];
      if (part === undefined || (i === 9 && part > 1)) throw new Error("Invalid protobuf varint");
      value |= BigInt(part & 127) << BigInt(i * 7);
      if (part < 128) return value;
    }
    throw new Error("Invalid protobuf varint");
  }
  while (offset < bytes.length) {
    const key = varint();
    const number = Number(key >> 3n);
    if (number < 1 || number > 0x1fffffff) throw new Error("Invalid protobuf field");
    const wire = Number(key & 7n);
    if (wire === 0) {
      const value = varint();
      if (number === wanted) yield value;
      continue;
    }
    const length = wire === 2 ? Number(varint()) : wire === 1 ? 8 : wire === 5 ? 4 : -1;
    if (length < 0 || length > bytes.length - offset) throw new Error("Invalid protobuf field length");
    const start = offset;
    offset += length;
    if (wire === 2 && number === wanted) yield bytes.subarray(start, offset);
  }
}

function blobs(bytes: Uint8Array | undefined, tag: number): Uint8Array[] {
  return bytes ? [...fields(bytes, tag)].filter((v): v is Uint8Array => v instanceof Uint8Array) : [];
}
function blob(bytes: Uint8Array | undefined, tag: number): Uint8Array | undefined { return blobs(bytes, tag).at(-1); }
function number(bytes: Uint8Array, tag: number): number | undefined {
  const n = [...fields(bytes, tag)].filter(v => typeof v === "bigint").at(-1);
  return n !== undefined ? Number(n) : undefined;
}
function text(bytes: Uint8Array | undefined): string { return bytes ? utf8.decode(bytes) : ""; }

function timestamp(bytes: Uint8Array | undefined): string | undefined {
  if (!bytes) return;
  const seconds = number(bytes, 1);
  if (seconds === undefined || seconds < 0 || seconds >= 253402300800) return;
  return new Date(seconds * 1000 + Math.floor((number(bytes, 2) ?? 0) / 1e6)).toISOString();
}

function userText(payload: Uint8Array): string {
  const response = text(blob(payload, 2));
  // Older turns after compaction may only retain TextOrScopeItem.text.
  // Ignore scope references; the items can also duplicate user_response.
  if (response.trim()) return response;
  return blobs(payload, 3).map(item => text(blob(item, 1))).join("") || text(blob(payload, 1));
}

function assistantText(payload: Uint8Array): string {
  const legacy = text(blob(payload, 1));
  const structured = blobs(payload, 21).map(step => [
    ...blobs(blob(step, 12), 2), // genai.Step.content -> ContentStep.content
    ...blobs(blob(step, 2), 1),  // genai.Step.model_output -> ModelOutputStep.content
  ].map(content => text(blob(blob(content, 10), 3))).join("") + text(blob(blob(step, 6), 1)))
    .filter(Boolean).join("\n\n");
  return [...new Set([legacy, structured])].filter(Boolean).join("\n\n");
}

export async function exportAntigravityText(copy: string, id: string, output: string): Promise<boolean> {
  const db = await openReadOnly(copy);
  if (!db) return false;
  try {
    if (db.get<{ user_version: number }>("PRAGMA user_version")?.user_version !== 1) return false;
    const ids = db.all<{ cascade_id: string }>("SELECT cascade_id FROM trajectory_meta LIMIT 2");
    if (ids.length !== 1 || ids[0]?.cascade_id?.toLowerCase() !== id) return false;
    const meta = db.get<{ data: Uint8Array }>(`SELECT data FROM trajectory_metadata_blob WHERE id='main' AND length(data) <= ?`, [MAX_RECORD_BYTES])?.data;
    const metadata = { createdAt: timestamp(blob(meta, 2)), workspaceUris: blobs(meta, 7).map(text),
      parentConversationId: text(blob(meta, 5)) };
    let model: string | undefined;
    try {
      // CortexStepGeneratorMetadata.planner_config.model_name preserves the
      // selected variant, unlike the provider's response_model base name.
      const last = db.get<{ data: Uint8Array }>(`SELECT data FROM gen_metadata
        WHERE length(data) <= ? ORDER BY idx DESC LIMIT 1`, [MAX_RECORD_BYTES])?.data;
      model = text(blob(blob(last, 3), 28)) || text(blob(blob(last, 1), 21)) || undefined;
    } catch { /* Some versions omit generator metadata. */ }
    const steps: object[] = [];
    let retained = 0;
    const query = `SELECT idx, step_type, CASE WHEN length(step_payload) <= ? THEN step_payload END AS payload
      FROM steps WHERE idx < ? AND step_format=0 AND NOT has_subtrajectory AND step_type IN (?, ?) ORDER BY idx DESC LIMIT 1`;
    let cursor = Number.MAX_SAFE_INTEGER;
    for (let records = 0; records < 20000; records++) {
      const row = db.get<{ idx: number; step_type: number; payload: Uint8Array | null }>(
        query, [MAX_RECORD_BYTES, cursor, USER_INPUT, PLANNER_RESPONSE]);
      if (!row || !Number.isSafeInteger(row.idx) || row.idx >= cursor) break;
      const { idx, step_type: type, payload } = row;
      cursor = idx;
      if (!payload) continue;
      try {
        if (number(payload, 1) !== type) continue;
        const user = type === USER_INPUT;
        const turn = blob(payload, user ? 19 : 20);
        if (!turn) continue;
        const full = user ? userText(turn) : assistantText(turn);
        if (!full.trim()) continue;
        const prose = full.length > 8000 ? `${full.slice(0, 7999)}…` : full;
        retained += prose.length;
        if (retained > MAX_TEXT) break;
        const metadata = { createdAt: timestamp(blob(blob(payload, 5), 1)) };
        steps.push(user ? { type: "CORTEX_STEP_TYPE_USER_INPUT", metadata, userInput: { userResponse: prose } }
          : { type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", metadata, plannerResponse: { response: prose } });
      } catch { /* An unreadable turn does not suppress independently decoded turns. */ }
    }
    if (!steps.length) return false;
    await fs.writeFile(output, JSON.stringify({ cascadeId: id, metadata, model, sessionHubTextOnly: true, steps: steps.reverse() }),
      { flag: "wx", mode: 0o600 });
    return true;
  } catch { return false; }
  finally { db.close(); }
}
