import { parentPort, workerData } from "node:worker_threads";
import { SessionHubService } from "../../src/core/service.ts";
import { importAntigravity } from "./antigravityImport.ts";
import type { ScanOptions, ScanProgress, ScanResult } from "../../src/index/scan.ts";

export interface IndexWorkerData { home: string; options: Omit<ScanOptions, "onProgress"> }
export type IndexWorkerMessage =
  | { type: "progress"; progress: ScanProgress }
  | { type: "result"; result: ScanResult }
  | { type: "error"; message: string };

const { home, options } = workerData as IndexWorkerData;
const send = (message: IndexWorkerMessage): void => parentPort!.postMessage(message);

async function refresh(): Promise<ScanResult> {
  const hub = new SessionHubService({ home });
  try {
    const report = (message: string) => send({ type: "progress", progress: { phase: "import", done: 0, total: 0, message } });
    const imported = await importAntigravity(home, options.force);
    if (imported.imported || imported.unchanged || imported.failed || imported.missingHelper) {
      report(`Antigravity offline import: ${imported.imported} updated (${imported.textOnly} text-only), ${imported.unchanged} unchanged, ${imported.failed} failed, ${imported.missingHelper} missing helper`);
    }
    const result = await hub.refresh({ ...options, onProgress: progress => send({ type: "progress", progress }) });
    if (imported.failed) result.errors.push({ harness: "antigravity",
      message: `Offline import failed for ${imported.failed} input(s); previously imported copies were kept` });
    if (imported.missingHelper) result.errors.push({ harness: "antigravity",
      message: `${imported.missingHelper} native sessions require agy-reader on the extension host` });
    return result;
  } finally {
    hub.close();
  }
}

void refresh().then(
  result => send({ type: "result", result }),
  error => send({ type: "error", message: error instanceof Error ? error.message : String(error) }),
);
