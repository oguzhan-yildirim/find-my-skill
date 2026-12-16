import path from "node:path";
import { fileURLToPath } from "node:url";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { AgentTarget } from "../shared/types.js";
import { VERSION } from "../shared/version.js";
import { GitHubSkillClient } from "./github.js";
import { SkillInstaller } from "./installer.js";
import { createFindMySkillServer } from "./mcp-server.js";
import { PluginStorage } from "./storage.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function parseCliFlags(argv: string[]): {
  command?: string;
  positionals: string[];
  flags: Record<string, string | boolean>;
} {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const eq = arg.indexOf("=");
      if (eq !== -1) {
        flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("-")) {
          flags[key] = next;
          i++;
        } else {
          flags[key] = true;
        }
      }
    } else if (arg === "-h") {
      flags.help = true;
    } else if (arg === "-v") {
      flags.version = true;
    } else {
      positionals.push(arg);
    }
  }

  return {
    command: positionals[0],
    positionals: positionals.slice(1),
    flags,
  };
}

function printHelp(): void {
  console.log(`
find-my-skill v${VERSION} — Discover, audit & install AI Agent Skills from GitHub

Usage:
  find-my-skill                             Start MCP stdio server (for Antigravity, Claude Code, Cursor, Codex)
  find-my-skill search <query>              Search GitHub for AI Agent Skills
  find-my-skill trending                    Show trending agent skill repositories
  find-my-skill list <owner/repo>           List individual SKILL.md files inside a repo
  find-my-skill inspect <owner/repo> [path] Preview SKILL.md & run static security audit
  find-my-skill install <owner/repo> [path] [--target=antigravity|claude|cursor|codex|project] [--dry-run]
  find-my-skill installed                   List locally installed skills

Options:
  --data-dir=<path>    Persistent cache/config directory (default: ~/.find-my-skill)
  --app-html=<path>    Custom path to built MCP App HTML
  --target=<agent>     Install target: antigravity (default), claude, cursor, codex, project
  --dry-run            Preview target path and planned files without writing to disk
  -h, --help           Show help
  -v, --version        Show version
`.trim());
}

async function runCli(
  command: string,
  positionals: string[],
  flags: Record<string, string | boolean>,
  dataDir?: string
): Promise<void> {
  const storage = new PluginStorage(dataDir);
  const github = new GitHubSkillClient(storage);
  const installer = new SkillInstaller(github, storage);

  switch (command) {
    case "search":
    case "trending": {
      const query = command === "search" ? positionals.join(" ") : "";
      const res = await github.searchSkills({
        query,
        view: command === "search" ? "search" : "trending",
        limit: 15,
      });
      console.log(`\n${res.sourceNote}\n`);
      for (const item of res.items) {
        const hub = item.isMultiSkillHub ? " [HUB]" : "";
        console.log(`★ ${String(item.stars).padStart(7)}  ${item.fullName}${hub}`);
        console.log(`           ${item.description}`);
        console.log(`           ${item.htmlUrl}\n`);
      }
      return;
    }

    case "list": {
      const repo = positionals[0];
      if (!repo) {
        console.error("Usage: find-my-skill list <owner/repo> [filter]");
        process.exit(1);
      }
      const res = await github.listRepoSkills(repo, { filter: positionals[1], limit: 40 });
      console.log(`\nFound ${res.totalSkills} SKILL.md file(s) in ${res.fullName}@${res.defaultBranch}:\n`);
      for (const s of res.skills) {
        console.log(`- ${s.name}  (${s.skillPath})`);
        if (s.description) console.log(`  ${s.description}`);
      }
      return;
    }

    case "inspect": {
      const repo = positionals[0];
      if (!repo) {
        console.error("Usage: find-my-skill inspect <owner/repo> [skillPath]");
        process.exit(1);
      }
      const skill = await github.inspectSkill({
        fullName: repo,
        skillPath: positionals[1],
      });
      console.log(`\n${skill.name}  (${skill.fullName}/${skill.skillPath})`);
      console.log(`Quality:  ${skill.qualityScore}/100  (${skill.wordCount} words, ${skill.lineCount} lines)`);
      console.log(`Security: ${skill.security.level.toUpperCase()} (${skill.security.score}/100) — ${skill.security.summary}`);
      if (skill.security.findings.length > 0) {
        console.log("\nSecurity Findings:");
        for (const f of skill.security.findings) {
          console.log(`  [${f.severity.toUpperCase()}] Line ${f.line ?? "?"}: ${f.title}`);
          if (f.snippet) console.log(`    ${f.snippet}`);
        }
      }
      console.log(`\nURL: ${skill.htmlUrl}\n`);
      return;
    }

    case "install": {
      const repo = positionals[0];
      if (!repo) {
        console.error("Usage: find-my-skill install <owner/repo> [skillPath] [--target=antigravity]");
        process.exit(1);
      }
      const target = (typeof flags.target === "string" ? flags.target : "antigravity") as AgentTarget;
      const dryRun = Boolean(flags["dry-run"]);
      const result = await installer.installSkill({
        fullName: repo,
        skillPath: positionals[1],
        target,
        dryRun,
      });
      console.log(`\n✓ ${result.message}`);
      const list = result.dryRun ? result.plannedFiles ?? [] : result.filesWritten;
      console.log(`  ${result.dryRun ? "Planned files" : "Files"}: ${list.join(", ")}\n`);
      return;
    }

    case "installed": {
      const list = installer.listInstalledSkills();
      if (list.length === 0) {
        console.log("No skills installed yet.");
        return;
      }
      for (const s of list) {
        console.log(`[${s.target}] ${s.name} → ${s.installPath}${s.sourceRepo ? ` (${s.sourceRepo})` : ""}`);
      }
      return;
    }

    default:
      console.error(`Unknown command: ${command}`);
      printHelp();
      process.exit(1);
  }
}

async function main(): Promise<void> {
  const { command, positionals, flags } = parseCliFlags(process.argv.slice(2));

  if (flags.help) {
    printHelp();
    return;
  }
  if (flags.version) {
    console.log(VERSION);
    return;
  }

  const dataDir =
    typeof flags["data-dir"] === "string"
      ? flags["data-dir"]
      : typeof flags["data_dir"] === "string"
        ? flags["data_dir"]
        : undefined;

  if (command && command !== "serve") {
    await runCli(command, positionals, flags, dataDir);
    return;
  }

  // Default: MCP stdio server mode
  const appHtmlPath =
    typeof flags["app-html"] === "string"
      ? path.resolve(flags["app-html"])
      : path.resolve(__dirname, "app.html");

  const { server } = createFindMySkillServer({
    dataDir,
    appHtmlPath,
  });

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error("[find-my-skill] Fatal error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
