<p align="center">
  <img src="assets/logo.svg" alt="Find My Skill Logo" width="96" height="96" />
</p>

<h1 align="center">Find My Skill</h1>

<p align="center">
  <strong>Stop hunting GitHub for <code>SKILL.md</code> files manually.</strong><br/>
  Discover, security-audit, preview, and one-click install AI Agent Skills directly inside <strong>Antigravity</strong>, <strong>Claude Code</strong>, <strong>Cursor</strong>, and <strong>Codex</strong>.
</p>

<p align="center">
  <a href="https://github.com/oguzhan-yildirim/find-my-skill/actions/workflows/ci.yml"><img src="https://github.com/oguzhan-yildirim/find-my-skill/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/oguzhan-yildirim/find-my-skill/releases"><img src="https://img.shields.io/github/v/release/oguzhan-yildirim/find-my-skill?style=flat-square&color=4f6ef7" alt="Latest Release" /></a>
  <a href="https://www.npmjs.com/package/find-my-skill"><img src="https://img.shields.io/npm/v/find-my-skill?style=flat-square&color=cb3837&label=npm" alt="npm" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-4f6ef7?style=flat-square" alt="MIT License" /></a>
  <a href="https://glama.ai/mcp/servers/oguzhan-yildirim/find-my-skill"><img src="https://glama.ai/mcp/servers/oguzhan-yildirim/find-my-skill/badges/score.svg" alt="Find My Skill on Glama" /></a>
  <a href="https://www.tensorblock.co/mcp/servers/github-oguzhan-yildirim-find-my-skill-bda96801"><img src="https://mcp-index.tensorblock.co/v1/servers/github-oguzhan-yildirim-find-my-skill-bda96801/badge.svg" alt="Indexed on TensorBlock MCP Index" /></a>
  <img src="https://img.shields.io/badge/MCP_App-SEP--1865-818cf8?style=flat-square" alt="MCP App" />
  <img src="https://img.shields.io/badge/Node-%3E%3D20-34d399?style=flat-square" alt="Node 20+" />
</p>

<p align="center">
  <img src="assets/preview.svg" alt="Find My Skill Read-First Security Audit and GitHub Discovery Preview" width="880" />
</p>

---

## Why Find My Skill?

The `SKILL.md` ecosystem across **Antigravity**, **Claude Code**, **Cursor**, and **Codex** has exploded to tens of thousands of repositories on GitHub — including massive multi-skill hubs like `anthropics/skills`, `obra/superpowers`, `mattpocock/skills`, `sickn33/agentic-awesome-skills`, and `rmyndharis/antigravity-skills`.

Finding a good skill manually usually means digging through GitHub search, guessing whether a repo has companion scripts, checking if it's safe to run, and manually copying folders into `~/.gemini/config/skills` or `~/.claude/skills`.

**Find My Skill** turns that whole workflow into a single interactive explorer, MCP server, and CLI:

- **Hybrid GitHub Discovery (Zero-Token Ready)** — Searches GitHub repositories and curated multi-skill hubs out of the box with local disk caching. Add an optional read-only GitHub token to unlock 5,000 req/hr and GitHub-wide `filename:SKILL.md` deep code search.
- **Interactive MCP App UI** — Launches right inside Antigravity as an inline card, side pane (`+` menu), or full-page sidebar view with automatic light/dark host theming.
- **Multi-Skill Hub Explorer** — Drill into collection repos (`anthropics/skills`, `obra/superpowers`, `sickn33/agentic-awesome-skills`, etc.) and filter individual `SKILL.md` entries in seconds.
- **Automated Static Security & Risk Audit** — Scans every `SKILL.md` and companion script (`.sh`, `.py`, `.js`, `.ts`, `.ps1`) *before* install for:
  - Pipe-to-shell remote execution (`curl | bash`, PowerShell `IEX`)
  - Destructive commands (`rm -rf /`, `rm -rf ~`)
  - Prompt-injection & stealth directives
  - Hidden zero-width / bidirectional Unicode characters
  - Credential harvesting patterns & privilege escalation (`sudo`, profile edits)
- **Read-First Safety Gate (`v1.1`, ON by default)** — Never blindly install unread skills. Cards open `SKILL.md` and companion files for review first, companion scripts (`.sh`, `.py`, `.js`, etc.) can be read inline inside the modal, and an explicit confirmation checkbox + **Dry-Run** preview let you verify exact destination paths and files before anything touches disk (power users can optionally toggle instant 1-click install in Settings).
- **Safe Multi-Agent Installer (`--dry-run` supported)** — Downloads `SKILL.md` plus companion scripts/templates with strict path-traversal protection directly into:
  - **Antigravity**: `~/.gemini/config/skills/<slug>`
  - **Claude Code**: `~/.claude/skills/<slug>`
  - **Cursor**: `~/.cursor/skills/<slug>`
  - **Codex**: `~/.codex/skills/<slug>`
  - **Project-local**: `./.agents/skills/<slug>`

---

## Quick Start

### 1. Google Antigravity Plugin (Full Interactive MCP App UI)

```bash
git clone https://github.com/oguzhan-yildirim/find-my-skill.git
cd find-my-skill
npm install
npm run build
npm run install:antigravity
```

