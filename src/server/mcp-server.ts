import fs from "node:fs";
import path from "node:path";
import { McpServer, type RegisteredTool } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getUiCapability } from "@modelcontextprotocol/ext-apps/server";
import { z } from "zod";
import type {
  AgentTarget,
  SearchResultPayload,
  SkillCategory,
  SortOption,
} from "../shared/types.js";
import { VERSION } from "../shared/version.js";
import { GitHubSkillClient } from "./github.js";
import { SkillInstaller } from "./installer.js";
import { PluginStorage } from "./storage.js";

export { VERSION };

/** Known MCP App UI hosts whose client name may predate explicit extension capability advertisement. */
const UI_CLIENTS = /\b(?:antigravity|find-my-skill)\b/i;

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
      version: VERSION,
    },
    {
      capabilities: {
        resources: {},
        tools: {},
      },
    }
  );

  const appTools: RegisteredTool[] = [];

  // App-only Find My Skill UI bridge tools (including mutating app_uninstall_skill and
  // app_save_settings) are default-deny: enabled only when the client advertises MCP Apps
  // UI support (io.modelcontextprotocol/ui), matches a known MCP App host
  // (Antigravity / find-my-skill), or sets FIND_MY_SKILL_FORCE_APP_TOOLS=1.
  // Headless and terminal MCP clients (Claude Code, Codex, Cursor, Windsurf, Cline,
  // Glama, etc.) receive only the 6 public tools — hiding mutating UI bridge tools and
  // cutting per-turn tool schema token overhead.
  server.server.oninitialized = () => {
    if (process.env.FIND_MY_SKILL_FORCE_APP_TOOLS === "1") return;
    const caps = server.server.getClientCapabilities();
    if (getUiCapability(caps)) return;
    const name = server.server.getClientVersion()?.name ?? "";
    if (UI_CLIENTS.test(name)) return;
    for (const t of appTools) t.disable();
  };
  const appTool = ((...args: unknown[]) => {
    const t = (server.registerTool as (...a: unknown[]) => RegisteredTool)(...args);
    appTools.push(t);
    return t;
  }) as typeof server.registerTool;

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
      title: "Open Find My Skill Explorer",
      description:
        "Open the interactive Find My Skill visual explorer pane to browse trending GitHub AI agent skills (SKILL.md), compare multi-skill hubs, run security audits, and install skills with one click. Use when the user asks to open or visually browse the explorer; use search_github_skills, list_repo_skills, or list_installed_skills instead for direct headless text queries.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe(
            "Optional initial search keywords to pre-populate the explorer (e.g. 'playwright', 'postgres'); omit to load the trending catalog"
          ),
        category: CategoryEnum.optional().describe(
          "Optional skill category filter (default: 'all'): all, antigravity, frontend, backend, testing, devops, security, ai-agents, architecture, design, or productivity"
        ),
        view: ViewEnum.optional().describe(
          "Initial explorer tab to display (default: 'search' when query is provided, otherwise 'trending'): trending, search, hubs, installed, or saved"
        ),
        agentFilter: AgentFilterEnum.optional().describe(
          "Optional compatible coding-agent filter (default: 'all'): all, antigravity, claude, cursor, codex, or project"
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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
        "Search GitHub for AI agent skill repositories (SKILL.md repos and multi-skill hubs) by keywords, category, sort order, or compatible coding agent. Use this first to discover candidate repositories; use list_repo_skills to enumerate individual SKILL.md entries inside a multi-skill hub, inspect_github_skill to security-audit a specific skill, or open_skill_finder to launch the full visual explorer pane.",
      inputSchema: {
        query: z
          .string()
          .optional()
          .describe(
            "Search keywords to match against GitHub skill repositories (e.g. 'react performance', 'playwright', 'postgres', 'security'); omit to return trending repositories"
          ),
        category: CategoryEnum.optional().describe(
          "Optional skill category filter (default: 'all'): all, antigravity, frontend, backend, testing, devops, security, ai-agents, architecture, design, or productivity"
        ),
        sort: SortEnum.optional().describe(
          "Result ranking order (default: 'relevance' when query is provided, otherwise 'stars'): stars, updated, or relevance"
        ),
        agentFilter: AgentFilterEnum.optional().describe(
          "Filter repositories by compatible target agent (default: 'all'): all, antigravity, claude, cursor, codex, or project"
        ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(40)
          .optional()
          .describe("Maximum number of repositories to return (integer 1-40, default: 20)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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
        "Inspect a single GitHub repository's file tree and list all individual SKILL.md entries inside it (e.g. 'anthropics/skills', 'obra/superpowers', 'sickn33/agentic-awesome-skills'), including their repository-relative paths and local install status. Use after search_github_skills when a repo contains multiple skills and you need exact skillPath values; use inspect_github_skill next to read and security-audit a specific SKILL.md.",
      inputSchema: {
        repo: z
          .string()
          .describe("GitHub repository identifier in 'owner/repo' format (e.g. 'anthropics/skills') or full GitHub URL"),
        branch: z
          .string()
          .optional()
          .describe("Optional git branch, tag, or commit ref to inspect (auto-detects the repository default branch if omitted)"),
        filter: z
          .string()
          .optional()
          .describe("Optional case-insensitive substring filter applied to skill paths and names (e.g. 'testing')"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum number of SKILL.md entries to return (integer 1-100, default: 40)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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
        "Fetch a GitHub skill's SKILL.md content, parse frontmatter and quality metrics, list bundled companion scripts and references, and run a static security and risk audit (flagging shell pipes, prompt injection, hidden Unicode, and destructive commands). Always run this read-only audit before install_github_skill; use list_repo_skills first if you need to discover the skillPath inside a multi-skill hub.",
      inputSchema: {
        repo: z
          .string()
          .describe("GitHub repository identifier in 'owner/repo' format (e.g. 'anthropics/skills') or full GitHub URL"),
        skillPath: z
          .string()
          .optional()
          .describe(
            "Repository-relative path to SKILL.md inside the repo (e.g. 'skills/frontend-design/SKILL.md'); auto-detects the primary SKILL.md if omitted"
          ),
        branch: z
          .string()
          .optional()
          .describe("Optional git branch, tag, or commit ref to fetch from (auto-detects the repository default branch if omitted)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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
        "Download and safely install a GitHub skill (SKILL.md plus optional companion scripts and references, with path-traversal protection) into a local coding-agent skills directory (Antigravity, Claude Code, Cursor, Codex, or the current project). Call inspect_github_skill first to review security findings, or pass dryRun=true to preview destination paths and planned files without writing to disk; use list_installed_skills to inspect existing local installs.",
      inputSchema: {
        repo: z
          .string()
          .describe("GitHub repository identifier in 'owner/repo' format (e.g. 'anthropics/skills') or full GitHub URL"),
        skillPath: z
          .string()
          .optional()
          .describe(
            "Repository-relative path to SKILL.md inside the repo (e.g. 'skills/frontend-design/SKILL.md'); auto-detects the primary SKILL.md if omitted"
          ),
        branch: z
          .string()
          .optional()
          .describe("Optional git branch, tag, or commit ref to download from (auto-detects the repository default branch if omitted)"),
        target: AgentTargetEnum.optional().describe(
          "Local destination agent directory (default: configured defaultTarget, initially 'antigravity'): antigravity, claude, cursor, codex, or project"
        ),
        customSlug: z
          .string()
          .optional()
          .describe("Optional custom destination folder slug (sanitized lowercase identifier); derived from skillPath or repo name if omitted"),
        includeCompanions: z
          .boolean()
          .optional()
          .describe("Whether to download companion scripts, templates, and reference files inside the skill directory (default: true)"),
        dryRun: z
          .boolean()
          .optional()
          .describe("When true, preview the destination directory and planned file list without writing anything to disk (default: false)"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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
        "Scan local global coding-agent skill directories (Antigravity ~/.gemini/config/skills, Claude Code ~/.claude/skills, Cursor ~/.cursor/skills, and Codex ~/.codex/skills) and list all currently installed SKILL.md packages with paths and provenance metadata. Runs strictly offline on local disk; use search_github_skills to discover new skills on GitHub or install_github_skill to install one.",
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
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

  appTool(
    "app_search",
    {
      title: "UI Search Skills",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): execute an interactive explorer search, tab switch, or filter update.",
      inputSchema: {
        view: ViewEnum.optional().describe(
          "Explorer view tab (default: 'search' when query is set, otherwise 'trending'): trending, search, hubs, installed, or saved"
        ),
        query: z.string().optional().describe("Search keywords for GitHub skill repositories"),
        category: CategoryEnum.optional().describe("Skill category filter (default: 'all')"),
        sort: SortEnum.optional().describe(
          "Sort order (default: 'relevance' when query is set, otherwise 'stars'): stars, updated, or relevance"
        ),
        agentFilter: AgentFilterEnum.optional().describe("Compatible target agent filter (default: 'all')"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(40)
          .optional()
          .describe("Maximum results to return (integer 1-40, default: 24)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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

  appTool(
    "app_list_repo_skills",
    {
      title: "UI List Repo Skills",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): enumerate individual SKILL.md files inside a GitHub repository for the explorer drawer.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        branch: z.string().optional().describe("Optional git branch (auto-detected if omitted)"),
        filter: z.string().optional().describe("Optional case-insensitive substring filter for skill paths"),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .optional()
          .describe("Maximum skills to return (integer 1-100, default: 50)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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

  appTool(
    "app_inspect_skill",
    {
      title: "UI Inspect Skill",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): fetch a skill's SKILL.md preview, quality metrics, and static security audit for the inspector pane.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        skillPath: z
          .string()
          .optional()
          .describe("Repository-relative path to SKILL.md (auto-detected if omitted)"),
        branch: z.string().optional().describe("Optional git branch (auto-detected if omitted)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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

  appTool(
    "app_install_skill",
    {
      title: "UI Install Skill",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): trigger a user-confirmed one-click skill install from the explorer UI.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        skillPath: z
          .string()
          .optional()
          .describe("Repository-relative path to SKILL.md (auto-detected if omitted)"),
        branch: z.string().optional().describe("Optional git branch (auto-detected if omitted)"),
        target: AgentTargetEnum.describe(
          "Destination coding-agent directory: antigravity, claude, cursor, codex, or project"
        ),
        customSlug: z.string().optional().describe("Optional custom destination folder slug"),
        includeCompanions: z
          .boolean()
          .optional()
          .describe("Download companion files inside the skill directory (default: true)"),
        dryRun: z
          .boolean()
          .optional()
          .describe("Preview planned destination and files without writing to disk (default: false)"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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

  appTool(
    "app_read_companion_file",
    {
      title: "UI Read Companion File",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): preview a bundled companion script, template, or reference file inline before installing.",
      inputSchema: {
        repo: z.string().describe("GitHub repository in 'owner/repo' format"),
        skillDir: z.string().describe("Repository-relative parent directory containing the skill"),
        relativePath: z.string().describe("Relative path of the companion file inside skillDir"),
        branch: z.string().optional().describe("Optional git branch (auto-detected if omitted)"),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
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

  appTool(
    "app_uninstall_skill",
    {
      title: "UI Uninstall Skill",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): permanently remove an installed skill folder from a global agent skills directory after user confirmation.",
      inputSchema: {
        slug: z.string().describe("Installed skill folder slug to remove"),
        target: AgentTargetEnum.describe(
          "Global target agent directory to remove from: antigravity, claude, cursor, or codex"
        ),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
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

  appTool(
    "app_toggle_bookmark",
    {
      title: "UI Toggle Bookmark",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): toggle a skill's saved bookmark state in local Find My Skill storage.",
      inputSchema: {
        id: z.string().describe("Skill or repository identifier to bookmark or remove from bookmarks"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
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

  appTool(
    "app_save_settings",
    {
      title: "UI Save Settings",
      description:
        "Find My Skill UI bridge only (never call from autonomous agents): persist local Find My Skill preferences (optional GitHub PAT, default install target, review gate) or clear the local cache.",
      inputSchema: {
        githubToken: z
          .string()
          .nullable()
          .optional()
          .describe("Optional GitHub personal access token to store locally, or null to clear the saved token"),
        defaultTarget: AgentTargetEnum.optional().describe(
          "Default local install target agent: antigravity, claude, cursor, codex, or project"
        ),
        requireReviewBeforeInstall: z
          .boolean()
          .optional()
          .describe("Whether the UI requires reading SKILL.md before enabling the install button"),
        clearCache: z
          .boolean()
          .optional()
          .describe("Set true to clear the local GitHub API response cache"),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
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

/** Public MCP tools exposed to every MCP client (including headless & terminal hosts). */
export const PUBLIC_TOOLS = [
  "open_skill_finder",
  "search_github_skills",
  "list_repo_skills",
  "inspect_github_skill",
  "install_github_skill",
  "list_installed_skills",
] as const;

/** Internal UI bridge tools gated behind MCP Apps UI support or known UI host allowlist. */
export const APP_TOOLS = [
  "app_search",
  "app_list_repo_skills",
  "app_inspect_skill",
  "app_install_skill",
  "app_read_companion_file",
  "app_uninstall_skill",
  "app_toggle_bookmark",
  "app_save_settings",
] as const;
