import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  AgentTarget,
  InstallSkillResult,
  InstalledSkillInfo,
} from "../shared/types.js";
import { VERSION } from "../shared/version.js";
import type { GitHubSkillClient } from "./github.js";
import { parseSkillMarkdown, slugifySkillName } from "./parser.js";
import type { PluginStorage } from "./storage.js";

const PROVENANCE_FILE = ".find-my-skill.json";
const MAX_COMPANION_FILES = 25;
const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MiB per file safety cap

export function getSkillsRootForTarget(target: AgentTarget, projectDir?: string): string {
  const home = os.homedir();
  switch (target) {
    case "antigravity":
      return path.join(home, ".gemini", "config", "skills");
    case "claude":
      return path.join(home, ".claude", "skills");
    case "cursor":
      return path.join(home, ".cursor", "skills");
    case "codex":
      return path.join(home, ".codex", "skills");
    case "project":
      return path.join(projectDir || process.cwd(), ".agents", "skills");
  }
}

export function assertSafeSubpath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const cleaned = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("\0")) {
    throw new Error(`Invalid relative path: ${relativePath}`);
  }
  const resolvedTarget = path.resolve(resolvedBase, cleaned);
  if (
    resolvedTarget !== resolvedBase &&
    !resolvedTarget.startsWith(resolvedBase + path.sep)
  ) {
    throw new Error(`Blocked path traversal attempt: ${relativePath}`);
  }
  return resolvedTarget;
}

export class SkillInstaller {
  private readonly github: GitHubSkillClient;
  private readonly storage: PluginStorage;

  constructor(github: GitHubSkillClient, storage: PluginStorage) {
    this.github = github;
    this.storage = storage;
  }

  async installSkill(params: {
    fullName: string;
    skillPath?: string;
    branch?: string;
    target: AgentTarget;
    customSlug?: string;
    projectDir?: string;
    includeCompanions?: boolean;
    dryRun?: boolean;
  }): Promise<InstallSkillResult> {
    const inspected = await this.github.inspectSkill({
      fullName: params.fullName,
      skillPath: params.skillPath,
      branch: params.branch,
    });

    const slug = slugifySkillName(params.customSlug || inspected.slug);
    const rootDir = getSkillsRootForTarget(params.target, params.projectDir);
    const destDir = assertSafeSubpath(rootDir, slug);
    const shouldIncludeCompanions = params.includeCompanions !== false;

    const safeCompanions: string[] = [];
    if (shouldIncludeCompanions && inspected.skillDir && inspected.companionFiles.length > 0) {
      for (const rel of inspected.companionFiles.slice(0, MAX_COMPANION_FILES)) {
        try {
          assertSafeSubpath(destDir, rel);
          safeCompanions.push(rel);
        } catch {
          // Skip invalid/traversal companion paths
        }
      }
    }

    const plannedFiles = ["SKILL.md", ...safeCompanions, PROVENANCE_FILE];

    if (params.dryRun) {
      return {
        success: true,
        dryRun: true,
        slug,
        target: params.target,
        installPath: destDir,
        filesWritten: [],
        plannedFiles,
        securityLevel: inspected.security.level,
        message: `[Dry Run] Would write ${plannedFiles.length} file(s) to ${destDir} (Security: ${inspected.security.level.toUpperCase()} ${inspected.security.score}/100). No files were modified.`,
      };
    }

    fs.mkdirSync(destDir, { recursive: true });

    const filesWritten: string[] = [];

    // 1. Write SKILL.md
    const skillMdDest = assertSafeSubpath(destDir, "SKILL.md");
    fs.writeFileSync(skillMdDest, inspected.rawMarkdown, "utf8");
    filesWritten.push("SKILL.md");

    // 2. Download safe companion files inside skillDir (scripts, templates, references)
    if (safeCompanions.length > 0 && inspected.skillDir) {
      for (const rel of safeCompanions) {
        try {
          const targetFile = assertSafeSubpath(destDir, rel);
          const repoRel = `${inspected.skillDir}/${rel}`;
          const encoded = repoRel.split("/").map(encodeURIComponent).join("/");
          const rawUrl = `https://raw.githubusercontent.com/${inspected.fullName}/${encodeURIComponent(inspected.defaultBranch)}/${encoded}`;

          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 10000);
          try {
            const headers: Record<string, string> = { "User-Agent": `find-my-skill-mcp/${VERSION}` };
            const token = this.storage.getGithubToken();
            if (token) headers.Authorization = `Bearer ${token}`;

            const res = await fetch(rawUrl, { headers, signal: controller.signal });
            if (!res.ok) continue;
            const buf = Buffer.from(await res.arrayBuffer());
            if (buf.byteLength > MAX_FILE_BYTES) continue;

            fs.mkdirSync(path.dirname(targetFile), { recursive: true });
            fs.writeFileSync(targetFile, buf);
            filesWritten.push(rel);
          } finally {
            clearTimeout(timer);
          }
        } catch {
          // Skip invalid/blocked or unfetchable companion file
        }
      }
    }

