<div align="center">
  <img src="assets/vscode-session-hub-preview.png" alt="Simulated VS Code window with the Session Hub sidebar, six coding-agent icons, starred sessions, a conversation reader and user-message navigation" width="1100">
  <p><em>VS Code preview · simulated window with synthetic sessions and example content.</em></p>

# pi-session-hub

**One list for coding-agent history: browse and continue inside Pi, read in a standalone Web Viewer, or open history directly in VS Code Remote SSH and resume in native terminals.**

[![npm](https://img.shields.io/npm/v/pi-session-hub?label=npm)](https://www.npmjs.com/package/pi-session-hub)
[![Pi extension](https://img.shields.io/badge/Pi-extension-19c7d4)](https://github.com/earendil-works/pi-coding-agent)
[![Node](https://img.shields.io/badge/node-%3E%3D22.5-1f8f4d)](package.json)
[![License](https://img.shields.io/badge/license-MIT-f5a623)](LICENSE)

</div>

`pi-session-hub` shares one local core across three hosts: the Pi terminal hub, an independent Web Viewer, and a VS Code workspace extension.

- **See every agent in one list**: Pi, Claude Code, Codex, OpenCode, Crush, JCode and Antigravity sessions, each row labelled with its harness, project, model and recency.
- **Continue work that started elsewhere**: press `Enter` and the selected session's conversation is loaded into the current chat as a tiered, budgeted context package, so the next thing you type already has it.
- **Read without spending tokens**: `v` opens the recovered transcript in a read-only terminal viewer. Browser and VS Code viewers add Markdown and `$...$` / `$$...$$` math rendering, user-message navigation and grouped tool activity.
- **Reopen the original tool when you want to**: `n` runs the session's own resume command, with the exact command and its verification basis shown before anything is launched.
- **Stay in VS Code**: browse the Session Hub sidebar in comfortable or compact density, open history in editor tabs and choose **▶ Resume in terminal** to resume in an integrated terminal. No HTTP server, browser or port forwarding is needed.
- **Restore the Pi configuration environment**: user-configured profile directories are matched against saved system Context paths; missing or conflicting evidence prompts for a choice instead of silently inheriting another account.
- **Follow your questions**: the shared reader's user-message outline supports search, click-to-jump, previous/next navigation and scroll tracking.
- **Inspect agent activity**: consecutive tool calls/results share one compact foldout with tool names, arguments, commands and source call IDs.
- **Stay local and read-only while browsing**: Explicit **Export PDF** saves a new file to the workspace; it never changes source transcripts. Hub stores its index under `~/.pi/agent/pi-session-hub/`; VS Code stars use extension-owned storage. It never uploads history. The standalone Web host uses authenticated loopback HTTP; VS Code uses UID-validated `postMessage`. Explicit Resume starts the native agent, which then maintains its own session normally.

## Pi terminal preview

<p align="center">
  <img src="https://raw.githubusercontent.com/Gateton/pi-session-hub/main/assets/session-hub.png" alt="Pi terminal Session Hub with sessions from six coding agents, selected-session metadata and a transcript preview" width="880">
</p>

*Pi terminal UI captured with synthetic sessions—not personal conversation history.*

Press **Alt+R** inside Pi to browse, search and continue sessions without leaving the terminal. Prefer editor tabs and native terminals? See [VS Code Remote SSH setup](#vs-code-remote-ssh).

## Package facts

| Fact | Value |
| --- | --- |
| Package | `pi-session-hub` |
| Version | `0.2.0` |
| Node engine | `>=22.5.0` |
| Runtime dependencies | `jiti`, `markdown-it`, `katex`; SQLite + FTS5 uses built-in `node:sqlite` |
| Pi entrypoints | `./extensions/session-hub.ts` |
| Standalone CLI | `pi-session-hub-web` (`npm run web` from a checkout) |
| VS Code extension | `vscode-extension/`, version `0.1.2`; VS Code `1.99+`, workspace/Remote SSH host |
| Pi environment configuration | User-only `~/.pi/agent/pi-session-hub/config.json` |
| Supported harnesses | 6 |
| Package image | [assets/session-hub.png](https://raw.githubusercontent.com/Gateton/pi-session-hub/main/assets/session-hub.png) |

## Public surfaces

| Surface kind | Count |
| --- | --- |
| command | 6 |
| tool | 3 |
| shortcut | 1 |
| skill | 1 |
| renderer | 1 |

**Pi commands**: `/session-hub`, `/hub`, `/session-search`, `/session-open`, `/session-handoff`, `/session-native`.

**Standalone CLI**: `pi-session-hub-web [--port 43123] [--no-open]`.

**VS Code**: Session Hub Activity Bar card list, editor history viewer, and Open / Resume / Refresh / Copy Session ID commands. Its separate extension manifest lives in `vscode-extension/package.json`; the counts above describe the Pi host.

**Tools**: `session_hub_enable`, `session_hub_search`, `session_hub_context`.

Only `session_hub_enable` is exposed at startup. Call it to enable search and context
loading for the next model request; no `tool_search` configuration is required.

**Shortcut**: `alt+r`.

**Skill**: `session-hub`, which tells the agent when to enable the hub and search past sessions.

## Why use it?

| You want to... | Use this package because... |
|---|---|
| Find the session where you solved something | `/session-search <query>` searches a local FTS5 index covering titles and a bounded excerpt of each conversation, including both the start and the end. |
| Pick up work that started in another tool | `Enter` loads that session's conversation into the current chat. Recent turns arrive verbatim, older ones condense to one line, tool output compresses to short previews, and anything omitted is counted rather than hidden. |
| Read an old conversation without paying for it | `v` opens the full transcript in a read-only viewer. Zero tokens, zero writes. |
| Resume in the tool that owns the session | `n` shows the exact command and where its verification comes from, then asks before launching anything. |
| Let the agent search your history itself | `session_hub_search` finds sessions; `session_hub_context` loads one session's context document so the agent can actually continue it. |
| Hand a session to a fresh Pi thread for review | `h` puts an `Imported Session Handoff` draft in the editor so you can read and edit it before sending. |

## Choose a viewer

| Mode | Start | Best for |
| --- | --- | --- |
| Pi terminal | `alt+r` or `/session-hub` | Search and continue work inside Pi |
| Standalone Web Viewer | `npm run web` from this checkout | Read Markdown/math, navigate questions and inspect tool calls without sending context to an LLM |
| VS Code Remote SSH | Install the VSIX from `vscode-extension/` | Read in editor tabs and resume in native VS Code terminals, without HTTP/port forwarding |

The additional Web and VS Code viewers in this fork are available in this checkout. The npm/gallery links
refer to the upstream package; do not assume an upstream npm release includes
these additions until a corresponding release is published.

## Install

```bash
# From npm
pi install npm:pi-session-hub

# Project-local
pi install npm:pi-session-hub -l

# This fork from git
pi install git:github.com/chthub/pi-session-hub

# Local checkout, run from this package directory
pi install .
```

Try it without installing:

```bash
pi -e /path/to/pi-session-hub
```

## Quick start in Pi

1. Install the package and start Pi in any project.

2. Open the hub:

   ```text
   alt+r
   ```

   Or type `/session-hub`, or `/hub`. The hub replaces Pi's UI area rather than floating over the chat. For a true alternate-screen takeover, set Pi's own `tuiMode` to `"fullscreen"` in `~/.pi/agent/settings.json`.

3. The first run indexes your harnesses without a default session-count cap (including stores with more than 2,000 sessions). Explicitly capped or incomplete scans preserve undiscovered index entries; only complete scans remove vanished sessions. Scan time depends on store size and filesystem speed. Later scans still walk directories and check file size/modification time, but Pi, Claude Code, Codex and JCode reuse unchanged index entries without reading or parsing their source content. OpenCode and Crush continue to read their databases on each scan; an explicit force reindex also rereads every source. Existing indexes upgrade automatically; this reader update reparses older cached file metadata once, even if source size/time is unchanged. If multiple files share a session ID, older indexes may need a one-time read to associate those source paths with the session before they can be reused.

4. Pick a session and press `Enter`. The conversation is loaded into the current chat:

   ```text
    imported transcript  ◆ JCode  102/804 messages  ·  ~8,172 tokens
    source: ~/.jcode/sessions/session_example.json
    - Original objective: implement the billing endpoint and its regression tests
    click to expand imported transcript (fullscreen) · ctrl+o toggles all expandable output
   ```

   The snippet above is an illustrative example, not a real transcript. Just type what you want to do next. The cost is reported every time. In fullscreen mode, click the expand/collapse hint to toggle this import; in either terminal mode, use Pi's expansion shortcut (default `Ctrl+O`) to toggle all expandable output. The hint follows your configured shortcut. Expansion displays the whole budgeted import, including lines beyond the first 300; the source transcript's import limits still apply.

5. To ask the agent directly instead, just ask. It has the tools:

   ```text
   Where did I work on the language switcher?
   ```

## VS Code Remote SSH

Build the additional workspace extension from this checkout:

```bash
npm ci --prefix vscode-extension
npm run package --prefix vscode-extension
```

1. Connect to the Linux server with VS Code Remote SSH and open your project.
2. Use **Install from VSIX…** to install `vscode-extension/pi-session-hub-vscode-0.1.2.vsix` on the **remote SSH host**.
3. Open **Session Hub** in the Activity Bar. The sidebar groups current-project, unscoped and other-project history; multi-root workspaces are supported. `sessionHub.sidebar.density` selects **comfortable** (default: title above, time below) or **compact** (one 24px row with a short time label). Official harness icons sit beside the title. Unstarred rows reveal their star button on hover or keyboard focus; starred rows retain a colored, filled star and are pinned above ordinary sessions within their project group. Both sections retain newest-first order; unstar restores normal chronological placement. Pinning happens before sidebar pagination.
4. Click a session to read it in an editor tab: Markdown, local KaTeX, user-message outline, raw/rendered toggle and grouped tool activity use the shared Web Viewer UI.
5. Choose **Resume in terminal**, confirm, and continue in a native VS Code terminal running the original Pi/Claude/etc TUI. The source-backed cwd takes precedence; no session-store parent or workspace cwd is guessed.
   To start a blank conversation instead, click **+** beside the refresh button and pick a harness. Only CLIs found on `PATH` are offered, and Pi appears once per configured Pi environment (`PI_CODING_AGENT_DIR` is set explicitly). The terminal starts in the workspace folder; multi-root workspaces ask which folder.
6. Refresh the sidebar when source history changes. Each group initially shows 100 sessions; **Load more** reveals older entries without limiting the index. Context menus offer Open, Resume, Copy Session ID (namespaced UID), and star/unstar for important sessions. Stars persist in VS Code's extension-owned storage, not in the source transcripts or shared session index.

All extension-generated UI is English, including the reader, navigation, confirmations and tool labels; original titles, transcript content and user-configured profile labels are preserved. The standalone HTTP viewer keeps its Chinese defaults.

Click the **magnifier left of +** to reveal the compact search panel; it starts collapsed. A row of harness icons above the input immediately filters both the list and subsequent searches; **All harnesses** restores every source. The selected icon is highlighted, labeled on hover and keyboard accessible. Search defaults to **User prompts**, with **User + assistant** and **All content, including tools** scopes. Clicking the magnifier again or the panel's close button clears the filter and hides the panel. Search uses bounded, role-separated local excerpts, not lossless transcripts; titles and metadata do not count as user prompts. Matching groups expand automatically, with project grouping, star pinning and pagination preserved. While open, the query and harness selection survive Webview recreation and index refresh. Enter searches immediately; Escape clears the query. Pi and standalone Web search defaults are unchanged.

Click anywhere on a session card, including second-row whitespace, to open it; the star remains an independent action. Relative timestamps stop at **3 days ago**; older records show a local **YYYY-MM-DD** date.

Session tab labels limit the prompt/title to 20 Unicode characters, using `…` for long titles. Sidebar tooltips and the transcript retain the full title, and no editor tab-sizing settings are changed.

The transcript toolbar includes **Export PDF** beside **View raw text**. It saves the recovered conversation, Markdown, math and collapsed tool-activity summaries into the current workspace root without changing source history. Multi-root workspaces ask for a folder; with no workspace, a folder picker is shown. Filenames are unique and existing files are never overwritten. Over Remote SSH, the file is saved on the remote host. Export needs Chrome, Chromium or Edge on that host (detected automatically, or set `CHROME_BIN`); only export launches a managed local headless browser, with no uploaded content or HTTP server. Temporary files are cleaned on success or failure. Consecutive tool records show only call/output counts and message ranges; arguments, call IDs, commands and output bodies are omitted even if expanded in the reader. Existing recovery limits and redaction still apply.

The reader initially matches the VS Code editor palette (not the OS theme), paints the host background before shared styles load, and retains its page while switching tabs. Manual reader theme overrides still work. Native Webview reveal behavior needs live VS Code verification.

No localhost server, browser window or port forwarding is used for reading. VS Code
1.99+ and a workspace extension-host runtime with Node 22.5+ / `node:sqlite`
are required; agent CLIs must be available in the remote PATH. Untrusted and
virtual workspaces are not supported. The standalone browser mode and Pi
`/session-hub` remain available: this is an additional host, not a replacement.

To update an existing same-version VSIX, reinstall it with `--force` from the Remote SSH terminal, then reload the VS Code window:

```bash
code --install-extension vscode-extension/pi-session-hub-vscode-0.1.2.vsix --force
```

The Remote SSH workflow has also been manually tested. Automated extension tests
still mock VS Code APIs; they do not replace live terminal acceptance. See
[setup, security boundaries and the manual acceptance checklist](vscode-extension/README.md).

## Pi environment configuration

This user-level configuration is shared by the Pi and VS Code hosts:
`~/.pi/agent/pi-session-hub/config.json`. It contains directory metadata only,
not credentials or shell commands. For example:

```json
{
  "piEnvironments": [
    { "id": "default", "label": "Pi", "agentDir": "~/.pi/agent" },
    { "id": "work", "label": "Pi Work", "agentDir": "~/.pi/agent-work" }
  ]
}
```

- IDs and configuration directories must be unique; labels are optional. `agentDir` accepts an absolute path or `~/`.
- Resume matches saved system Context paths against this list and explicitly sets `PI_CODING_AGENT_DIR`. Models, user messages, tool outputs and shared `sessions` symlinks are not account identity evidence.
- Missing, conflicting, malformed or truncated evidence prompts for a profile. A missing detected directory or invalid configuration is an error, not a silent switch to another account.
- No private profile names are built into the extension. Without this file, only the standard Pi directory is offered. Changes reload on the next Resume.
- Hub never reads `auth.json`, copies tokens or rewrites the original transcript. Restoring a directory does not guarantee that its credentials are still valid or its models are available.
- `piEnvironments` selects Pi launch environments; it does not expand Pi historical scan locations or execute shell aliases. Keep your actual profile list outside the repository.

### Codex history directories

The same configuration accepts an optional `codexHomes` list:

```json
{
  "codexHomes": ["~/.codex", "~/.codex-work"]
}
```

Merge this field with any existing `piEnvironments`; do not replace your Pi settings. Each entry is a Codex **home**, not a `sessions` directory. Hub scans `<home>/sessions` across all entries. Omission defaults to `~/.codex`; an explicit nonempty list replaces the default, so include it if you want both stores. Absolute and `~/` paths are supported; duplicate normalized paths, unknown keys and credential-like paths are rejected. Configuration is reread on refresh and Resume, without recompiling the extension.

Resume uses the indexed source path to select the matching configured home, explicitly sets `CODEX_HOME`, and keeps the source-backed cwd. Missing, unconfigured or symlink-escaped sources cannot choose another account. Hub never reads credentials or changes source files. Copies with the same Codex session ID share one indexed UID, rather than becoming separate accounts/sessions. This option does not add profile choices to the blank-new-session picker.

## Standalone Web Viewer

The Web Viewer runs independently of Pi. From a checkout:

```bash
npm install --legacy-peer-deps
npm run web
# Choose another port, or use 0 for an available port:
npm run web -- --port 43124
```

When an installed version includes this CLI, use `pi-session-hub-web [--port 43123] [--no-open]`.
No Pi process is required. Startup scans the same harnesses and prints a URL
such as `http://127.0.0.1:43123/#token=...`. If `$BROWSER` is available (for example,
in a VS Code/Cursor remote terminal), it asks that helper to open the full URL
in your computer's external browser. Otherwise it prints manual instructions.
Use `npm run web -- --no-open` to disable the opening request. A failed opening
request does not stop the server.
Open the **complete URL**, keep it private, and stop the server with `Ctrl+C`.
The URL fragment is removed after the page stores the token for that browser tab.
A server restart generates a new token; open its new link. Refreshing the browser
loads UI changes; changes to the server or adapters require stopping with `Ctrl+C`
and restarting `npm run web`.

The viewer supports:

- Session lists with pagination, FTS search and harness filtering.
- Read-only recovered transcripts with Markdown, inline `$x^2$` and display
  `$$...$$` math, including multiline display equations. Code blocks, inline code
  and tool results stay literal. Escape ordinary dollar signs as `\$`.
- A three-pane reading layout: sessions, conversation and an **always-visible
  user-message outline**. Click any question to jump, filter the outline by its
  full text, or move to the previous/next question. The current question follows
  your scroll position, including while reading the assistant's reply.
- On narrow screens, sessions move into a drawer and the user-message outline
  stays visible below the reading pane, with its own scroll area.
- Distinct user/assistant cards, compact session metadata, a sticky reading
  toolbar and a light/dark theme switch. Connection status lives in a compact
  top bar rather than a separate banner, leaving more height for the transcript.
  Agent replies and tool activity are indented beneath full-width user messages;
  tool-output collapse boxes are narrower and more compact. Consecutive tool
  calls/results share one collapsed group; user or assistant prose ends the group.
  Expand it to read each call's tool name, source arguments and command/argv
  fields, followed by its output in recorded order. Call IDs are shown when the
  source provides them. Missing arguments are labelled rather than inferred.
  Parameters and commands are read-only text, never executable UI actions.
- **Export PDF** beside the raw-text toggle in the transcript toolbar saves the recovered conversation as a paginated PDF in the directory where the standalone viewer was started. It runs a local headless Chrome/Chromium/Edge (or `CHROME_BIN`), with offline Markdown/math rendering, collapsed tool-activity summaries and redaction; tool arguments, commands and output bodies are not printed. It does not download to the client browser; for a remote server, the path shown is remote. Export is an explicit file write, not a source-history modification.
- Raw text (without losing your reading position or closing expanded tool groups),
  jump-to-start/end and an explicit index refresh.
- Web-only reconstruction of tool activity across all six adapters; default
  TUI/context/handoff reads stay unchanged. Recovered **record** counts include
  individual calls/results and can exceed the source's message count.
- Visible scan/read errors, recovery counts and source fidelity notes. It uses
  the existing adapter limits, not an unlimited reader; search still covers
  only the indexed excerpts. Chinese labels in formulas are supported, including
  `\mathrm{计数}` and `\mathrm{训练集}`. Unsupported math shows a visible fallback.
- Local scripts, KaTeX CSS and fonts: no CDN requests, even when viewing formulas.

**Security:** the server binds only to `127.0.0.1`, with no public-bind option.
API requests require a random token, and Host/Origin checks reject foreign browser
origins and DNS rebinding. Transcript HTML is disabled, links are isolated,
remote images are not fetched, and KaTeX runs with `trust: false`. Text and metadata
pass through the existing best-effort secret redactor. This is not a sandbox
against other processes running as your own account; do not share the token.
No HTTP endpoint resumes sessions, executes tools or edits source transcripts.
Only the hub's own local index is updated.

### VS Code port forwarding and an external browser

1. Start the viewer **in the remote VS Code terminal** with `npm run web`.
   `$BROWSER` lets the client resolve the remote URL and request an external
   browser; simply clicking a terminal link may open VS Code's internal browser.
2. Keep the viewer's remote port forwarded in the **Ports** panel. The local port
   may differ from the remote port; the server accepts literal loopback addresses
   (`localhost`, `127.0.0.1`, `[::1]`) on any valid forwarded port.
3. If opening manually, copy the **local address from the Ports panel**, not
   necessarily the remote address printed by the server, and append the original
   `/#token=...`. For example, if remote `43123` maps to local `53123`, use
   `http://127.0.0.1:53123/#token=...`.

The token is removed from an opened tab's address bar and stored only in that
browser tab. Another browser does not inherit it: use the original startup token.
A refused connection means the local forwarding/listener is unavailable; a `403`
means Host/Origin was rejected; a `401` means the API token is missing or stale.

`localhost` on the remote machine is not `localhost` on your computer. Standard
trusted SSH forwarding also works with different local/remote ports. Do not expose
the viewer through a public proxy. When a compute allocation ends, its viewer
process ends too.

## Keyboard reference

Press `?` inside the hub for this list.

| Key | Action |
|---|---|
| `↑` `↓`, `j` `k` | Move the selection |
| `PageUp` `PageDown` | Jump a page |
| `Home` `End` | First or last session |
| `Tab` | Switch between the list and the transcript pane |
| `Enter` | Load this session's context into the current chat |
| `v` | Read the full transcript (read-only, no tokens) |
| `o` | Open in place: switch Pi to that Pi session |
| `h` | Handoff draft in the editor, to review before sending |
| `n` | Reopen the session in its original harness |
| `/` | Search titles, previews, projects and models |
| `f` | Filter by a touched file path |
| `p` | Cycle the project/repo filter |
| `0`–`6` | Filter by harness (`0` clears) |
| `r` | Reindex every harness |
| `?` | Keyboard reference |
| `Esc`, `q` | Close |

Harness markers are plain Unicode, not emoji: `π` Pi, `✻` Claude Code, `⬡` Codex, `⌘` OpenCode, `❯` Crush, `◆` JCode, `△` Antigravity. Set `PI_SESSION_HUB_ASCII=1` for plain ASCII markers on terminals whose font has no symbol coverage.

## How much context `Enter` loads

Loading an entire conversation would be wasteful, and the cost would grow without bound as sessions get longer. The context is therefore **tiered, with a hard budget**:

| Tier | Contents | Cost |
|---|---|---|
| 1. Header | objective, repo, model, files changed and read, commands run, tool usage | ~1k characters, always included |
| 2. Recent tail | the last turns **verbatim**, because that is what you continue from | up to 26k characters |
| 3. Earlier | one line per older message, so the shape of the conversation survives | remainder |
| 4. Omitted | a count, never silence | 0 |

Measured on real sessions with the default 40k-character budget (~10k tokens):

| Session | Source messages | Verbatim | Condensed | Omitted | Cost |
|---|---|---|---|---|---|
| JCode, i18n work | 804 (102 with text) | 73 | 29 | 0 | ~8.2k tokens |
| Pi, a long refactor | 413 (291 with text) | 111 | 69 | 111 | ~9.8k tokens |
| Claude Code, a debug session | 49 (6 with text) | 6 | 0 | 0 | ~2.9k tokens |

Two decisions make that affordable:

- **Tool output is compressed to a short preview in every tier.** Measured here, tool output was 90% of the bytes in a 291-message session and is the least useful part for resuming work.
- **The tail is protected, not the head.** When the budget runs out, the *oldest* messages condense or drop, and the document says how many. Losing the tail is what would make continuation fail.

Tune the ceiling in `~/.pi/agent/settings.json`:

```json
{
  "sessionHub": {
    "contextChars": 40000
  }
}
```

It is a ceiling, not a target: a short session costs far less. For a zero-token look at any session, use `v`.

## The two rules

### Source history is never modified while browsing or exporting

Index writes stay under `~/.pi/agent/pi-session-hub/`; VS Code stars use extension-owned storage. Explicit **Export PDF** writes a new PDF into the host-selected workspace directory and uses private temporary browser files, which are removed afterward. Every harness store is opened read-only, including the SQLite databases. The acceptance suite fingerprints every external store before and after a full scan and fails if anything changed.

### External sessions are never disguised as Pi sessions

An external conversation is **never** converted into a Pi session file that pretends Pi created it. There are exactly two paths:

- **Native resume** (`n`): reopen the session in its own harness, using its own command. Every command states its verification basis in the confirmation dialog (`cli-help` means the flag is documented in that tool's own `--help`). Claude sub-agent transcripts and read-only Antigravity IDE exports cannot be resumed directly.
- **Cross-harness handoff** (`h`, or `Enter` for context loading): the conversation arrives in a new message explicitly labelled as imported, naming the source harness, session id and path.

Context loading is generated locally and deterministically. No LLM, no network, no uploading transcripts anywhere. Fields the source format cannot supply are written as `not available` rather than guessed.

## Supported harnesses

| Harness | Store | Format | Native resume |
|---|---|---|---|
| Pi | `~/.pi/agent/sessions/--<cwd>--/*.jsonl` | JSONL tree v3 | `pi --session <path>` |
| Claude Code | `~/.claude/projects/<slug>/*.jsonl` | JSONL (undocumented) | `claude --resume <uuid>` |
| Codex | Configured `codexHomes` + `/sessions/YYYY/MM/DD/rollout-*.jsonl` (default `~/.codex`) | JSONL (undocumented) | `CODEX_HOME=<source home> codex resume <id>` |
| OpenCode | `~/.local/share/opencode/opencode.db` | SQLite | `opencode --session <id>` |
| Crush | `~/.crush/crush.db` | SQLite | `crush --session <id>` |
| JCode | `~/.jcode/sessions/*.json` | JSON | `jcode --resume <id>` |
| Antigravity | `~/.gemini/{antigravity-cli,antigravity,antigravity-ide}/conversations/*.trajectory.json` | [agy-reader](https://github.com/mjacobs/agy-reader) JSON export | `agy --conversation <id>` for CLI sessions with a single recorded local workspace and a native session file |

The VS Code extension [imports Antigravity history automatically](vscode-extension/README.md#导入-antigravity-历史) from private copies of its local session files. Other hosts read the shared cached exports and any manually exported JSON files. The importer uses native conversation titles and parent links when available. A conversation stays keyed by its UUID across context compactions; child agents are omitted. Selecting Antigravity in the VS Code sidebar shows all projects together.

Each harness gets its own adapter. A missing, empty or unreadable store degrades to a specific message ("no store at ...", "cannot read ...") instead of an empty list, and one broken adapter never takes down the others.

Adding a harness means adding one file under `src/adapters/` that implements `SessionAdapter` and registering it in `src/adapters/registry.ts`.

## Search

`/session-search <query>` and the `session_hub_search` tool both use a local SQLite FTS5 index.

- bare terms use prefix matching, so `pliego` matches `pliego-prod`
- `"exact phrase"` matches phrases
- `-term` excludes

Pi startup (including subagents) only registers Hub commands/tools; it does not open, migrate, or scan the index. Enabling history tools also does not open it. The first history query or browser action initializes the service; an empty index is then scanned as needed. Full-table FTS orphan repair runs only after a complete, uncapped, successful index refresh, never when opening an index. Ordinary updates/deletions maintain their own FTS records, and searches reject orphan UID/rowid mismatches while repair is pending.

The index stores each session's title, metadata and a bounded excerpt of the conversation (20k characters, sampled from both the start and the end). It is a second local copy of some conversation text: if you back up `~/.pi`, the index goes with it. Delete `~/.pi/agent/pi-session-hub/index.sqlite` to remove it; it is rebuilt on the next scan.

## Failure behaviour

Two failure modes are explicitly designed against, because both are worse than a crash:

- **A failed read is never reported as "no sessions".** Reads throw, and the error is surfaced in the UI and in tool results. An unreadable index and an empty index are different messages.
- **A failing adapter never deletes data.** Sessions are only dropped from the index for harnesses that were actually read successfully this pass, so one transient failure cannot wipe that harness's history.

Both are covered by regression tests.

## Privacy

- The index is local: `~/.pi/agent/pi-session-hub/index.sqlite`.
- Credential stores are never read. `auth.json`, `.credentials.json`, `.env`, `request_dump_*` and similar are denied by name before any open is attempted.
- Transcript text passes through a best-effort redactor (Bearer tokens, `sk-` keys, JWTs, assignments and quoted JSON credential fields) before indexing, handoff or Web display. This does not guarantee detection of every possible secret.
- Indexing and searching never contact external services. The optional Web Viewer serves records over authenticated loopback HTTP only.

## Architecture

```
extensions/session-hub.ts   command, shortcut, tool and renderer wiring
src/core/                   shared service: index/registry ownership, UID resolution, refresh
src/adapters/               one read-only adapter per harness, exact indexed-source reads
src/index/                  local SQLite + FTS5 index, incremental scan
src/context.ts              tiered, budgeted transcript context
src/handoff.ts              deterministic handoff document
src/native.ts               resume descriptions + legacy Pi detached launcher
src/security.ts             path guards and secret redaction
src/tui/                    full-screen hub and transcript viewer
src/web/                    HTTP host, safe Markdown/math, shared UI + transport boundary
vscode-extension/           remote workspace sidebar/editor webviews, native terminal launcher
bin/web.mjs                 independent Web Viewer CLI
skills/session-hub/         agent-facing skill
```

Verified against the running binary rather than assumed:

| API | Visible in transcript | In LLM context |
|---|---|---|
| `pi.sendMessage` | yes | yes |
| `pi.appendEntry` | yes | no |
| `ctx.sessionManager.appendCustomMessageEntry` | no | yes |

`pi.sendMessage` is the only one that does both, and it lives on the extension API rather than the command context, so it also works from a keyboard shortcut.

## Development

**Building `agy-reader` with Intel Classic on the PATH:** If `CC` points to Intel Classic `icc`, use `CC=/usr/bin/gcc CXX=/usr/bin/g++ go build ./cmd/agy-reader` in the `agy-reader` checkout (or prefix `go install` the same way). Go probes the C compiler with `-### -x c -c -`. Classic `icc` ignores the unsupported `-###` flag and compiles empty stdin, leaving `iccsTdIn*.o` in the working directory on each probe. A local build reproduced 112 empty objects and a cgo failure; GCC built successfully without leaving any. These files are disposable, not Session Hub build inputs.

```bash
node test/scan.mjs         # isolated incremental-scan regression tests
node test/lifecycle.mjs    # init/close races, failure retry, concurrent migrations, deferred FTS repair
npm run test:startup       # actual Pi RPC startup, no model calls; requires Pi on PATH
node test/smoke.mjs        # exercise every adapter against real stores
npm test                  # synthetic acceptance + scan/service/workspace/Pi-environment/Pi-host suites
npm run test:vscode       # compile/build + host/protocol/PDF export; requires a local browser
npm run test:real         # opt-in legacy acceptance against real stores
npm run test:web          # synthetic HTTP/security/math/PDF/CLI checks; requires a local browser
npm run test:web:browser  # optional real browser checks; requires Chrome or CHROME_BIN
npm run test:pdf          # PDF rendering/safety/persistence; requires Chrome or CHROME_BIN
```

The startup test uses isolated synthetic settings and a 4,000-session synthetic index. It measures three paired RPC `get_state` readiness samples with and without the Hub extension and asserts startup neither creates nor modifies the index. It sends no prompt. Use `PI_BIN` to select Pi, `HUB_STARTUP_ROWS` to change fixture size, and `TMPDIR` to place fixtures on the filesystem being measured (e.g. NFS). `node test/startup.mjs --benchmark` reports timings without enforcing the lazy-start assertions, for comparison with older implementations.

The Web tests use temporary, synthetic homes and fake credential values; they do
not require or publish real transcripts. PDF export checks need Chrome, Chromium or Edge installed on the test host (or `CHROME_BIN`). The real-renderer `test:pdf` fixture defaults to `/usr/bin/google-chrome`; set `CHROME_BIN` explicitly on other platforms or when using Chromium/Edge. The browser suites also accept `CHROME_BIN`. Browser tests use Chrome's debugging
protocol, including a different-port forwarding fixture. Screenshots are optional:
set `WEB_SCREENSHOT`, `WEB_SCREENSHOT_AGENT` or `WEB_SCREENSHOT_MOBILE` to an output
path outside the repository. Never commit real-session captures or debug logs.

Regenerate the synthetic VS Code README preview with `node bin/render-vscode-preview.mjs`
(Chrome or `CHROME_BIN` required). It uses example content, not local session stores.

The default acceptance suite now uses isolated synthetic homes, preserving its
original assertions with deterministic search, long-session and subagent fixtures.
`npm run test:real` retains the opt-in real-store checks; those still depend on
historical search terms, harness availability and scan timing, and active sessions
can change fingerprints during a run. Do not interpret these environmental
failures as an isolated read-only regression.

The acceptance suite runs against synthetic primary and foreign homes, and asserts among other things: index counts equal detected counts, FTS rows equal session rows with no orphans, uids are unique, the context stays inside its budget regardless of session length, the handoff contains every required field, unavailable fields are reported honestly, all six adapters detect, index, search and read a home this project has never seen, and no external store file is modified.

`test/tools/screen.py` reconstructs a screen from a raw ANSI capture, and `test/tools/png.py` renders one to PNG with font fallback. Both exist because stripping escape codes from a full-screen TUI produces a misleading picture.

## Publishing

The [Pi package gallery](https://pi.dev/packages) indexes npm automatically: it lists every package tagged with the `pi-package` keyword. There is no submission form, no review, and no repository template to follow. Once published, the package has its own page at [pi.dev/packages/pi-session-hub](https://pi.dev/packages/pi-session-hub).

```bash
npm login
npm publish
```

**`npm login` alone is not enough.** npm requires a second factor to publish, and a web-login session cannot satisfy it, so the upload is rejected:

```text
403 Forbidden - Two-factor authentication or granular access token with bypass 2fa
enabled is required to publish packages.
```

Create a **granular access token** at [npmjs.com/settings/&lt;user&gt;/tokens](https://www.npmjs.com/settings) with **Bypass two-factor authentication** checked (it is **unchecked by default**, which is the easy mistake) and **Read and write (publish and stage)** on all packages, then:

```bash
npm config set //registry.npmjs.org/:_authToken npm_...
npm publish
```

Or enable 2FA on the account and publish with `npm publish --otp=<code>`.

Two things worth knowing:

- A token can authenticate (`npm whoami` works) and still be unable to publish, because the bypass flag is missing. `npm token list` labels it a "Publish token" either way, so the label is not proof that the bypass is on.
- npm is removing direct publish from bypass-2FA tokens in **January 2027**. After that, automated publishing has to move to [trusted publishing](https://docs.npmjs.com/trusted-publishers) (OIDC) or [staged publishing](https://docs.npmjs.com/staged-publishing).

The gallery's browsable list is a periodic snapshot sorted by download count, so a brand-new package appears in the list only after the next rebuild, while its detail page works immediately.

To ship a change, bump `version` and publish again. Before publishing, verify the artifact rather than the repo:

```bash
npm pack --dry-run
npm pack && tar xzf pi-session-hub-*.tgz && pi -e ./package
```

## Limitations

- **Claude Code and Codex formats are undocumented.** Parsers are defensive and degrade to filename-derived metadata rather than throwing, but a format change may cost fields until the adapter is updated.
- **Crush does not record a session working directory**, so those sessions show no repo and cannot be filtered by project.
- **Claude sub-agent transcripts** are indexed (they contain real work) but marked as not resumable and carry their parent session id in the notes.
- **Large files are streamed, not cut off at 64 MiB**: JSONL sources are scanned through their end; JCode JSON is parsed one message at a time. A single source record/value still has a 64 MiB guard. Oversized or malformed JSONL records are reported and skipped while later records remain readable; invalid or oversized monolithic JSON values cause that source read to fail. Rendered transcripts retain up to 8,000 blocks / 8 Mi characters, preserving the opening three blocks and the latest tail when middle blocks must be omitted. Fidelity notes report omissions; individual prose/tool blocks remain clipped to 4k–8k characters. The viewer is a bounded recovery, not a lossless source copy.
- **Search covers a bounded excerpt**, not the entire history of a very long session. Phrases from beyond the sampled window will not match.
- Both interface previews use synthetic data. The first image is a simulated VS Code window; the second is the Pi terminal UI captured from a synthetic home directory. Neither image contains personal conversation history.

## Contributing

Keep user-facing claims tied to source. If you change adapters, the context budget, search behaviour or the TUI, update this README in the same change and run `node test/acceptance.mjs`.

Adding a harness: implement `SessionAdapter` in `src/adapters/<name>.ts`, register it in `src/adapters/registry.ts`, add a badge in `src/tui/badges.ts`, and extend the portability section of the acceptance suite with a fixture for that harness.

## License

[MIT](LICENSE)

The simulated VS Code preview uses Microsoft's [Codicons settings-gear icon](https://github.com/microsoft/vscode-codicons/blob/8853e0b1b0e2058b099fde515d5f1f478db2f8e1/src/icons/settings-gear.svg) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), resized and rendered in gray for the mock window. Harness artwork retains its [original owners' terms](vscode-extension/media/harness/SOURCES.md).
