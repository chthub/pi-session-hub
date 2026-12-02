import { parseNavigationTrace, type NavigationTrace } from "./navigationTrace.ts";

export type Operation = "status" | "getSession" | "refresh" | "resume" | "copyId" | "openLink" | "exportPdf" | "navigationTrace" | "copyNavigationLog";
export interface ViewerRequest {
  type: "sessionHub.request";
  id: number;
  operation: Operation;
  uid?: string;
  linkId?: string;
  trace?: NavigationTrace;
}
export interface ViewerResponse {
  type: "sessionHub.response";
  id: number;
  result?: unknown;
  error?: string;
}

/** A panel is bound to one indexed UID. No paths, argv, cwd, shell commands,
 * arbitrary list queries or cross-panel session access are accepted. */
export function parseViewerRequest(value: unknown, boundUid: string): ViewerRequest {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid session request");
  const message = value as Record<string, unknown>;
  if (Object.keys(message).some(key => !["type", "id", "operation", "uid", "linkId", "trace"].includes(key)) ||
      message.type !== "sessionHub.request" || !Number.isSafeInteger(message.id) || Number(message.id) < 1 ||
      !["status", "getSession", "refresh", "resume", "copyId", "openLink", "exportPdf", "navigationTrace", "copyNavigationLog"].includes(String(message.operation))) throw new Error("Unsupported session request");
  const needsUid = ["getSession", "resume", "copyId", "openLink", "exportPdf", "navigationTrace", "copyNavigationLog"].includes(String(message.operation));
  if (needsUid ? message.uid !== boundUid : message.uid !== undefined) throw new Error("The session ID does not match this page");
  if (message.operation === "openLink"
    ? typeof message.linkId !== "string" || !/^[a-f0-9]{32}$/.test(message.linkId)
    : message.linkId !== undefined) throw new Error("Invalid session link");
  if (message.operation === "navigationTrace") parseNavigationTrace(message.trace);
  else if (message.trace !== undefined) throw new Error("Unexpected navigation trace");
  return message as unknown as ViewerRequest;
}
