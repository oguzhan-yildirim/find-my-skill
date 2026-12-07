# Changelog

All notable changes to **Find My Skill** are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
