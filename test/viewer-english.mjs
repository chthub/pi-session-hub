// Synthetic end-to-end reader regression: real browser/assets/panel protocol,
// mocked VS Code APIs, and no access to actual session stores.
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createJiti } from "jiti";

const root = path.resolve(import.meta.dirname, "..");
const publicDir = path.join(root, "src/web/public");
const require = createRequire(import.meta.url);
const extensionRequire = createRequire(path.join(root, "vscode-extension/package.json"));
const { build } = extensionRequire("esbuild");
const jiti = createJiti(import.meta.url);
const { parseViewerRequest } = await jiti.import("../vscode-extension/src/protocol.ts");
const { SessionLinks } = await jiti.import("../vscode-extension/src/sessionLinks.ts");
const { SessionStars } = await jiti.import("../vscode-extension/src/sessionStars.ts");
const { PiEnvironmentDetector, selectPiEnvironment, assertPiEnvironmentAvailable, assertPiEnvironmentSelected } = await jiti.import("../src/core/pi-environment.ts");
const { assertNewSessionLaunchable } = await jiti.import("../src/core/new-session.ts");
const { renderMarkdown } = await jiti.import("../src/web/markdown.ts");
const han = /\p{Script=Han}/u;
let checks = 0;
function check(name, value) { assert.ok(value, name); checks++; console.log(`PASS ${name}`); }
function englishError(fn) { assert.throws(fn, error => error instanceof Error && !han.test(error.message)); }

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "hub-viewer-english-"));
let chrome, socket, server, cdp, panel, receiver;
let clipboardFails = false, missingSession = false, dropRequests = false, pdfFails = false, blockPdf = false, finishPdfProgress;
const pdfWorkspace = path.join(temp, "workspace");
fs.mkdirSync(pdfWorkspace);
let lastReadOptions;
const confirmations = [], terminals = [], responses = [], exceptions = [], requests = [], hostRequests = [], navigationLogs = [];
let clipboardText;
class Uri {
  constructor(fsPath) { this.fsPath = fsPath; this.scheme = "file"; }
  static joinPath(uri, ...parts) { return new Uri(path.join(uri.fsPath, ...parts)); }
  static file(file) { return new Uri(file); }
  with(parts) { return Object.assign(new Uri(this.fsPath), parts); }
  toString() { return this.fsPath; }
}
let origin;
const vscode = {
  Uri, ViewColumn: { Active: 1 }, ProgressLocation: { Notification: 15 },
  workspace: { workspaceFolders: [{ uri: new Uri(pdfWorkspace) }] },
  window: {
    createOutputChannel(name, options) {
      assert.equal(name, "Session Hub Navigation"); assert.equal(options.log, true);
      return { info(line) { navigationLogs.push(JSON.parse(line)); }, dispose() {} };
    },
    async withProgress(options, callback) {
      assert.equal(options.title, "Exporting conversation as PDF…");
      if (pdfFails) throw new Error("Synthetic PDF export failure");
      if (blockPdf) await new Promise(resolve => { finishPdfProgress = resolve; });
      return callback();
    },
    async showOpenDialog() { return undefined; },
    createWebviewPanel() {
      panel = {
        webview: {
          cspSource: origin,
          onDidReceiveMessage(callback) { receiver = callback; return { dispose() {} }; },
          asWebviewUri(uri) { return new Uri(origin + "/" + path.relative(publicDir, uri.fsPath)); },
          async postMessage(response) {
            responses.push(response);
            if (cdp) await cdp("Runtime.evaluate", { expression: `window.dispatchEvent(new MessageEvent("message", {data: ${JSON.stringify(response)}}))` });
          },
        },
        onDidDispose() {}, dispose() {}, reveal() {},
      };
      return panel;
    },
    async showWarningMessage(text, options, action) { confirmations.push({ text, options, action }); return action; },
    createTerminal(options) { terminals.push(options); return { show() {} }; },
  },
  commands: { async executeCommand() { throw new Error("Synthetic file open failure"); } },
  env: { clipboard: { async writeText(value) { if (clipboardFails) throw new Error("Synthetic clipboard failure"); clipboardText = value; } } },
};
const synthetic = {
  uid: "pi:synthetic", nativeId: "synthetic", harness: "pi", title: "Synthetic session",
  path: "/synthetic/session.jsonl", cwd: temp, repo: null, model: null,
  messageCount: 8, commands: [], toolCount: 2, fidelity: { hasToolCalls: false, hasToolResults: false, hasReasoning: false, notes: ["Synthetic read limit note"] },
  messages: [
    { role: "user", text: "First question" },
    { role: "assistant", text: "$x^2$\n\n$\\invalidCommand{<script>}$\n\n![Sample image](https://invalid.example/tracker)\n\n[Project file](missing.md)" },
    { role: "toolCall", toolName: "bash", toolCallId: "call-1", text: "echo synthetic" },
    { role: "toolResult", toolName: "bash", toolCallId: "call-1", text: "Literal $x$ <script>bad()</script> password=supersecret" },
    { role: "assistant", text: "Reply" },
    { role: "toolResult", text: "Output without a matching call" },
    { role: "user", text: "" },
  ],
};
const service = {
  async getSessionMetadata() { return missingSession ? null : synthetic; },
  async getStatus() { return { total: 1, harnesses: ["pi"], scan: { total: 1, errors: [] } }; },
  async getSession(_uid, options) { lastReadOptions = options; return missingSession ? null : structuredClone(synthetic); },
};

