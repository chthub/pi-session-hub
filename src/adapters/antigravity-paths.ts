import path from "node:path";
import { indexDir } from "../security.ts";

export const ANTIGRAVITY_SUMMARY = ".summary.json";
export const ANTIGRAVITY_JSON = ".trajectory.json";
export const ANTIGRAVITY_ID = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

export function antigravityId(file: string, suffix: string): string | null {
  const name = path.basename(file);
  if (!name.endsWith(suffix)) return null;
  const id = name.slice(0, -suffix.length);
  return ANTIGRAVITY_ID.test(id) ? id.toLowerCase() : null;
}

export function antigravityStores(home: string) {
  return ["antigravity-cli", "antigravity", "antigravity-ide"].map(store => ({
    native: path.join(home, ".gemini", store, "conversations"),
    summaries: path.join(home, ".gemini", store, "conversation_summaries.db"),
    cache: path.join(indexDir(home), "antigravity-exports", store),
    cli: store === "antigravity-cli",
  }));
}
