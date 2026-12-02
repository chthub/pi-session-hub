import path from "node:path";
import { Worker } from "node:worker_threads";
import type { ScanOptions, ScanResult } from "../../src/index/scan.ts";
import type { IndexWorkerData, IndexWorkerMessage } from "./indexWorker.ts";

/** File traversal, transcript parsing, and SQLite writes are synchronous in the
 * core. Keep them off the shared VS Code extension-host thread. */
export function refreshIndexInWorker(home: string, { onProgress, ...options }: ScanOptions,
  signal: AbortSignal): Promise<ScanResult> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(new Error("Session Hub is closed")); return; }
    const data: IndexWorkerData = { home, options };
    const worker = new Worker(path.join(__dirname, "indexWorker.cjs"), { workerData: data, execArgv: [] });
    const abort = () => { void worker.terminate().catch(reject); };
    signal.addEventListener("abort", abort, { once: true });
    worker.on("message", (message: IndexWorkerMessage) => {
      if (signal.aborted) return;
      switch (message.type) {
        case "progress": onProgress?.(message.progress); break;
        case "result": resolve(message.result); break;
        case "error": reject(new Error(message.message)); break;
      }
    });
    worker.once("error", reject);
    worker.once("exit", code => {
      signal.removeEventListener("abort", abort);
      // A completed worker sends a result/error before exit; reject otherwise.
      reject(new Error(signal.aborted ? "Session Hub is closed" : `Index worker exited without a result (code ${code})`));
    });
  });
}
