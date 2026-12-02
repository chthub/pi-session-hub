/** Geometry-only diagnostics: never accept transcript text, paths or titles. */
const events = new Set([
  "pointerdown", "jump", "after-space", "before-scroll", "after-scroll", "after-focus", "after-active",
  "frame-1", "frame-2", "delay-100", "delay-500", "delay-1500", "viewer-scroll", "outline-scroll",
  "active-user", "measure", "resize", "fonts", "wheel", "touch", "pointer", "key-scroll", "toggle",
  "zoom", "clear", "superseded", "error", "unhandled-rejection",
]);
const metricNames = new Set([
  "scrollTop", "scrollHeight", "clientHeight", "scrollMax", "paneTop", "paneHeight", "paneWidth",
  "toolbarTop", "toolbarHeight", "toolbarBottom", "targetTop", "targetHeight", "targetOffset",
  "expectedOffset", "alignmentError", "cachedTargetTop", "outlineScrollTop", "rowTop", "rowBottom",
  "contentHeight", "contentPaddingBottom", "viewerPaddingBottom", "innerWidth", "innerHeight",
  "devicePixelRatio", "visualScale", "outerScrollTop", "viewerZoom", "messageZoom", "requestedTop",
  "pointerX", "pointerY", "renderVersion", "errorLine", "errorColumn", "rawTargetTop", "messageCoordinateScale",
]);
export interface NavigationTrace {
  version: 1;
  sequence: number;
  jump: number;
  elapsedMs: number;
  event: string;
  target: string;
  active: string | null;
  zoom: number;
  raw: boolean;
  trusted: boolean;
  fonts: "loading" | "loaded";
  focus: "target" | "outline" | "viewer" | "other";
  metrics: Record<string, number | null>;
}
const keys = ["version", "sequence", "jump", "elapsedMs", "event", "target", "active", "zoom", "raw", "trusted", "fonts", "focus", "metrics"];
const messageId = (value: unknown): value is string => typeof value === "string" && /^message-[1-9][0-9]{0,9}$/.test(value);
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && Math.abs(value) <= 1e12;
export function parseNavigationTrace(value: unknown): NavigationTrace {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid navigation trace");
  const entry = value as Record<string, unknown>;
  if (Object.keys(entry).length !== keys.length || Object.keys(entry).some(key => !keys.includes(key)) ||
      entry.version !== 1 || !Number.isSafeInteger(entry.sequence) || Number(entry.sequence) < 1 ||
      !Number.isSafeInteger(entry.jump) || Number(entry.jump) < 1 || !finite(entry.elapsedMs) || entry.elapsedMs < 0 ||
      !events.has(String(entry.event)) || !messageId(entry.target) || !(entry.active === null || messageId(entry.active)) ||
      !finite(entry.zoom) || entry.zoom < 50 || entry.zoom > 200 || typeof entry.raw !== "boolean" || typeof entry.trusted !== "boolean" ||
      !["loading", "loaded"].includes(String(entry.fonts)) || !["target", "outline", "viewer", "other"].includes(String(entry.focus)) ||
      !entry.metrics || typeof entry.metrics !== "object" || Array.isArray(entry.metrics) ||
      Object.entries(entry.metrics).some(([key, number]) => !metricNames.has(key) || !(number === null || finite(number)))) {
    throw new Error("Invalid navigation trace");
  }
  return entry as unknown as NavigationTrace;
}
