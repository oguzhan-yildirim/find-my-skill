import fs from "node:fs";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type {
  AgentTarget,
  SearchResultPayload,
  SkillCategory,
  SortOption,
} from "../shared/types.js";
import { GitHubSkillClient } from "./github.js";
import { SkillInstaller } from "./installer.js";
import { PluginStorage } from "./storage.js";

export const APP_URI = "ui://find-my-skill/app.html";
export const APP_MIME_TYPE = "text/html;profile=mcp-app";

const PANE_META: Record<string, unknown> = {
  ui: { resourceUri: APP_URI },
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Find My Skill" },
      { type: "global", title: "Find My Skill" },
    ],
  },
};

const INLINE_META: Record<string, unknown> = {
  ui: { resourceUri: APP_URI },
};

const APP_ONLY_META: Record<string, unknown> = {
  ui: { visibility: ["app"] },
};

const CategoryEnum = z.enum([
  "all",
  "antigravity",
  "frontend",
  "backend",
  "testing",
  "devops",
  "security",
  "ai-agents",
  "architecture",
  "design",
  "productivity",
]);

const SortEnum = z.enum(["stars", "updated", "relevance"]);
const AgentTargetEnum = z.enum(["antigravity", "claude", "cursor", "codex", "project"]);
const AgentFilterEnum = z.enum(["all", "antigravity", "claude", "cursor", "codex", "project"]);
const ViewEnum = z.enum(["trending", "search", "hubs", "installed", "saved"]);

export interface CreateServerOptions {
  dataDir?: string;
  appHtmlPath: string;
}

function loadAppHtml(appHtmlPath: string): string {
  const override = process.env.FIND_MY_SKILL_APP_HTML;
  const resolved = override ? path.resolve(override) : appHtmlPath;
  if (fs.existsSync(resolved)) {
    return fs.readFileSync(resolved, "utf8");
  }
  return `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h2>Find My Skill UI not built</h2><p>Run <code>npm run build</code> to generate <code>dist/app.html</code>.</p></body></html>`;
}

