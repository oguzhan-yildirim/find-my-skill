# Changelog

All notable changes to **Find My Skill** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.1] - 2026-12-20

### Added
- **Official MCP Registry manifest (`server.json` & `mcpName`):** Added `server.json` and `"mcpName": "io.github.oguzhan-yildirim/find-my-skill"` in `package.json`, validated against `https://registry.modelcontextprotocol.io` (`mcp-publisher validate`) and bundled in npm tarballs.

### Changed & Hardened
- **Strict default-deny gating for internal `app_*` UI bridge tools:** All 8 `app_*` interactive UI tools (including mutating `app_uninstall_skill` and `app_save_settings`) are now disabled by default unless the MCP client advertises the `io.modelcontextprotocol/ui` extension capability, identifies as a known MCP App host (`antigravity` or `find-my-skill`), or sets `FIND_MY_SKILL_FORCE_APP_TOOLS=1`. Headless and terminal MCP clients now see only the 6 public tools, eliminating unnecessary mutating UI bridge exposure and reducing per-turn schema overhead.
- **Polished MCP Tool Definitions (TDQS):** Upgraded titles, non-overlapping descriptions, Zod input parameter descriptions (formats, defaults, constraints), and MCP `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) across all 6 public tools and 8 `app_*` UI bridge tools.

## [1.1.0] - 2026-12-06

### Added
- **Read-First Review Gate (enabled by default):** Requires inspecting `SKILL.md` and any bundled companion files before installation is unlocked in the UI or MCP install flow.
- **Companion Script Inline Code Viewer:** Preview bundled `.sh`, `.py`, `.js`, `.ts`, and config files directly inside the inspector before writing anything to disk.
- **`--dry-run` preview mode** for CLI and MCP installation to inspect target paths and diffs without touching the filesystem.

## [1.0.0] - 2026-12-05

### Added
- Hybrid GitHub `SKILL.md` discovery (zero-token public GitHub API + curated skill hubs + optional `GITHUB_TOKEN` code search).
- Static security and risk audit for `SKILL.md` instructions and bundled helper scripts.
- Multi-agent installer targeting Antigravity, Claude Code, Cursor, Codex, and project-local skill directories.
- Interactive MCP App UI (single-file Vite bundle) and standalone `esbuild` stdio server/CLI (`dist/server.js`).
