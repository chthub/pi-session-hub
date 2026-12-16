import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const antigravityId = "b935aef0-770f-413a-982a-b680c9a58cbe";

export function writeAntigravityFixture(home, { cwd, id = antigravityId, store = "antigravity-cli" } = {}) {
  const root = path.join(home, ".gemini", store, "conversations");
  fs.mkdirSync(root, { recursive: true });
  const file = path.join(root, id + ".trajectory.json");
  const native = path.join(root, id + ".db");
  // Synthetic document in the public agy-reader trajectory format.
  const data = {
    cascadeId: id, trajectoryType: "CORTEX_TRAJECTORY_TYPE_CASCADE",
    metadata: { createdAt: "2026-01-01T00:00:00Z", workspaceUris: cwd ? [pathToFileURL(cwd).href] : [] },
    steps: [
      {
        type: "CORTEX_STEP_TYPE_USER_INPUT", status: "CORTEX_STEP_STATUS_DONE",
        metadata: { createdAt: "2026-01-01T00:00:02Z", source: "CORTEX_STEP_SOURCE_USER" },
        userInput: { userResponse: "Gravitypromptneedle: fix the health check.\n\n`return 503`" },
      },
      {
        type: "CORTEX_STEP_TYPE_PLANNER_RESPONSE", status: "CORTEX_STEP_STATUS_DONE",
        metadata: { createdAt: "2026-01-01T00:00:04Z", source: "CORTEX_STEP_SOURCE_MODEL" },
        plannerResponse: {
          steps: [{ modelOutput: { content: [{ text: { text: "Gravityreplyneedle: the handler never pings the database." } }] } }],
          toolCalls: [{ name: "view_file", argumentsJson: '{"file":"handler.go","password":"syntheticsecret"}', id: "view-1" }],
        },
      },
      {
        type: "CORTEX_STEP_TYPE_RUN_COMMAND", status: "CORTEX_STEP_STATUS_DONE",
        metadata: { createdAt: "2026-01-01T00:00:09Z", source: "CORTEX_STEP_SOURCE_MODEL" },
        runCommand: { commandLine: "go test ./internal/health", cwd: "/a/separate/test/dir", combinedOutput: { full: "gravityresultneedle" }, exitCode: 0 },
      },
      { type: "CORTEX_STEP_TYPE_FUTURE", unrelated: { output: "gravityunknownneedle" } },
    ],
  };
  fs.writeFileSync(file, JSON.stringify(data));
  // Only existence is used to determine whether a CLI conversation can be resumed.
  fs.writeFileSync(native, "unreadable as SQLite on purpose");
  return { file, native, uid: `antigravity:${id}`, data };
}
