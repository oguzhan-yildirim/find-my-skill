---
name: find-my-skill
description: >-
  Search GitHub for AI Agent Skills (SKILL.md repositories and multi-skill hubs),
  browse trending skills by category, inspect SKILL.md content with an automated
  security/risk audit, and install skills directly into Antigravity, Claude Code,
  Cursor, or Codex. Use whenever the user asks to find, discover, browse, audit,
  compare, or install skills from GitHub.
---

# Find My Skill

Use the `find-my-skill` MCP tools to help users discover, audit, and install AI
agent skills directly from GitHub instead of manually browsing repositories.

## Available MCP Tools

1. **`open_skill_finder`** — Launches the interactive Find My Skill explorer UI
   (side pane / sidebar / inline) with trending skills, curated multi-skill hubs,
   category filters, installed skills, and live GitHub search. Call this when the
   user asks to browse, explore, or open Find My Skill.
2. **`search_github_skills`** — Searches GitHub repositories and curated skill
   hubs for skills matching a query, category, sort order (`stars`, `updated`,
   `relevance`), or target agent (`antigravity`, `claude`, `cursor`, `codex`).
3. **`list_repo_skills`** — Lists every individual `SKILL.md` inside a GitHub
   repository (such as `anthropics/skills`, `obra/superpowers`,
   `mattpocock/skills`, or `sickn33/agentic-awesome-skills`).
4. **`inspect_github_skill`** — Fetches the full `SKILL.md` content, parsed YAML
   frontmatter, companion file tree, and runs a static security & risk scan
   (flagging piped remote execution, destructive commands, secret/env harvesting,
   obfuscated payloads, and prompt-injection patterns).
5. **`install_github_skill`** — Downloads a skill's `SKILL.md` and companion
   files safely into the requested agent's skills directory (`antigravity`,
   `claude`, `cursor`, `codex`, or `project`).
6. **`list_installed_skills`** — Lists skills currently installed across the
   user's local agent directories.

## Recommended Workflow

1. **Discover**: Call `search_github_skills` with the user's topic or call
   `open_skill_finder` when they want to browse visually.
2. **Drill into hubs**: If a result is a multi-skill collection repo, call
   `list_repo_skills` so the user can pick the exact skill they need.
3. **Audit before installing**: Always call `inspect_github_skill` before
   installing an unfamiliar community skill. Highlight any `CAUTION` or `REVIEW`
   security findings clearly before writing files to disk.
4. **Install cleanly**: Call `install_github_skill` with the user's chosen target
   (default: `antigravity`, which installs into `~/.gemini/config/skills/<slug>`).
   Remind the user that newly installed Antigravity skills become available on
   the next turn.
