import { parentPort, workerData } from "node:worker_threads";
import { SessionHubService } from "../../src/core/service.ts";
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
    return await hub.refresh({ ...options, onProgress: progress => send({ type: "progress", progress }) });
  } finally {
    hub.close();
  }
}

void refresh().then(
  result => send({ type: "result", result }),
  error => send({ type: "error", message: error instanceof Error ? error.message : String(error) }),
);
