import { antigravityRevision } from "./antigravityImport.ts";

export function watchAntigravity(home: string, signal: AbortSignal, onChange: () => Promise<void>, onError: () => void,
  intervalMs = 15_000): void {
  if (signal.aborted) return;
  let timer: NodeJS.Timeout | undefined;
  let revision: string | undefined;
  let reported = false;
  signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
  async function poll(): Promise<void> {
    try {
      const next = await antigravityRevision(home);
      if (signal.aborted) return;
      if (revision !== undefined && revision !== next) await onChange();
      revision = next;
      reported = false;
    } catch {
      if (!reported && !signal.aborted) onError();
      reported = true;
    } finally {
      if (!signal.aborted) timer = setTimeout(() => void poll(), intervalMs).unref();
    }
  }
  void poll();
}