try {
  // Bundle only the owned host classes; no activation/index scan/user home.
  const bundle = await build({ stdin: { contents: 'export {SessionViewer} from "./vscode-extension/src/sessionViewer.ts"; export {TerminalLauncher} from "./vscode-extension/src/terminalLauncher.ts";', resolveDir: root },
    bundle: true, platform: "node", format: "cjs", target: "node22", write: false, external: ["vscode"],
    nodePaths: [path.join(root, "vscode-extension/node_modules")],
    alias: { katex: extensionRequire.resolve("katex"), "markdown-it": extensionRequire.resolve("markdown-it") } });
  const mod = { exports: {} };
  vm.runInThisContext(`(function(require,module,exports){${bundle.outputFiles[0].text}\n})`)(name => name === "vscode" ? vscode : require(name), mod, mod.exports);
  const { SessionViewer, TerminalLauncher } = mod.exports;
  const template = fs.readFileSync(path.join(publicDir, "index.html"), "utf8");
  // Serve the shared assets unchanged. The VS Code route uses actual panel HTML;
  // the standalone route keeps the template and its default HTTP transport.
  server = http.createServer((req, res) => {
    const route = new URL(req.url, "http://localhost").pathname;
    if (route === "/reader" || route === "/initial-reader" || route === "/") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      if (route === "/") return res.end(template);
      // Model the theme style/class which VS Code injects before revealing its iframe.
      let html = panel.webview.html.replace("<head>", '<head><style>:root { --vscode-editor-background: #1e1e1e; --vscode-editor-foreground: #d4d4d4; }</style>')
        .replace('<body data-host="vscode"', '<body class="vscode-dark" data-host="vscode"');
      if (route === "/initial-reader") html = html.replace(/<link[^>]+rel="stylesheet"[^>]*>/g, "").replace(/<script[^>]*><\/script>/g, "");
      return res.end(html);
    }
    if (route.startsWith("/api/")) {
      res.setHeader("Content-Type", "application/json");
      return res.end(JSON.stringify(route === "/api/status" ? { scan: { total: 1, errors: [] } }
        : route === "/api/sessions" ? { sessions: [], hasMore: false } : {}));
    }
    const files = { "/app.js": "app.js", "/transport.js": "transport.js", "/style.css": "style.css" };
    if (files[route]) {
      res.setHeader("Content-Type", route.endsWith(".js") ? "text/javascript" : "text/css");
      return res.end(fs.readFileSync(path.join(publicDir, files[route])));
    }
    if (route.startsWith("/katex/") && !route.includes("..")) {
      const dir = path.join(path.dirname(extensionRequire.resolve("katex/package.json")), "dist");
      const file = path.join(dir, route.slice("/katex/".length));
      if (fs.existsSync(file) && fs.statSync(file).isFile()) return res.end(fs.readFileSync(file));
    }
    res.statusCode = 404; res.end();
  });
  server.listen(0, "127.0.0.1"); await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  // The host URI API maps packaged media to our synthetic asset directory.
  vscode.Uri.joinPath = (uri, ...parts) => parts.join("/") === "dist/media" ? new Uri(publicDir)
    : parts.join("/") === "dist/media/katex" ? new Uri(path.join(path.dirname(extensionRequire.resolve("katex/package.json")), "dist"))
    : new Uri(path.join(uri.fsPath, ...parts));
  const viewer = new SessionViewer(service, new Uri(root), async () => { throw new Error("Synthetic resume failure"); }, async () => { throw new Error("Synthetic refresh failure"); });
  await viewer.open(synthetic.uid);
  check("panel HTML keeps strict CSP and selects the English host", panel.webview.html.includes('data-host="vscode"') && panel.webview.html.includes('<html lang="en">') && panel.webview.html.includes("connect-src &#39;none&#39;") && !panel.webview.html.includes('<script src="/'));

  chrome = spawn(process.env.CHROME_BIN ?? "google-chrome", ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--disable-background-networking", "--no-first-run", "--no-default-browser-check", "--remote-debugging-port=0", `--user-data-dir=${path.join(temp, "chrome")}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  const debuggerURL = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Chrome startup timeout: ${log}`)), 15000);
    chrome.once("error", error => { clearTimeout(timer); reject(error); });
    chrome.once("exit", code => { clearTimeout(timer); reject(new Error(`Chrome exited ${code}: ${log}`)); });
    chrome.stderr.on("data", chunk => { log += chunk; const match = log.match(/DevTools listening on (ws:\/\/\S+)/); if (match) { clearTimeout(timer); resolve(match[1]); } });
  });
  const debugOrigin = new URL(debuggerURL).origin.replace("ws:", "http:");
  const targets = await (await fetch(debugOrigin + "/json/list")).json();
  socket = new WebSocket(targets.find(target => target.type === "page").webSocketDebuggerUrl);
  await once(socket, "open");
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id) { const entry = pending.get(message.id); pending.delete(message.id); if (message.error) entry?.reject(new Error(message.error.message)); else entry?.resolve(message.result); }
    if (message.method === "Runtime.bindingCalled" && !dropRequests) {
      const request = JSON.parse(message.params.payload); hostRequests.push(request);
      receiver(request).catch(error => exceptions.push(String(error)));
    }
    if (message.method === "Runtime.exceptionThrown") exceptions.push(message.params.exceptionDetails);
    if (message.method === "Network.requestWillBeSent") requests.push(message.params.request.url);
  });
  cdp = (method, params = {}) => new Promise((resolve, reject) => { const id = ++sequence; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params })); });
  const evaluate = async expression => {
    const result = await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  const wait = async expression => {
    const end = Date.now() + 15000;
    while (Date.now() < end) { if (await evaluate(expression)) return; await new Promise(resolve => setTimeout(resolve, 40)); }
    throw new Error(`Browser wait timed out: ${expression}`);
  };
  const generatedChinese = async () => evaluate(`(() => {
    const found = [];
    const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (/\\p{Script=Han}/u.test(walker.currentNode.textContent)) found.push(walker.currentNode.textContent);
    for (const node of document.querySelectorAll("*")) for (const attr of ["aria-label", "title", "placeholder"]) if (/\\p{Script=Han}/u.test(node.getAttribute(attr) || "")) found.push(node.getAttribute(attr));
    return found;
  })()`);
  await cdp("Runtime.enable"); await cdp("Network.enable"); await cdp("Page.enable");
  await cdp("Runtime.addBinding", { name: "syntheticHost" });
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: 'window.acquireVsCodeApi = () => ({postMessage: message => window.syntheticHost(JSON.stringify(message))});' });
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "light" }] });
  await cdp("Page.navigate", { url: origin + "/initial-reader" });
  await wait('document.querySelector("#viewer") !== null');
  check("initial webview canvas matches the host editor even before CSS/scripts load", await evaluate('getComputedStyle(document.documentElement).backgroundColor === "rgb(30, 30, 30)" && getComputedStyle(document.body).backgroundColor === "rgb(30, 30, 30)" && !window.sessionHubTransport'));
  await cdp("Page.navigate", { url: origin + "/reader" });
  await wait('document.querySelectorAll(".message").length === 6');
  check("reader follows the VS Code dark theme instead of the light OS preference", await evaluate('!matchMedia("(prefers-color-scheme: dark)").matches && getComputedStyle(document.querySelector("#viewer")).backgroundColor === "rgb(30, 30, 30)" && getComputedStyle(document.body).backgroundColor === "rgb(30, 30, 30)" && document.querySelector("#theme-toggle").title === "Switch to light mode"'));
  const readsBeforeHide = hostRequests.filter(request => request.operation === "getSession").length;
  await evaluate(`(() => {
    window.retainedMessage = document.querySelector(".message");
    window.retainedTool = document.querySelector(".message-tool"); window.retainedTool.open = true;
    window.retainedSpacer = document.createElement("div"); window.retainedSpacer.style.height = "1200px";
    document.querySelector("#transcript-messages").append(window.retainedSpacer);
    document.querySelector("#viewer").scrollTop = 120;
    window.retainedScroll = document.querySelector("#viewer").scrollTop;
    document.documentElement.style.display = "none";
  })()`);
  await evaluate('new Promise(resolve => setTimeout(resolve, 60))');
  await evaluate('document.documentElement.style.removeProperty("display"); new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  check("hide/reveal preserves transcript nodes, reading position and expanded tools without re-fetching",
    hostRequests.filter(request => request.operation === "getSession").length === readsBeforeHide && await evaluate('window.retainedMessage === document.querySelector(".message") && window.retainedTool === document.querySelector(".message-tool") && window.retainedTool.open && Math.abs(document.querySelector("#viewer").scrollTop - window.retainedScroll) < 1'));
  await evaluate('window.retainedSpacer.remove(); window.retainedTool.open = false; document.querySelector("#viewer").scrollTop = 0');
  for (const [theme, background, foreground, dark] of [
    ["vscode-light", "#fafafa", "#111111", false], ["vscode-high-contrast", "#000000", "#ffffff", true],
    ["vscode-high-contrast-light", "#ffffff", "#000000", false], ["vscode-dark", "#1e1e1e", "#d4d4d4", true],
  ]) {
    await evaluate(`document.body.className = ${JSON.stringify(theme)}; document.documentElement.style.setProperty("--vscode-editor-background", ${JSON.stringify(background)}); document.documentElement.style.setProperty("--vscode-editor-foreground", ${JSON.stringify(foreground)});`);
    await wait(`document.querySelector("#theme-toggle").title === ${JSON.stringify(dark ? "Switch to light mode" : "Switch to dark mode")}`);
    check(`${theme} palette changes follow the host without recreating transcript nodes`, await evaluate(`(() => {const target=document.querySelector("#viewer"), probe=document.createElement("span"); probe.style.background=${JSON.stringify(background)}; document.body.append(probe);const match=getComputedStyle(target).backgroundColor===getComputedStyle(probe).backgroundColor;probe.remove();return match && document.querySelector(".message")===window.retainedMessage;})()`));
  }
  await evaluate('document.querySelector("#theme-toggle").click()');
  check("explicit light theme overrides the VS Code host palette", await evaluate('document.documentElement.dataset.theme === "light" && getComputedStyle(document.querySelector("#viewer")).backgroundColor === "rgb(255, 255, 255)"'));
  await evaluate('delete document.documentElement.dataset.theme; updateThemeButton()');
  check("VS Code asks adapters for English generated tool labels", lastReadOptions.locale === "en");
  check("Export PDF sits beside View raw text in the transcript toolbar, not the page header", await evaluate('document.querySelector("#export-pdf").closest(".transcript-toolbar") && document.querySelector("#export-pdf").previousElementSibling.textContent === "View raw text" && !document.querySelector(".header-actions #export-pdf") && document.querySelectorAll("#export-pdf").length === 1 && !document.querySelector("#export-pdf").disabled'));
  blockPdf = true;
  await evaluate('document.querySelector(".message-tool").open = true; document.querySelector("#export-pdf").click()');
  await wait('document.querySelector("#export-pdf").textContent === "Exporting…" && document.querySelector("#export-pdf").disabled');
  check("PDF export displays English progress and disables duplicate clicks", await evaluate('document.querySelector("#notice").textContent === "Exporting conversation as PDF…"'));
  const progressDeadline = Date.now() + 5000;
  while (!finishPdfProgress && Date.now() < progressDeadline) await new Promise(resolve => setTimeout(resolve, 20));
  assert.ok(finishPdfProgress);
  const requestsBeforeToggle = hostRequests.filter(request => request.operation === "exportPdf").length;
  await evaluate('window.pendingExportControl = document.querySelector("#export-pdf"); document.querySelector(".toolbar-actions button").click()');
  check("raw/rendered rebuilds retain the same disabled Export PDF control while exporting",
    await evaluate('document.querySelector("#export-pdf") === window.pendingExportControl && document.querySelector("#export-pdf").disabled && document.querySelector("#export-pdf").textContent === "Exporting…" && document.querySelector("#export-pdf").previousElementSibling.textContent === "View rendered text" && document.querySelectorAll("#export-pdf").length === 1'));
  await evaluate('document.querySelector("#export-pdf").click(); document.querySelector(".toolbar-actions button").click()');
  assert.equal(hostRequests.filter(request => request.operation === "exportPdf").length, requestsBeforeToggle);
  finishPdfProgress(); blockPdf = false;
  await wait('document.querySelector("#notice").textContent.startsWith("PDF exported: ") && !document.querySelector("#export-pdf").disabled');
  const exportedPdf = fs.readdirSync(pdfWorkspace).filter(file => file.endsWith(".pdf"));
  check("Export PDF creates a real file without changing expanded tools in the live reader",
    exportedPdf.length === 1 && fs.readFileSync(path.join(pdfWorkspace, exportedPdf[0])).subarray(0, 5).toString() === "%PDF-" &&
    await evaluate('document.querySelector(".message-tool").open'));
  pdfFails = true;
  await evaluate('document.querySelector("#export-pdf").click()');
  await wait('document.querySelector("#notice").textContent === "PDF export failed: Synthetic PDF export failure" && !document.querySelector("#export-pdf").disabled');
  pdfFails = false;
  vscode.workspace.workspaceFolders = [];
  await evaluate('document.querySelector("#export-pdf").click()');
  await wait('document.querySelector("#notice").textContent === "PDF export cancelled."');
  check("PDF failures and cancelled destination selection are English and leave no partial exports", fs.readdirSync(pdfWorkspace).filter(file => file.endsWith(".pdf")).length === 1);
  vscode.workspace.workspaceFolders = [{ uri: new Uri(pdfWorkspace) }];
  check("all rendered framework text, hidden controls, aria labels, titles and placeholders are English", (await generatedChinese()).length === 0);
  check("English metadata, tool groups and outline are rendered", await evaluate('document.querySelector(".session-info").textContent.includes("Not provided by the source: tool calls, tool results, reasoning.") && document.querySelector(".message-tool summary").textContent.includes("1 calls · 1 outputs") && document.querySelector("#outline-status").textContent.includes("2 questions") && document.querySelector(".outline-text").textContent === "First question"'));
  check("math and image failures are English, escaped, and do not fetch images", await evaluate('document.querySelector(".math-error").textContent.startsWith("Unable to render math: ") && document.querySelector(".image-placeholder").textContent === "[Image: Sample image]" && document.querySelectorAll(".katex").length > 0 && !document.querySelector("#viewer script, #viewer img") && !document.querySelector("#viewer").textContent.includes("supersecret")'));
  await evaluate('document.querySelector(".message-tool").open = true; document.querySelector(".toolbar-actions button").click()');
  check("raw/rendered switching keeps tool state and English actions", await evaluate('document.querySelector(".message-tool").open && document.querySelector(".toolbar-actions button").textContent === "View rendered text" && document.querySelector(".raw")'));
  await evaluate('document.querySelector(".toolbar-actions button").click(); document.querySelector("#zoom-in").click(); document.querySelector("#next-user").click(); document.querySelector("#theme-toggle").click()');
  check("zoom, theme and outline navigation retain English accessible labels", await evaluate('document.querySelector("#zoom-level").textContent === "110%" && document.querySelector("#outline-position").textContent === "User message 2 / 2" && document.querySelector("#theme-toggle").getAttribute("aria-label").startsWith("Switch to ")'));
  await evaluate('document.querySelector("#outline-filter").value = "not present"; renderOutline()');
  check("outline no-match state is English", await evaluate('document.querySelector(".outline-empty").textContent.startsWith("No matching questions")'));
  await evaluate('document.querySelector("#outline-filter").value = ""; renderOutline(); document.querySelector("[data-session-link]").click()');
  await wait('document.querySelector("#notice").textContent.startsWith("Unable to open link: ")');
  check("missing file link errors are English", await evaluate('document.querySelector("#notice").textContent.includes("no longer exists")'));
  await evaluate('document.querySelector(".resume-button").click()');
  await wait('document.querySelector("#notice").textContent === "Synthetic resume failure"');
  clipboardFails = true;
  await evaluate('Array.from(document.querySelectorAll("button")).find(node => node.textContent === "Copy session ID").click()');
  await wait('document.querySelector("#notice").textContent === "Synthetic clipboard failure"');
  await evaluate('document.querySelector("#refresh").click()');
  await wait('document.querySelector("#notice").textContent === "Refresh failed: Synthetic refresh failure"');
  check("resume, clipboard and refresh failures are visible and English", (await generatedChinese()).length === 0);
  // Exercise actual outline clicks with a long transcript and two short final
  // questions: the scroll limit must not prevent either from reaching the top.
  await evaluate(`(() => {
    detail.messages = Array.from({length: 36}, (_, index) => ({
      role: index % 2 ? "assistant" : "user",
      text: "Navigation fixture " + index,
      html: "<p>Navigation fixture " + index + "</p>" + (index % 2 ? "<p>Long reply for scrolling.</p>".repeat(12) : ""),
    }));
    detail.messages.push(...["Penultimate question", "Final question"].map(text => ({role: "user", text, html: "<p>" + text + "</p>"})));
    raw = false; setZoom(100); renderDetail();
  })()`);
  const settleNavigation = 'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve))))';
  // Reproduce the recorded VS Code geometry: zoomed descendants report
  // viewport rects divided by their CSS zoom, while scrollTop stays unscaled.
  // Keep the original browser API for independent physical-position checks.
  await evaluate(`window.navigationPhysicalRect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
      const rect = window.navigationPhysicalRect.call(this);
      const messages = this.closest("#transcript-messages");
      if (!window.navigationUnscaledRects || !messages) return rect;
      const scale = Number(messages.style.zoom) || 1;
      return new DOMRect(rect.x / scale, rect.y / scale, rect.width / scale, rect.height / scale);
    };`);
  for (const geometry of ["native", "unscaled"]) {
    await evaluate(`window.navigationUnscaledRects = ${geometry === "unscaled"}`);
    for (const width of [1280, 760, 390]) {
      await cdp("Emulation.setDeviceMetricsOverride", { width, height: 840, deviceScaleFactor: 1, mobile: false });
      for (const level of [50, 100, 125, 200]) {
        for (const rawMode of [false, true]) {
          await evaluate(`raw = ${rawMode}; renderDetail(); setZoom(${level}); ${settleNavigation}`);
          for (const index of [19, 18, 7, 0, 12, 19]) {
            await evaluate(`revealInPanel(document.querySelectorAll(".outline-item")[${index}], document.querySelector("#outline-items")); ${settleNavigation}`);
            const point = await evaluate(`(() => { const rect = document.querySelectorAll(".outline-item")[${index}].getBoundingClientRect(); return {x: rect.left + rect.width / 2, y: rect.top + rect.height / 2}; })()`);
            await cdp("Input.dispatchMouseEvent", {type: "mousePressed", button: "left", clickCount: 1, ...point});
            await cdp("Input.dispatchMouseEvent", {type: "mouseReleased", button: "left", clickCount: 1, ...point});
            await evaluate(settleNavigation);
            const landing = await evaluate(`(() => {
              const row = document.querySelectorAll(".outline-item")[${index}];
              const target = document.getElementById(row.dataset.target);
              const pane = document.querySelector("#viewer");
              return {
                offset: window.navigationPhysicalRect.call(target).top - window.navigationPhysicalRect.call(pane).top,
                expected: toolbarHeight() + 16,
                current: row.getAttribute("aria-current"),
                focused: document.activeElement === target,
                outerScroll: document.documentElement.scrollTop,
              };
            })()`);
            assert.ok(Math.abs(landing.offset - landing.expected) < 2 && landing.current === "location" && landing.focused && landing.outerScroll === 0,
              `outline click ${index} at ${width}px / ${level}% / raw=${rawMode} / ${geometry} rects: ${JSON.stringify(landing)}`);
          }
          check(`outline clicks align every selected question at the top: ${width}px / ${level}% / raw=${rawMode} / ${geometry} rects`, true);
        }
      }
    }
  }
  // Reading anchors must also remain in physical pixels across zoom and
  // rendered/raw rebuilds under the recorded coordinate convention.
  await evaluate(`raw = false; renderDetail(); setZoom(125); document.querySelectorAll(".outline-item")[7].click(); ${settleNavigation}`);
  const readingTop = await evaluate('window.navigationPhysicalRect.call(document.querySelectorAll(".message-user")[7]).top');
  const readingAnchor = await evaluate('captureReadingPosition()');
  await evaluate(`setZoom(150); ${settleNavigation}`);
  const zoomedTop = await evaluate('window.navigationPhysicalRect.call(document.querySelectorAll(".message-user")[7]).top');
  check(`zoom preserves the physical reading anchor with unscaled rects: ${JSON.stringify({readingAnchor, readingTop, zoomedTop})}`, Math.abs(zoomedTop - readingTop) < 2);
  await evaluate(`document.querySelector(".toolbar-actions button").click(); ${settleNavigation}`);
  check("raw toggle preserves the physical reading anchor and outline with unscaled rects", await evaluate(`Math.abs(window.navigationPhysicalRect.call(document.querySelectorAll(".message-user")[7]).top - ${readingTop}) < 2 && document.querySelectorAll(".outline-item")[7].getAttribute("aria-current") === "location"`));
  await evaluate(`document.querySelectorAll(".outline-item")[19].click(); ${settleNavigation}`);
  await evaluate('Element.prototype.getBoundingClientRect = window.navigationPhysicalRect');
  await wait('navigationWrites.size === 0');
  check("trusted mouse gestures and each jump stage automatically reach the persistent host log",
    navigationLogs.some(entry => entry.event === "pointerdown" && entry.trusted) &&
    ["jump", "before-scroll", "after-scroll", "after-focus", "after-active", "frame-1", "frame-2"].every(event => navigationLogs.some(entry => entry.event === event)));
  // Deliberately move the pane after a successful jump to verify that the log
  // distinguishes a correct initial landing from later displacement.
  await evaluate('document.querySelector("#viewer").scrollTop -= 100');
  await wait('navigationWrites.size === 0');
  await evaluate('new Promise(resolve => setTimeout(resolve, 1600))');
  await wait('navigationWrites.size === 0');
  check("delayed snapshots expose post-jump drift", navigationLogs.some(entry => entry.event === "delay-1500" && Math.abs(entry.metrics.alignmentError) > 50));
  clipboardFails = false;
  await evaluate('document.querySelector("#copy-navigation-log").click()');
  await wait('document.querySelector("#notice").textContent.startsWith("Navigation log copied.")');
  const diagnostic = JSON.parse(clipboardText);
  check("one-click log export is bounded and contains geometry without authored text or session paths",
    diagnostic.format === "session-hub-navigation-v1" && diagnostic.entries.length === 500 &&
    diagnostic.entries.every(entry => entry.version === 1 && typeof entry.metrics.scrollTop === "number") &&
    !["Navigation fixture", "Final question", "pi:synthetic", temp, "supersecret"].some(text => clipboardText.includes(text)));
  const sample = diagnostic.entries.at(-1);
  for (const badTrace of [
    {...sample, text: "private message"}, {...sample, metrics: {scrollTop: Infinity}},
    {...sample, metrics: {text: "private message"}}, {...sample, target: "/private/path"},
  ]) {
    const {time: _time, panel: _panel, ...trace} = badTrace;
    englishError(() => parseViewerRequest({type: "sessionHub.request", id: 1, operation: "navigationTrace", uid: synthetic.uid, trace}, synthetic.uid));
  }
  check("diagnostic protocol rejects authored strings, arbitrary paths and non-finite coordinates", true);
  await cdp("Emulation.clearDeviceMetricsOverride");
  await evaluate('setZoom(100); raw = false; openSession("pi:synthetic")');
  missingSession = true;
  await evaluate('openSession("pi:synthetic")');
  check("PDF export is not offered without a readable transcript toolbar", await evaluate('!document.querySelector("#export-pdf")'));
  check("read failure and unavailable outline are English", await evaluate('document.querySelector("#viewer").textContent.startsWith("Read failed: The source session") && document.querySelector("#outline-status").textContent === "Read failed; outline unavailable"'));
  missingSession = false;
  await evaluate('openSession("pi:synthetic")');
  await evaluate('detail.messages = []; renderDetail()');
  check("empty transcript and empty outline remain English", (await generatedChinese()).length === 0 && await evaluate('document.querySelector("#viewer").textContent.includes("No recoverable text messages")'));
  await evaluate('openSession("pi:synthetic")');
  synthetic.title = "用户标题：工具输出";
  synthetic.messages = [{ role: "user", text: "用户原文：查看原文" }, { role: "assistant", text: "![用户图片说明](https://invalid.example/image)\n\n$\\invalidCommand{中文}$" }];
  await evaluate('openSession("pi:synthetic")');
  check("authored Chinese titles, transcript text, outline excerpts and image alt text are preserved", await evaluate('document.querySelector(".session-heading").textContent === "用户标题：工具输出" && document.querySelector(".message-body").textContent.includes("用户原文：查看原文") && document.querySelector(".outline-item").getAttribute("aria-label").includes("用户原文：查看原文") && document.querySelector(".image-placeholder").textContent === "[Image: 用户图片说明]" && document.querySelector(".math-error").textContent.includes("中文")'));
  dropRequests = true;
  check("closed-page transport errors are English", await evaluate('(async () => { const pending = transport.request("status").catch(error => error.message); window.dispatchEvent(new Event("pagehide")); return await pending === "The session page has been closed"; })()'));
  check("transport timeout errors are English", await evaluate('(async () => { const original = window.setTimeout; window.setTimeout = (fn, ms) => original(fn, ms === 120000 ? 0 : ms); try { await transport.request("status"); } catch (error) { return error.message === "The extension timed out. Reopen the session."; } finally { window.setTimeout = original; } })()'));
  dropRequests = false;
  check("VS Code reader never uses HTTP APIs or remote image URLs", requests.every(url => !url.includes("/api/") && !url.includes("invalid.example")));
  await cdp("Page.navigate", { url: origin + "/#token=synthetic" });
  await wait('document.querySelector("#notice")?.textContent.startsWith("已连接")');
  check("standalone reader retains Chinese default text and locale", await evaluate('document.documentElement.lang === "zh-CN" && document.title === "Session Hub · 对话记录" && document.querySelector("#refresh").textContent === "刷新索引" && document.querySelector("#outline-filter").placeholder === "在用户消息中查找…" && projectName(null) === "未记录项目" && dateLabel(null) === "时间未知" && !transport.initialUid'));
  check("standalone math/image placeholders stay Chinese after English renders", renderMarkdown('$\\invalidCommand{x}$ ![图片说明](https://invalid.example)').includes("公式无法渲染：") && renderMarkdown("![图片说明](x)").includes("[图片：图片说明]"));
  check("no browser JavaScript exceptions", exceptions.length === 0);

  for (const request of [null, { type: "bad" }, { type: "sessionHub.request", id: 1, operation: "getSession", uid: "pi:other" }, { type: "sessionHub.request", id: 1, operation: "openLink", uid: synthetic.uid, linkId: "bad" }]) englishError(() => parseViewerRequest(request, synthetic.uid));
  englishError(() => new SessionLinks(null).resolve("bad"));
  englishError(() => new SessionStars({ get: () => "corrupt" }).load());
  const stars = new SessionStars({ get: () => [], update: async () => { throw new Error("write failed"); } });
  await assert.rejects(stars.set("invalid", true), error => !han.test(error.message));
  await assert.rejects(stars.set(synthetic.uid, true), error => error.message.includes("Could not save session stars") && !han.test(error.message));
  check("protocol, link and star-store validation errors are English", true);
  const choices = [{ id: "profile", label: "用户配置名称", agentDir: temp }];
  const detector = new PiEnvironmentDetector(temp, choices);
  check("unknown and truncated Pi environment reasons are English", !han.test(detector.resolve().reason) && !han.test(detector.resolve(true).reason));
  const resolution = detector.resolve();
  const action = { command: "pi", args: ["--session", "synthetic"], cwd: temp, verified: true, description: "Resume synthetic session", piEnvironment: resolution };
  englishError(() => selectPiEnvironment(action, "invalid"));
  englishError(() => assertPiEnvironmentSelected(action));
  const selected = selectPiEnvironment(action, "profile");
  check("selected Pi environment reason is English without translating profile labels", !han.test(selected.piEnvironment.reason) && selected.piEnvironment.selected.label === "用户配置名称");
  englishError(() => assertPiEnvironmentAvailable({ ...selected, piEnvironment: { ...selected.piEnvironment, selected: { ...choices[0], agentDir: path.join(temp, "missing") } }, env: { PI_CODING_AGENT_DIR: path.join(temp, "missing") } }));
  englishError(() => assertNewSessionLaunchable({ piEnvironment: { agentDir: path.join(temp, "missing") } }, undefined));
  englishError(() => assertNewSessionLaunchable({}, path.join(temp, "missing")));
  const launcher = new TerminalLauncher();
  await launcher.launch(selected);
  check("terminal confirmation labels are English and preserve configured profile names", confirmations[0].action === "Resume in terminal" && confirmations[0].text.includes("Working directory: ") && confirmations[0].text.includes("Pi environment: 用户配置名称") && !han.test(confirmations[0].text.replaceAll("用户配置名称", "")));
  launcher.startNew({ label: "用户配置名称", executable: "pi" }, temp);
  check("new terminal framework title is English, configured label unchanged", terminals.at(-1).name === "Session Hub · New session · 用户配置名称");
  console.log(`\n${checks} English reader checks passed.`);
} finally {
  socket?.close();
  if (chrome && chrome.exitCode === null && chrome.signalCode === null) { const exited = once(chrome, "exit"); chrome.kill("SIGTERM"); await exited; }
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  await fs.promises.rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