function formatStars(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

export function createFindMySkillServer(options: CreateServerOptions): {
  server: McpServer;
  storage: PluginStorage;
  github: GitHubSkillClient;
  installer: SkillInstaller;
} {
  const storage = new PluginStorage(options.dataDir);
  const github = new GitHubSkillClient(storage);
  const installer = new SkillInstaller(github, storage);

  const server = new McpServer(
    {
      name: "find-my-skill",
      version: "1.1.0",
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    }
  );

  // Register interactive MCP App UI resource
  server.registerResource(
    "find-my-skill-ui",
    APP_URI,
    {
      title: "Find My Skill UI",
      description: "Interactive GitHub AI Agent Skill explorer, security auditor, and one-click installer",
      mimeType: APP_MIME_TYPE,
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    } as Record<string, unknown>,
    async () => ({
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME_TYPE,
          text: loadAppHtml(options.appHtmlPath),
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    })
  );

  const buildFinderPayload = async (args: {
    view?: "trending" | "search" | "hubs" | "installed" | "saved";
    query?: string;
    category?: SkillCategory;
    sort?: SortOption;
    agentFilter?: AgentTarget | "all";
    limit?: number;
  }): Promise<SearchResultPayload> => {
    const query = (args.query || "").trim();
    const view = args.view || (query ? "search" : "trending");
    const category = args.category || "all";
    const sort = args.sort || (query ? "relevance" : "stars");
    const agentFilter = args.agentFilter || "all";
    const bookmarks = storage.getBookmarks();
    const installed = installer.listInstalledSkills();

    const installedByRepo = new Map<string, AgentTarget[]>();
    for (const inst of installed) {
      if (inst.sourceRepo) {
        const key = inst.sourceRepo.toLowerCase();
        const prev = installedByRepo.get(key) ?? [];
        if (!prev.includes(inst.target)) prev.push(inst.target);
        installedByRepo.set(key, prev);
      }
    }

    const searchView = view === "hubs" ? "hubs" : view === "search" ? "search" : "trending";
    const result = await github.searchSkills({
      query: view === "installed" || view === "saved" ? "" : query,
      category,
      sort,
      agentFilter,
      view: searchView,
      limit: args.limit ?? 24,
    });

    const enrichedItems = result.items.map((item) => ({
      ...item,
      bookmarked: bookmarks.includes(item.id) || bookmarks.includes(item.fullName),
      installedTargets: installedByRepo.get(item.fullName.toLowerCase()) ?? [],
    }));

    return {
      view,
      query,
      category,
      sort,
      agentFilter,
      totalCount: result.totalCount,
      items: enrichedItems,
      installed,
      bookmarks,
      rateLimit: github.getRateLimit(),
      settings: storage.getSettingsView(),
      sourceNote: result.sourceNote,
      error: result.error,
    };
  };

  const formatSearchMarkdown = (payload: SearchResultPayload): string => {
    const lines: string[] = [];
    const title = payload.query
      ? `GitHub Skill Search: "${payload.query}"`
      : payload.view === "hubs"
        ? "Multi-Skill GitHub Hubs"
        : "Trending AI Agent Skills on GitHub";
    lines.push(`### ${title}`);
    lines.push(`_${payload.sourceNote}_ (${payload.items.length} shown of ${payload.totalCount.toLocaleString()})`);
    lines.push("");

    if (payload.items.length === 0) {
      lines.push("No matching skills found. Try broader keywords or clear category filters.");
    } else {
      for (const item of payload.items.slice(0, 12)) {
        const hubTag = item.isMultiSkillHub ? " [Multi-Skill Hub]" : "";
        const badge = item.curatedBadge ? ` (${item.curatedBadge})` : "";
        lines.push(
          `- **${item.name}** (\`${item.fullName}\`) — ⭐ ${formatStars(item.stars)}${hubTag}${badge}\n  ${item.description}\n  URL: ${item.htmlUrl}`
        );
      }
    }

    if (payload.error) {
      lines.push("");
      lines.push(`> Note: Live GitHub API returned: ${payload.error}`);
    }
    return lines.join("\n");
  };

  // 1. Primary Pane / Sidebar / Inline Entrypoint Tool
  server.registerTool(
    "open_skill_finder",
    {
      title: "Find My Skill",
      description:
        "Open the interactive Find My Skill explorer to browse trending GitHub AI agent skills, search repositories, audit SKILL.md security, and install skills with one click.",
      inputSchema: {
        query: z.string().optional().describe("Optional initial search query"),
        category: CategoryEnum.optional().describe("Optional category filter"),
        view: ViewEnum.optional().describe("Initial view tab (default: trending)"),
        agentFilter: AgentFilterEnum.optional().describe("Optional target agent filter"),
      },
      _meta: PANE_META,
    },
    async (args) => {
      const payload = await buildFinderPayload({
        query: args?.query,
        category: args?.category,
        view: args?.view,
        agentFilter: args?.agentFilter,
      });
      return {
        content: [{ type: "text", text: formatSearchMarkdown(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }
  );

  // 2. Search GitHub Skills (renders inline interactive card + clean model text)
  server.registerTool(
    "search_github_skills",
    {
      title: "Search GitHub Agent Skills",
      description:
        "Search GitHub for AI Agent Skills (SKILL.md repos and multi-skill hubs) by keywords, category, sort order, or target agent.",
      inputSchema: {
        query: z.string().optional().describe("Search keywords (e.g. 'react performance', 'playwright', 'postgres', 'security')"),
        category: CategoryEnum.optional().describe("Category filter"),
        sort: SortEnum.optional().describe("Sort by stars, updated, or relevance"),
        agentFilter: AgentFilterEnum.optional().describe("Filter by compatible agent (antigravity, claude, cursor, codex)"),
        limit: z.number().int().min(1).max(40).optional().describe("Max results (default 20)"),
      },
      _meta: INLINE_META,
    },
    async (args) => {
      const payload = await buildFinderPayload({
        view: args?.query ? "search" : "trending",
        query: args?.query,
        category: args?.category,
        sort: args?.sort,
        agentFilter: args?.agentFilter,
        limit: args?.limit ?? 20,
      });
      return {
        content: [{ type: "text", text: formatSearchMarkdown(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }
  );

  // 3. List individual SKILL.md entries inside a GitHub repo / hub
  server.registerTool(
    "list_repo_skills",
    {
      title: "List Skills in GitHub Repository",
      description:
        "Inspect a GitHub repository's file tree and list all individual SKILL.md skills inside it (e.g. anthropics/skills, obra/superpowers, sickn33/agentic-awesome-skills).",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        branch: z.string().optional().describe("Optional git branch (auto-detected if omitted)"),
        filter: z.string().optional().describe("Optional substring filter for skill paths"),
        limit: z.number().int().min(1).max(100).optional().describe("Max skills to return (default 40)"),
      },
    },
    async (args) => {
      const res = await github.listRepoSkills(args.repo, {
        branch: args.branch,
        filter: args.filter,
        limit: args.limit ?? 40,
      });
      const installed = installer.listInstalledSkills();
      const skills = res.skills.map((s) => ({
        ...s,
        installedTargets: installed
          .filter(
            (i) =>
              i.sourceRepo?.toLowerCase() === res.fullName.toLowerCase() &&
              i.sourceSkillPath === s.skillPath
          )
          .map((i) => i.target),
      }));

      const lines = [
        `### Skills in \`${res.fullName}\` (${res.totalSkills} found)`,
        "",
        ...skills.slice(0, 30).map(
          (s) => `- **${s.name}** (\`${s.skillPath}\`) — ${s.description || "No description"}`
        ),
      ];
      return {
        content: [{ type: "text", text: lines.join("\n") }],
        structuredContent: { ...res, skills } as unknown as Record<string, unknown>,
      };
    }
  );

  // 4. Inspect & Security Audit a specific SKILL.md
  server.registerTool(
    "inspect_github_skill",
    {
      title: "Inspect & Security-Audit GitHub Skill",
      description:
        "Fetch a GitHub skill's SKILL.md content, parse frontmatter and quality metrics, list companion files, and run a static security & risk scan before installing.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        skillPath: z.string().optional().describe("Path to SKILL.md inside repo (e.g. 'skills/frontend-design/SKILL.md'). Auto-detected if omitted."),
        branch: z.string().optional().describe("Optional git branch"),
      },
    },
    async (args) => {
      const inspected = await github.inspectSkill({
        fullName: args.repo,
        skillPath: args.skillPath,
        branch: args.branch,
      });
      inspected.installedTargets = installer.getInstalledTargetsForRepo(
        inspected.fullName,
        inspected.skillPath
      );

      const findingsText =
        inspected.security.findings.length === 0
          ? "No risky patterns detected."
          : inspected.security.findings
              .map(
                (f) =>
                  `- [${f.severity.toUpperCase()}] **${f.title}** (line ${f.line ?? "?"}): ${f.detail}${f.snippet ? `\n  \`${f.snippet}\`` : ""}`
              )
              .join("\n");

      const text = [
        `### ${inspected.name} (\`${inspected.fullName}/${inspected.skillPath}\`)`,
        inspected.description,
        "",
        `- **Security Audit**: \`${inspected.security.level.toUpperCase()}\` (${inspected.security.score}/100) — ${inspected.security.summary}`,
        `- **Quality Score**: ${inspected.qualityScore}/100 (${inspected.wordCount} words, ${inspected.lineCount} lines)`,
        `- **Companion Files**: ${inspected.companionFiles.length > 0 ? inspected.companionFiles.join(", ") : "None"}`,
        `- **GitHub**: ${inspected.htmlUrl}`,
        "",
        "#### Security Findings",
        findingsText,
      ].join("\n");

      return {
        content: [{ type: "text", text }],
        structuredContent: inspected as unknown as Record<string, unknown>,
      };
    }
  );

  // 5. Install GitHub Skill locally
  server.registerTool(
    "install_github_skill",
    {
      title: "Install GitHub Agent Skill",
      description:
        "Download and safely install a GitHub skill (SKILL.md + companion scripts/references) into Antigravity, Claude Code, Cursor, Codex, or the current project.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        skillPath: z.string().optional().describe("Path to SKILL.md inside repo"),
        branch: z.string().optional().describe("Optional git branch"),
        target: AgentTargetEnum.optional().describe("Target agent folder (default: antigravity)"),
        customSlug: z.string().optional().describe("Optional custom folder name for the installed skill"),
        includeCompanions: z.boolean().optional().describe("Download companion files inside the skill directory (default: true)"),
        dryRun: z.boolean().optional().describe("Preview destination path & planned files without writing anything to disk (default: false)"),
      },
    },
    async (args) => {
      const target = args.target || storage.getDefaultTarget();
      const result = await installer.installSkill({
        fullName: args.repo,
        skillPath: args.skillPath,
        branch: args.branch,
        target,
        customSlug: args.customSlug,
        includeCompanions: args.includeCompanions,
        dryRun: args.dryRun,
      });
      return {
        content: [{ type: "text", text: result.message }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    }
  );

  // 6. List locally installed skills
  server.registerTool(
    "list_installed_skills",
    {
      title: "List Installed Agent Skills",
      description:
        "List AI agent skills currently installed across Antigravity (~/.gemini/config/skills), Claude Code, Cursor, and Codex.",
      inputSchema: {},
    },
    async () => {
      const installed = installer.listInstalledSkills();
      const text =
        installed.length === 0
          ? "No user-installed skills found in Antigravity, Claude Code, Cursor, or Codex directories."
          : installed
              .map(
                (s) =>
                  `- **${s.name}** (\`${s.target}\` → \`${s.installPath}\`)${s.sourceRepo ? ` from \`${s.sourceRepo}\`` : ""}`
              )
              .join("\n");
      return {
        content: [{ type: "text", text }],
        structuredContent: { installed } as unknown as Record<string, unknown>,
      };
    }
  );

  // =========================================================================
  // APP-ONLY TOOLS (called exclusively by the interactive MCP App UI iframe)
  // =========================================================================

  server.registerTool(
    "app_search",
    {
      title: "UI Search Skills",
      description: "App-only interactive search/filter query",
      inputSchema: {
        view: ViewEnum.optional(),
        query: z.string().optional(),
        category: CategoryEnum.optional(),
        sort: SortEnum.optional(),
        agentFilter: AgentFilterEnum.optional(),
        limit: z.number().int().min(1).max(40).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const payload = await buildFinderPayload(args ?? {});
      return {
        content: [{ type: "text", text: `Loaded ${payload.items.length} skills.` }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_list_repo_skills",
    {
      title: "UI List Repo Skills",
      description: "App-only list of individual SKILL.md files inside a repo",
      inputSchema: {
        repo: z.string(),
        branch: z.string().optional(),
        filter: z.string().optional(),
        limit: z.number().int().min(1).max(100).optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const res = await github.listRepoSkills(args.repo, {
        branch: args.branch,
        filter: args.filter,
        limit: args.limit ?? 50,
      });
      const installed = installer.listInstalledSkills();
      const skills = res.skills.map((s) => ({
        ...s,
        installedTargets: installed
          .filter(
            (i) =>
              i.sourceRepo?.toLowerCase() === res.fullName.toLowerCase() &&
              i.sourceSkillPath === s.skillPath
          )
          .map((i) => i.target),
      }));
      return {
        content: [{ type: "text", text: `Found ${res.totalSkills} skills in ${res.fullName}` }],
        structuredContent: {
          ...res,
          skills,
          rateLimit: github.getRateLimit(),
        } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_inspect_skill",
    {
      title: "UI Inspect Skill",
      description: "App-only SKILL.md preview and security audit",
      inputSchema: {
        repo: z.string(),
        skillPath: z.string().optional(),
        branch: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const inspected = await github.inspectSkill({
        fullName: args.repo,
        skillPath: args.skillPath,
        branch: args.branch,
      });
      inspected.installedTargets = installer.getInstalledTargetsForRepo(
        inspected.fullName,
        inspected.skillPath
      );
      return {
        content: [{ type: "text", text: `Inspected ${inspected.name}` }],
        structuredContent: {
          skill: inspected,
          rateLimit: github.getRateLimit(),
        } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_install_skill",
    {
      title: "UI Install Skill",
      description: "App-only one-click skill installer",
      inputSchema: {
        repo: z.string(),
        skillPath: z.string().optional(),
        branch: z.string().optional(),
        target: AgentTargetEnum,
        customSlug: z.string().optional(),
        includeCompanions: z.boolean().optional(),
        dryRun: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const result = await installer.installSkill({
        fullName: args.repo,
        skillPath: args.skillPath,
        branch: args.branch,
        target: args.target,
        customSlug: args.customSlug,
        includeCompanions: args.includeCompanions,
        dryRun: args.dryRun,
      });
      const installed = installer.listInstalledSkills();
      return {
        content: [{ type: "text", text: result.message }],
        structuredContent: {
          result,
          installed,
        } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_read_companion_file",
    {
      title: "UI Read Companion File",
      description: "App-only inline preview of a companion script or template before installing",
      inputSchema: {
        repo: z.string(),
        skillDir: z.string(),
        relativePath: z.string(),
        branch: z.string().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const file = await github.readCompanionFile({
        fullName: args.repo,
        skillDir: args.skillDir,
        relativePath: args.relativePath,
        branch: args.branch,
      });
      return {
        content: [{ type: "text", text: `Loaded ${file.path}` }],
        structuredContent: { file } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_uninstall_skill",
    {
      title: "UI Uninstall Skill",
      description: "App-only skill removal from global agent skills directory",
      inputSchema: {
        slug: z.string(),
        target: AgentTargetEnum,
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const result = installer.uninstallSkill(args.slug, args.target);
      const installed = installer.listInstalledSkills();
      return {
        content: [{ type: "text", text: result.message }],
        structuredContent: {
          result,
          installed,
        } as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_toggle_bookmark",
    {
      title: "UI Toggle Bookmark",
      description: "App-only save/unsave skill bookmark",
      inputSchema: {
        id: z.string(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const res = storage.toggleBookmark(args.id);
      return {
        content: [{ type: "text", text: res.bookmarked ? "Saved" : "Removed" }],
        structuredContent: res as unknown as Record<string, unknown>,
      };
    }
  );

  server.registerTool(
    "app_save_settings",
    {
      title: "UI Save Settings",
      description: "App-only save optional GitHub PAT, default install target, or clear cache",
      inputSchema: {
        githubToken: z.string().nullable().optional(),
        defaultTarget: AgentTargetEnum.optional(),
        requireReviewBeforeInstall: z.boolean().optional(),
        clearCache: z.boolean().optional(),
      },
      _meta: APP_ONLY_META,
    },
    async (args) => {
      const settings = storage.updateSettings(args ?? {});
      return {
        content: [{ type: "text", text: "Settings updated." }],
        structuredContent: {
          settings,
          rateLimit: github.getRateLimit(),
        } as unknown as Record<string, unknown>,
      };
    }
  );

  return { server, storage, github, installer };
}