    // 3. Write provenance metadata so Find My Skill recognizes the install
    const provenance = {
      installedBy: "find-my-skill",
      sourceRepo: inspected.fullName,
      sourceSkillPath: inspected.skillPath,
      defaultBranch: inspected.defaultBranch,
      slug,
      name: inspected.name,
      target: params.target,
      securityLevel: inspected.security.level,
      securityScore: inspected.security.score,
      installedAt: new Date().toISOString(),
    };
    fs.writeFileSync(
      assertSafeSubpath(destDir, PROVENANCE_FILE),
      JSON.stringify(provenance, null, 2),
      "utf8"
    );

    this.storage.recordInstall({
      slug,
      target: params.target,
      installPath: destDir,
      sourceRepo: inspected.fullName,
      sourceSkillPath: inspected.skillPath,
      installedAt: provenance.installedAt,
    });

    const reloadHint =
      params.target === "antigravity"
        ? " It will be discovered automatically on your next Antigravity turn."
        : "";

    return {
      success: true,
      slug,
      target: params.target,
      installPath: destDir,
      filesWritten,
      securityLevel: inspected.security.level,
      message: `Installed '${inspected.name}' (${filesWritten.length} file${filesWritten.length === 1 ? "" : "s"}) to ${destDir}.${reloadHint}`,
    };
  }

  listInstalledSkills(): InstalledSkillInfo[] {
    const targets: AgentTarget[] = ["antigravity", "claude", "cursor", "codex"];
    const results: InstalledSkillInfo[] = [];

    for (const target of targets) {
      const rootDir = getSkillsRootForTarget(target);
      if (!fs.existsSync(rootDir)) continue;

      let entries: fs.Dirent[] = [];
      try {
        entries = fs.readdirSync(rootDir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
        const skillDir = path.join(rootDir, entry.name);
        const skillMdPath = path.join(skillDir, "SKILL.md");
        if (!fs.existsSync(skillMdPath)) continue;

        let name = entry.name;
        let description = "";
        try {
          const raw = fs.readFileSync(skillMdPath, "utf8");
          const parsed = parseSkillMarkdown(raw, entry.name);
          name = parsed.name;
          description = parsed.description;
        } catch {
          // Keep defaults
        }

        let sourceRepo: string | undefined;
        let sourceSkillPath: string | undefined;
        let installedAt: string | undefined;
        let managed = false;

        const provPath = path.join(skillDir, PROVENANCE_FILE);
        if (fs.existsSync(provPath)) {
          try {
            const prov = JSON.parse(fs.readFileSync(provPath, "utf8")) as {
              installedBy?: string;
              sourceRepo?: string;
              sourceSkillPath?: string;
              installedAt?: string;
            };
            managed = prov.installedBy === "find-my-skill";
            sourceRepo = prov.sourceRepo;
            sourceSkillPath = prov.sourceSkillPath;
            installedAt = prov.installedAt;
          } catch {
            // Ignore corrupt provenance
          }
        }

        results.push({
          slug: entry.name,
          name,
          description,
          target,
          installPath: skillDir,
          sourceRepo,
          sourceSkillPath,
          installedAt,
          managedByFindMySkill: managed,
        });
      }
    }

    return results.sort((a, b) => {
      if (a.managedByFindMySkill !== b.managedByFindMySkill) {
        return a.managedByFindMySkill ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
  }

  uninstallSkill(slug: string, target: AgentTarget): { success: boolean; message: string } {
    if (target === "project") {
      throw new Error("Refusing to uninstall project-local skills automatically; delete them directly in your workspace.");
    }
    const safeSlug = slugifySkillName(slug);
    const rootDir = getSkillsRootForTarget(target);
    const targetDir = assertSafeSubpath(rootDir, safeSlug);

    if (!fs.existsSync(targetDir)) {
      return { success: false, message: `Skill '${safeSlug}' is not installed in ${target}.` };
    }

    // Extra safety check: ensure it actually looks like a skill folder
    if (!fs.existsSync(path.join(targetDir, "SKILL.md"))) {
      throw new Error(`Refusing to delete ${targetDir}: SKILL.md not found.`);
    }

    fs.rmSync(targetDir, { recursive: true, force: true });
    this.storage.removeInstallRecord(safeSlug, target);

    return {
      success: true,
      message: `Removed '${safeSlug}' from ${target} (${targetDir}).`,
    };
  }

  getInstalledTargetsForRepo(fullName: string, skillPath?: string): AgentTarget[] {
    const installed = this.listInstalledSkills();
    const matched = new Set<AgentTarget>();
    for (const item of installed) {
      if (item.sourceRepo?.toLowerCase() === fullName.toLowerCase()) {
        if (!skillPath || item.sourceSkillPath === skillPath) {
          matched.add(item.target);
        }
      }
    }
    return Array.from(matched);
  }
}
