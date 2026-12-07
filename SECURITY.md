# Security Policy

## Supported Versions

Security fixes are applied to the latest released minor version of **Find My Skill**:

| Version | Supported |
| :--- | :---: |
| `1.1.0` (latest) | ✅ |

## Security Posture

- **Local-first & zero telemetry:** No analytics, tracking beacons, or third-party data collection. Network calls go solely to GitHub public APIs (and optionally authenticated GitHub search only when you explicitly set `GITHUB_TOKEN`).
- **Read-First review gate:** Enabled by default so third-party `SKILL.md` files and bundled scripts are inspected before installation.
- **Static security scanner:** Flags shell execution patterns, exfiltration hints, obfuscated payloads, and risky instructions before install.

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately via GitHub Security Advisories:

- https://github.com/oguzhan-yildirim/find-my-skill/security/advisories/new

Please include:
- A clear description of the vulnerability and potential impact.
- Minimal reproduction steps or a proof-of-concept fixture.
- Your Node.js version and host client (Claude Code, Antigravity, Cursor, Codex, or CLI).

You can expect an acknowledgement within **72 hours** and a coordinated fix + advisory once verified.
