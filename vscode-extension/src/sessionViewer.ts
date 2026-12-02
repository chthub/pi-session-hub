import * as vscode from "vscode";
import fs from "node:fs";
import { randomBytes } from "node:crypto";
import type { SessionHubService } from "../../src/core/service.ts";
import { sanitize, viewerDetail } from "../../src/web/presentation.ts";
import { redact } from "../../src/security.ts";
import { parseViewerRequest, type ViewerResponse } from "./protocol.ts";
import { sessionTabTitle } from "./sessionTitle.ts";
import { SessionLinks } from "./sessionLinks.ts";
import { exportSessionPdf } from "./sessionPdf.ts";

function escapeAttribute(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

/** Generate from the SAME template/assets as the standalone reader. */
export function viewerHtml(template: string, uid: string, cspSource: string, nonce: string, resource: (file: string) => string): string {
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src ${cspSource} 'unsafe-inline'; font-src ${cspSource}; img-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  // Paint the host editor color before external styles load or the iframe is revealed.
  const initialStyle = "html, body { background: var(--vscode-editor-background, #ffffff); color: var(--vscode-editor-foreground, #202d3a); }";
  return template.replace('<html lang="zh-CN">', '<html lang="en">').replace("<head>", `<head>\n  <meta http-equiv="Content-Security-Policy" content="${escapeAttribute(csp)}">\n  <style id="session-hub-initial-style">${initialStyle}</style>`)
    .replace("<body>", `<body data-host="vscode" data-session-uid="${escapeAttribute(uid)}">`)
    .replace(/href="\/(katex\/katex.min.css|style.css)"/g, (_match, file: string) => `href="${escapeAttribute(resource(file))}"`)
    .replace(/<script src="\/(transport.js|app.js)" defer><\/script>/g, (_match, file: string) =>
      `<script nonce="${nonce}" src="${escapeAttribute(resource(file))}" defer></script>`);
}

export class SessionViewer implements vscode.Disposable {
  private readonly panels = new Map<string, vscode.WebviewPanel>();
  private navigationLog?: vscode.LogOutputChannel;
  constructor(private readonly service: SessionHubService, private readonly extensionUri: vscode.Uri,
    private readonly resume: (uid: string) => Promise<void>, private readonly refresh: () => Promise<unknown>) {}

  async open(uid: string): Promise<void> {
    const existing = this.panels.get(uid);
    if (existing) { existing.reveal(); return; }
    const session = await this.service.getSessionMetadata(uid);
    if (!session) throw new Error("Session not found. Refresh the index.");
    // Re-check after the await: simultaneous opens must not create duplicate tabs.
    const concurrent = this.panels.get(uid);
    if (concurrent) { concurrent.reveal(); return; }
    const media = vscode.Uri.joinPath(this.extensionUri, "dist", "media");
    const panel = vscode.window.createWebviewPanel("sessionHub.viewer", sessionTabTitle(session.title, session.nativeId),
      // Keep reading position and expanded content when switching editor tabs.
      vscode.ViewColumn.Active, { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media] });
    this.panels.set(uid, panel);
    const disposables: vscode.Disposable[] = [];
    let links = new SessionLinks(null);
    // A random panel identifier correlates clicks without logging session UIDs.
    const diagnosticPanel = randomBytes(6).toString("hex");
    const navigationEntries: unknown[] = [];
    disposables.push(panel.webview.onDidReceiveMessage(async (value: unknown) => {
      const id = value && typeof value === "object" ? (value as { id?: unknown }).id : undefined;
      if (!Number.isSafeInteger(id) || Number(id) < 1) return;
      const response: ViewerResponse = { type: "sessionHub.response", id: Number(id) };
      try {
        const request = parseViewerRequest(value, uid);
        switch (request.operation) {
          case "status": {
            const status = await this.service.getStatus();
            response.result = { scan: status.scan ?? { total: status.total, errors: [] }, harnesses: status.harnesses };
            break;
          }
          case "getSession": {
            const detail = await this.service.getSession(uid, { preserveFormatting: true, includeToolActivity: true, locale: "en" });
            if (!detail) throw new Error("The source session no longer exists or cannot be read");
            const nextLinks = new SessionLinks(detail.cwd);
            response.result = viewerDetail(detail, { locale: "en", localLink: href => nextLinks.register(href) });
            links = nextLinks;
            break;
          }
          case "openLink": {
            const target = links.resolve(request.linkId!);
            await vscode.commands.executeCommand("vscode.open", vscode.Uri.file(target.path).with({ fragment: target.fragment }));
            response.result = { ok: true };
            break;
          }
          case "exportPdf": {
            const detail = await this.service.getSession(uid, { preserveFormatting: true, includeToolActivity: true, locale: "en" });
            if (!detail) throw new Error("The source session no longer exists or cannot be read");
            response.result = await exportSessionPdf(detail, this.extensionUri);
            break;
          }
          case "navigationTrace": {
            const entry = { time: new Date().toISOString(), panel: diagnosticPanel, ...request.trace! };
            navigationEntries.push(entry);
            if (navigationEntries.length > 500) navigationEntries.shift();
            this.navigationLog ??= vscode.window.createOutputChannel("Session Hub Navigation", { log: true });
            this.navigationLog.info(JSON.stringify(entry));
            response.result = { ok: true };
            break;
          }
          case "copyNavigationLog": {
            await vscode.env.clipboard.writeText(JSON.stringify({
              format: "session-hub-navigation-v1", vscode: vscode.version, node: process.version,
              platform: process.platform, entries: navigationEntries,
            }, null, 2));
            response.result = { ok: true };
            break;
          }
          case "refresh": response.result = await this.refresh(); break;
          case "resume": await this.resume(uid); response.result = { ok: true }; break;
          case "copyId": {
            if (!(await this.service.getSessionMetadata(uid))) throw new Error("Session not found");
            await vscode.env.clipboard.writeText(uid);
            response.result = { ok: true };
            break;
          }
        }
      } catch (error) { response.error = redact(error instanceof Error ? error.message : String(error)); }
      await panel.webview.postMessage(sanitize(response));
    }));
    panel.onDidDispose(() => {
      this.panels.delete(uid);
      for (const disposable of disposables) disposable.dispose();
    });
    try {
      const template = fs.readFileSync(vscode.Uri.joinPath(media, "index.html").fsPath, "utf8");
      panel.webview.html = viewerHtml(template, uid, panel.webview.cspSource, randomBytes(24).toString("hex"),
        file => panel.webview.asWebviewUri(vscode.Uri.joinPath(media, file)).toString());
    } catch (error) { panel.dispose(); throw error; }
  }

  dispose(): void {
    for (const panel of [...this.panels.values()]) panel.dispose();
    this.panels.clear();
    this.navigationLog?.dispose();
  }
}