Antigravity discovers the plugin automatically — no restart needed:
- Open **Find My Skill** from the left **Sidebar** or side pane **`+`** menu.
- Or ask in chat: *"Open Find My Skill and show me today's trending Playwright skills."*

### 2. Claude Code / Cursor / Codex (Universal MCP Server)

Add `find-my-skill` to your MCP config:

```json
{
  "mcpServers": {
    "find-my-skill": {
      "command": "npx",
      "args": ["-y", "github:oguzhan-yildirim/find-my-skill"]
    }
  }
}
```

Or run locally after building:

```json
{
  "mcpServers": {
    "find-my-skill": {
      "command": "node",
      "args": ["/absolute/path/to/find-my-skill/dist/server.js"]
    }
  }
}
```

### 3. Standalone CLI

```bash
# Browse trending AI agent skills on GitHub
node dist/server.js trending

# Search GitHub skills
node dist/server.js search "playwright"

# List individual SKILL.md files inside a multi-skill hub
node dist/server.js list anthropics/skills

# Preview + run static security audit
node dist/server.js inspect anthropics/skills skills/pdf/SKILL.md

# Preview planned files & security audit without writing anything to disk
node dist/server.js install anthropics/skills skills/pdf/SKILL.md --target=antigravity --dry-run

# Install directly into Antigravity (or --target=claude|cursor|codex|project)
node dist/server.js install anthropics/skills skills/pdf/SKILL.md --target=antigravity

# View all locally installed skills
node dist/server.js installed
```

---

## MCP Tools Reference

| Tool | Description |
| :--- | :--- |
| `open_skill_finder` | Launches the interactive Find My Skill UI (inline, side pane, or full-page sidebar). |
| `search_github_skills` | Searches GitHub skill repos & hubs by query, category, sort order, and agent compatibility. |
| `list_repo_skills` | Inspects a GitHub repo's git tree and extracts all `SKILL.md` entries and frontmatter summaries. |
| `inspect_github_skill` | Fetches `SKILL.md` + companion scripts, computes quality score, and runs the static security audit. |
| `install_github_skill` | Downloads and installs a skill folder safely into Antigravity, Claude Code, Cursor, Codex, or project. |
| `list_installed_skills` | Scans local agent skill directories and lists installed skills with provenance metadata. |

---

## Architecture

```mermaid
flowchart LR
  Host["Antigravity / Claude / Cursor / Codex"] <-->|MCP stdio| Server["Find My Skill MCP Server"]
  Host <-->|ui://find-my-skill/app.html| UI["Interactive React MCP App"]
  UI <-->|app.callServerTool| Server
  Server --> Discovery["Hybrid GitHub Engine\n(Curated + Repo Search + Code Search)"]
  Server --> Audit["Static Security & Quality Scanner"]
  Server --> Installer["Safe Multi-Agent Installer"]
  Discovery <--> Cache["Disk Cache & Config\n(0600 local token)"]
  Discovery <--> GH["GitHub REST & Raw APIs"]
  Installer --> FS["~/.gemini / ~/.claude / ~/.cursor / ~/.codex"]
```

---

## Optional GitHub Token (5,000 req/hr + Deep Code Search)

Find My Skill works immediately **without** any API key using public GitHub repository search, `raw.githubusercontent.com`, and local caching.

To boost your GitHub API rate limit from **60/hr → 5,000/hr** and unlock GitHub-wide `filename:SKILL.md` deep code search:
- Open **Settings** inside the Find My Skill UI and paste a read-only GitHub Personal Access Token, **or**
- Export `GITHUB_TOKEN=ghp_...` in your environment.

Tokens are stored locally with `0600` file permissions and are **never** exposed to the LLM context.

---

## Development

```bash
npm install
npm run typecheck   # Strict TypeScript check
npm run build       # Builds single-file dist/app.html + standalone dist/server.js
npm test            # Runs parser, security scanner, path-safety & MCP E2E tests
npm run install:antigravity
```

## Agent Toolkit Suite

Find My Skill is part of a 5-tool open-source suite for **Antigravity**, **Claude Code**, **Cursor**, and **Codex**:

- **[find-my-skill](https://github.com/oguzhan-yildirim/find-my-skill)** — Search, security-audit, preview, and 1-click install GitHub `SKILL.md` skills.
- **[mcp-xray](https://github.com/oguzhan-yildirim/mcp-xray)** — Measure MCP server token tax, startup latency, collisions, and tool-poisoning attacks.
- **[agent-blackbox](https://github.com/oguzhan-yildirim/agent-blackbox)** — Local-first AI session flight recorder, automatic secret redactor, and shareable HTML replay.
- **[skill-doctor](https://github.com/oguzhan-yildirim/skill-doctor)** — Catch contradicting rules (`AGENTS.md`, `CLAUDE.md`, `.cursorrules`), skill trigger collisions, and context bloat.
- **[mcp-switchboard](https://github.com/oguzhan-yildirim/mcp-switchboard)** — One-click MCP server profiles, dry-run diff previews, safe rollback backups, and cross-agent sync.

## License

MIT © 2026 [Oğuzhan Yıldırım](https://github.com/oguzhan-yildirim)
