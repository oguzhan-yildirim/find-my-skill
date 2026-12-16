import type {
  AgentTarget,
  CompanionFilePreview,
  InspectedSkill,
  RateLimitInfo,
  RepoSkillEntry,
  SkillCategory,
  SkillRepoCard,
  SortOption,
} from "../shared/types.js";
import { VERSION } from "../shared/version.js";
import { CURATED_REPOS, inferCategories, inferCompatibleAgents } from "./curated.js";
import { deriveSkillSlug, parseSkillMarkdown } from "./parser.js";
import { analyzeSkillSecurity } from "./security.js";
import type { PluginStorage } from "./storage.js";

const GITHUB_API_BASE = "https://api.github.com";
const USER_AGENT = `find-my-skill-mcp/${VERSION} (+https://github.com/oguzhan-yildirim/find-my-skill)`;
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min
const TREE_CACHE_TTL_MS = 60 * 60 * 1000; // 60 min
const RAW_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min

interface GitHubRepoItem {
  full_name: string;
  name: string;
  owner: { login: string; avatar_url?: string };
  html_url: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  updated_at: string;
  pushed_at?: string;
  default_branch: string;
  topics?: string[];
  license?: { spdx_id?: string; name?: string } | null;
  homepage?: string | null;
}

interface GitHubTreeItem {
  path: string;
  type: "blob" | "tree";
  size?: number;
}

interface GitHubCodeItem {
  name: string;
  path: string;
  html_url: string;
  repository: {
    full_name: string;
    name: string;
    owner: { login: string; avatar_url?: string };
    html_url: string;
    description: string | null;
    default_branch?: string;
  };
}

export class GitHubSkillClient {
  private readonly storage: PluginStorage;
  private rateLimit: RateLimitInfo = {
    remaining: null,
    limit: null,
    resetAt: null,
    authenticated: false,
    mode: "public",
  };

  constructor(storage: PluginStorage) {
    this.storage = storage;
  }

  getRateLimit(): RateLimitInfo {
    const hasToken = Boolean(this.storage.getGithubToken());
    return {
      ...this.rateLimit,
      authenticated: hasToken,
      mode: hasToken ? "authenticated" : "public",
    };
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/vnd.github+json",
      "User-Agent": USER_AGENT,
      "X-GitHub-Api-Version": "2022-11-28",
    };
    const token = this.storage.getGithubToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }

  private captureRateLimit(res: Response): void {
    const remaining = res.headers.get("x-ratelimit-remaining");
    const limit = res.headers.get("x-ratelimit-limit");
    const reset = res.headers.get("x-ratelimit-reset");
    const hasToken = Boolean(this.storage.getGithubToken());
    if (remaining !== null || limit !== null) {
      this.rateLimit = {
        remaining: remaining ? Number(remaining) : this.rateLimit.remaining,
        limit: limit ? Number(limit) : this.rateLimit.limit,
        resetAt: reset ? new Date(Number(reset) * 1000).toISOString() : this.rateLimit.resetAt,
        authenticated: hasToken,
        mode: hasToken ? "authenticated" : "public",
      };
    }
  }

  private async fetchJson<T>(url: string, timeoutMs = 12000): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        headers: this.buildHeaders(),
        signal: controller.signal,
      });
      this.captureRateLimit(res);
      if (!res.ok) {
        let msg = `GitHub API HTTP ${res.status}`;
        try {
          const errBody = (await res.json()) as { message?: string };
          if (errBody.message) msg = errBody.message;
        } catch {
          // Ignore non-JSON body
        }
        throw new Error(msg);
      }
      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async fetchRawText(url: string, timeoutMs = 10000): Promise<string> {
    const cached = this.storage.getCache<string>(`raw:${url}`);
    if (cached !== undefined) return cached;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { "User-Agent": USER_AGENT };
      const token = this.storage.getGithubToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(url, { headers, signal: controller.signal });
      if (!res.ok) {
        throw new Error(`Failed to fetch raw file (${res.status}): ${url}`);
      }
      const text = await res.text();
      this.storage.setCache(`raw:${url}`, text, RAW_CACHE_TTL_MS);
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  private mapRepoToCard(item: GitHubRepoItem): SkillRepoCard {
    const desc = item.description || "";
    const topics = Array.isArray(item.topics) ? item.topics : [];
    const curated = CURATED_REPOS.find(
      (c) => c.fullName.toLowerCase() === item.full_name.toLowerCase()
    );
    const haystack = `${item.full_name} ${desc} ${topics.join(" ")}`.toLowerCase();
    const isHub =
      curated?.isMultiSkillHub ??
      (haystack.includes("awesome") ||
        haystack.includes("collection") ||
        haystack.includes("catalog") ||
        haystack.includes("3,000") ||
        item.name.toLowerCase() === "skills" ||
        item.name.toLowerCase().endsWith("-skills") ||
        haystack.includes("sub-skills"));

    return {
      id: item.full_name,
      kind: "repo",
      name: curated?.name ?? item.name,
      slug: item.name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-"),
      fullName: item.full_name,
      owner: item.owner.login,
      repo: item.name,
      ownerAvatar: item.owner.avatar_url,
      defaultBranch: item.default_branch || "main",
      description: desc || curated?.description || "GitHub AI Agent Skill repository",
      stars: item.stargazers_count,
      forks: item.forks_count,
      updatedAt: item.pushed_at || item.updated_at,
      license: item.license?.spdx_id && item.license.spdx_id !== "NOASSERTION"
        ? item.license.spdx_id
        : curated?.license,
      homepage: item.homepage || undefined,
      htmlUrl: item.html_url,
      topics: topics.slice(0, 8),
      categories: curated?.categories ?? inferCategories(`${item.name} ${desc}`, topics),
      compatibleAgents:
        curated?.compatibleAgents ?? inferCompatibleAgents(`${item.full_name} ${desc}`, topics),
      isMultiSkillHub: isHub,
      estimatedSkillCount: curated?.estimatedSkillCount,
      curatedBadge: curated?.curatedBadge,
    };
  }

  async searchSkills(params: {
    query?: string;
    category?: SkillCategory;
    sort?: SortOption;
    agentFilter?: AgentTarget | "all";
    view?: "trending" | "search" | "hubs";
    limit?: number;
  }): Promise<{ items: SkillRepoCard[]; totalCount: number; sourceNote: string; error?: string }> {
    const query = (params.query || "").trim();
    const category = params.category || "all";
    const sort = params.sort || "stars";
    const agentFilter = params.agentFilter || "all";
    const view = params.view || (query ? "search" : "trending");
    const limit = Math.min(Math.max(params.limit || 24, 1), 40);

    const cacheKey = `search:${view}:${query.toLowerCase()}:${category}:${sort}:${agentFilter}:${limit}`;
    const cached = this.storage.getCache<{
      items: SkillRepoCard[];
      totalCount: number;
      sourceNote: string;
    }>(cacheKey);
    if (cached) {
      return cached;
    }

    const merged = new Map<string, SkillRepoCard>();
    let liveTotal = 0;
    let liveError: string | undefined;
    let sourceParts: string[] = [];

    // 1. Seed with matching curated repos for high-signal recall
    const curatedMatches = CURATED_REPOS.filter((repo) => {
      if (view === "hubs" && !repo.isMultiSkillHub) return false;
      if (category !== "all" && !repo.categories.includes(category)) return false;
      if (agentFilter !== "all" && !repo.compatibleAgents.includes(agentFilter)) return false;
      if (!query) return true;
      const hay = `${repo.name} ${repo.fullName} ${repo.description} ${repo.topics.join(" ")}`.toLowerCase();
      return query
        .toLowerCase()
        .split(/\s+/)
        .every((tok) => hay.includes(tok));
    });

    for (const c of curatedMatches) {
      merged.set(c.fullName.toLowerCase(), { ...c });
    }

    // 2. Live GitHub Repository Search (works with OR without token!)
    try {
      const ghSort = sort === "updated" ? "updated" : sort === "stars" ? "stars" : "";
      const ghQuery = this.buildRepoSearchQuery({ query, category, agentFilter, view });
      const url = new URL(`${GITHUB_API_BASE}/search/repositories`);
      url.searchParams.set("q", ghQuery);
      if (ghSort) {
        url.searchParams.set("sort", ghSort);
        url.searchParams.set("order", "desc");
      }
      url.searchParams.set("per_page", String(Math.min(limit, 30)));

      const repoRes = await this.fetchJson<{ total_count: number; items: GitHubRepoItem[] }>(
        url.toString()
      );
      liveTotal = repoRes.total_count;
      sourceParts.push(`Live GitHub Repo Search (${repoRes.items.length} fetched of ${liveTotal.toLocaleString()})`);

      for (const item of repoRes.items || []) {
        const card = this.mapRepoToCard(item);
        if (view === "hubs" && !card.isMultiSkillHub) continue;
        if (category !== "all" && !card.categories.includes(category) && !query) continue;
        if (agentFilter !== "all" && !card.compatibleAgents.includes(agentFilter)) continue;
        merged.set(card.fullName.toLowerCase(), card);
      }

      // 3. Optional Deep Code Search when GITHUB_TOKEN is available & user typed a query
      if (query && this.storage.getGithubToken()) {
        try {
          const codeUrl = new URL(`${GITHUB_API_BASE}/search/code`);
          codeUrl.searchParams.set("q", `filename:SKILL.md ${query}`);
          codeUrl.searchParams.set("per_page", "12");
          const codeRes = await this.fetchJson<{ total_count: number; items: GitHubCodeItem[] }>(
            codeUrl.toString()
          );
          if (codeRes.items?.length) {
            sourceParts.push(`Deep SKILL.md Code Search (+${codeRes.items.length} direct files)`);
            for (const ci of codeRes.items) {
              const id = `${ci.repository.full_name}::${ci.path}`;
              const slug = deriveSkillSlug(ci.path, ci.repository.name);
              const existingRepo = merged.get(ci.repository.full_name.toLowerCase());
              const card: SkillRepoCard = {
                id,
                kind: "skill",
                name: slug,
                slug,
                fullName: ci.repository.full_name,
                owner: ci.repository.owner.login,
                repo: ci.repository.name,
                ownerAvatar: ci.repository.owner.avatar_url,
                defaultBranch: existingRepo?.defaultBranch || ci.repository.default_branch || "main",
                skillPath: ci.path,
                description:
                  ci.repository.description || `Direct SKILL.md match at ${ci.path}`,
                stars: existingRepo?.stars ?? 0,
                forks: existingRepo?.forks ?? 0,
                updatedAt: existingRepo?.updatedAt ?? new Date().toISOString(),
                htmlUrl: ci.html_url,
                topics: existingRepo?.topics ?? ["skill-md"],
                categories: inferCategories(`${slug} ${ci.path} ${ci.repository.description || ""}`, []),
                compatibleAgents: ["antigravity", "claude", "cursor", "codex"],
                isMultiSkillHub: false,
                curatedBadge: "Direct SKILL.md Match",
              };
              merged.set(id.toLowerCase(), card);
            }
          }
        } catch {
          // Code search can hit secondary rate limits; ignore gracefully
        }
      }
    } catch (err) {
      liveError = err instanceof Error ? err.message : String(err);
      sourceParts.push("Curated Offline-Warm Registry (GitHub live lookup unavailable)");
    }

    let items = Array.from(merged.values());

    // Final sort
    if (sort === "updated") {
      items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    } else if (sort === "stars") {
      items.sort((a, b) => b.stars - a.stars);
    } else if (query) {
      const qLower = query.toLowerCase();
      items.sort((a, b) => {
        const aScore = this.relevanceScore(a, qLower);
        const bScore = this.relevanceScore(b, qLower);
        return bScore - aScore;
      });
    } else {
      items.sort((a, b) => b.stars - a.stars);
    }

    items = items.slice(0, limit);
    const result = {
      items,
      totalCount: Math.max(liveTotal, items.length),
      sourceNote: sourceParts.join(" · ") || "Curated Registry",
      error: liveError,
    };

    if (!liveError) {
      this.storage.setCache(cacheKey, result, SEARCH_CACHE_TTL_MS);
    }
    return result;
  }

  private relevanceScore(card: SkillRepoCard, qLower: string): number {
    let score = Math.log10(Math.max(card.stars, 10)) * 12;
    if (card.name.toLowerCase().includes(qLower)) score += 60;
    if (card.fullName.toLowerCase().includes(qLower)) score += 45;
    if (card.description.toLowerCase().includes(qLower)) score += 30;
    if (card.topics.some((t) => t.toLowerCase().includes(qLower))) score += 25;
    if (card.kind === "skill") score += 20;
    if (card.curatedBadge) score += 10;
    return score;
  }

  private buildRepoSearchQuery(opts: {
    query: string;
    category: SkillCategory;
    agentFilter: AgentTarget | "all";
    view: "trending" | "search" | "hubs";
  }): string {
    const parts: string[] = [];

    if (opts.query) {
      parts.push(opts.query);
    }

    if (opts.view === "hubs") {
      parts.push("(awesome-claude-skills OR awesome-agent-skills OR topic:agent-skills OR topic:antigravity-skills)");
      parts.push("skills");
    } else if (opts.agentFilter === "antigravity" || opts.category === "antigravity") {
      parts.push("(topic:antigravity-skills OR antigravity-skills OR antigravity skill)");
    } else if (opts.agentFilter === "claude") {
      parts.push("(topic:claude-skills OR topic:agent-skills OR claude-skills)");
    } else if (opts.agentFilter === "cursor") {
      parts.push("(topic:cursor-skills OR topic:agent-skills OR cursor skills)");
    } else if (opts.agentFilter === "codex") {
      parts.push("(topic:codex-skills OR topic:agent-skills OR codex skills)");
    } else {
      parts.push("(topic:agent-skills OR topic:claude-skills OR topic:antigravity-skills)");
    }

    if (opts.category !== "all" && opts.category !== "antigravity") {
      const catTermMap: Record<string, string> = {
        frontend: "(react OR frontend OR nextjs OR css OR web)",
        backend: "(backend OR api OR sql OR postgres OR python OR rust)",
        testing: "(testing OR playwright OR tdd OR qa OR review)",
        devops: "(devops OR docker OR kubernetes OR cloud OR ci)",
        security: "(security OR audit OR safety OR pentest)",
        "ai-agents": "(mcp OR agent OR workflow OR llm)",
        architecture: "(architecture OR diagram OR graph OR ast)",
        design: "(design OR ui OR svg OR figma OR diagram)",
        productivity: "(productivity OR docs OR pdf OR automation)",
      };
      const extra = catTermMap[opts.category];
      if (extra && !opts.query) {
        parts.push(extra);
      }
    }

    parts.push("archived:false");
    return parts.join(" ");
  }

  async getRepoMeta(fullName: string): Promise<{
    defaultBranch: string;
    stars: number;
    updatedAt: string;
    license?: string;
    description: string;
  }> {
    const cacheKey = `repoMeta:${fullName.toLowerCase()}`;
    const cached = this.storage.getCache<{
      defaultBranch: string;
      stars: number;
      updatedAt: string;
      license?: string;
      description: string;
    }>(cacheKey);
    if (cached) return cached;

    try {
      const repo = await this.fetchJson<GitHubRepoItem>(`${GITHUB_API_BASE}/repos/${fullName}`);
      const meta = {
        defaultBranch: repo.default_branch || "main",
        stars: repo.stargazers_count,
        updatedAt: repo.pushed_at || repo.updated_at,
        license: repo.license?.spdx_id && repo.license.spdx_id !== "NOASSERTION"
          ? repo.license.spdx_id
          : undefined,
        description: repo.description || "",
      };
      this.storage.setCache(cacheKey, meta, TREE_CACHE_TTL_MS);
      return meta;
    } catch {
      const curated = CURATED_REPOS.find(
        (c) => c.fullName.toLowerCase() === fullName.toLowerCase()
      );
      return {
        defaultBranch: curated?.defaultBranch || "main",
        stars: curated?.stars || 0,
        updatedAt: curated?.updatedAt || "",
        license: curated?.license,
        description: curated?.description || "",
      };
    }
  }

  async getRepoTree(fullName: string, branch?: string): Promise<{
    defaultBranch: string;
    tree: GitHubTreeItem[];
    truncated: boolean;
  }> {
    const resolvedBranch = branch || (await this.getRepoMeta(fullName)).defaultBranch;
    const cacheKey = `tree:${fullName.toLowerCase()}@${resolvedBranch}`;
    const cached = this.storage.getCache<{
      defaultBranch: string;
      tree: GitHubTreeItem[];
      truncated: boolean;
    }>(cacheKey);
    if (cached) return cached;

    const data = await this.fetchJson<{ tree: GitHubTreeItem[]; truncated?: boolean }>(
      `${GITHUB_API_BASE}/repos/${fullName}/git/trees/${encodeURIComponent(resolvedBranch)}?recursive=1`
    );
    const result = {
      defaultBranch: resolvedBranch,
      tree: (data.tree || []).filter((item) => item.type === "blob"),
      truncated: Boolean(data.truncated),
    };
    this.storage.setCache(cacheKey, result, TREE_CACHE_TTL_MS);
    return result;
  }

  async listRepoSkills(
    fullName: string,
    opts?: { branch?: string; filter?: string; limit?: number }
  ): Promise<{
    fullName: string;
    defaultBranch: string;
    totalSkills: number;
    skills: RepoSkillEntry[];
    truncated: boolean;
  }> {
    const limit = Math.min(Math.max(opts?.limit ?? 40, 1), 100);
    const filter = (opts?.filter || "").trim().toLowerCase();
    const { defaultBranch, tree, truncated } = await this.getRepoTree(fullName, opts?.branch);
    const repoName = fullName.split("/")[1] || fullName;

    const skillBlobs = tree.filter((item) => /(?:^|\/)SKILL\.md$/i.test(item.path));

    // Filter before enriching frontmatter so searching huge hubs is fast
    const matchingBlobs = filter
      ? skillBlobs.filter((b) => b.path.toLowerCase().includes(filter))
      : skillBlobs;

    const sliced = matchingBlobs.slice(0, limit);

    // Map companion files inside each skill directory
    const entries: RepoSkillEntry[] = sliced.map((blob) => {
      const lastSlash = blob.path.lastIndexOf("/");
      const skillDir = lastSlash === -1 ? "" : blob.path.slice(0, lastSlash);
      const slug = deriveSkillSlug(blob.path, repoName);

      // Only gather companions when the skill lives in its own subdirectory (not repo root with 500 unrelated files)
      const companionFiles = skillDir
        ? tree
            .filter(
              (f) =>
                f.path.startsWith(`${skillDir}/`) &&
                f.path !== blob.path &&
                !f.path.includes("/node_modules/")
            )
            .map((f) => f.path.slice(skillDir.length + 1))
            .slice(0, 30)
        : [];

      const encodedPath = blob.path
        .split("/")
        .map((seg) => encodeURIComponent(seg))
        .join("/");

      return {
        id: `${fullName}::${blob.path}`,
        fullName,
        defaultBranch,
        skillPath: blob.path,
        skillDir,
        slug,
        name: slug,
        description: "",
        companionFiles,
        htmlUrl: `https://github.com/${fullName}/blob/${encodeURIComponent(defaultBranch)}/${encodedPath}`,
        rawUrl: `https://raw.githubusercontent.com/${fullName}/${encodeURIComponent(defaultBranch)}/${encodedPath}`,
      };
    });

    // Concurrently enrich the first 16 entries with real YAML frontmatter via raw.githubusercontent.com
    const enrichCount = Math.min(entries.length, 16);
    const concurrency = 6;
    let cursor = 0;
    const workers = Array.from({ length: Math.min(concurrency, enrichCount) }, async () => {
      while (cursor < enrichCount) {
        const idx = cursor++;
        const entry = entries[idx];
        try {
          const md = await this.fetchRawText(entry.rawUrl, 6000);
          const parsed = parseSkillMarkdown(md, entry.slug);
          entry.name = parsed.name;
          entry.description = parsed.description;
        } catch {
          entry.description = `Skill located at ${entry.skillPath}`;
        }
      }
    });
    await Promise.all(workers);

    for (let i = enrichCount; i < entries.length; i++) {
      if (!entries[i].description) {
        entries[i].description = `SKILL.md at ${entries[i].skillPath} — click Preview to inspect full instructions.`;
      }
    }

    return {
      fullName,
      defaultBranch,
      totalSkills: matchingBlobs.length,
      skills: entries,
      truncated,
    };
  }

  async inspectSkill(params: {
    fullName: string;
    skillPath?: string;
    branch?: string;
  }): Promise<InspectedSkill> {
    const meta = await this.getRepoMeta(params.fullName);
    const defaultBranch = params.branch || meta.defaultBranch;
    const repoName = params.fullName.split("/")[1] || params.fullName;

    let skillPath = params.skillPath?.replace(/^\/+/, "");
    let companionFiles: string[] = [];

    // Locate SKILL.md and companion files via tree
    try {
      const { tree } = await this.getRepoTree(params.fullName, defaultBranch);
      if (!skillPath) {
        const rootSkill = tree.find((f) => /^SKILL\.md$/i.test(f.path));
        const anySkill = tree.find((f) => /(?:^|\/)SKILL\.md$/i.test(f.path));
        const readmeFallback = tree.find((f) => /^README\.md$/i.test(f.path));
        skillPath = rootSkill?.path || anySkill?.path || readmeFallback?.path || "SKILL.md";
      }

      const lastSlash = skillPath.lastIndexOf("/");
      const skillDir = lastSlash === -1 ? "" : skillPath.slice(0, lastSlash);
      if (skillDir) {
        companionFiles = tree
          .filter(
            (f) =>
              f.path.startsWith(`${skillDir}/`) &&
              f.path !== skillPath &&
              !f.path.includes("/node_modules/")
          )
          .map((f) => f.path.slice(skillDir.length + 1))
          .slice(0, 40);
      }
    } catch {
      skillPath = skillPath || "SKILL.md";
    }

    const encodedPath = skillPath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");
    const rawUrl = `https://raw.githubusercontent.com/${params.fullName}/${encodeURIComponent(defaultBranch)}/${encodedPath}`;
    const htmlUrl = `https://github.com/${params.fullName}/blob/${encodeURIComponent(defaultBranch)}/${encodedPath}`;

    const rawMarkdown = await this.fetchRawText(rawUrl);
    const slug = deriveSkillSlug(skillPath, repoName);
    const parsed = parseSkillMarkdown(rawMarkdown, slug, meta.description);

    const lastSlash = skillPath.lastIndexOf("/");
    const skillDir = lastSlash === -1 ? "" : skillPath.slice(0, lastSlash);

    // Also security-scan up to 3 companion scripts (sh, py, js, ts, ps1)
    const scriptExts = /\.(?:sh|bash|zsh|py|js|mjs|ts|ps1)$/i;
    const companionScripts = companionFiles.filter((f) => scriptExts.test(f)).slice(0, 3);
    const companionTexts: Array<{ path: string; content: string }> = [];
    for (const rel of companionScripts) {
      try {
        const fullRel = skillDir ? `${skillDir}/${rel}` : rel;
        const encRel = fullRel.split("/").map(encodeURIComponent).join("/");
        const scriptUrl = `https://raw.githubusercontent.com/${params.fullName}/${encodeURIComponent(defaultBranch)}/${encRel}`;
        const text = await this.fetchRawText(scriptUrl, 5000);
        if (text.length <= 40000) {
          companionTexts.push({ path: rel, content: text });
        }
      } catch {
        // Skip unreadable companion script
      }
    }

    const security = analyzeSkillSecurity(rawMarkdown, companionTexts);
    const id = `${params.fullName}::${skillPath}`;

    return {
      id,
      fullName: params.fullName,
      defaultBranch,
      skillPath,
      skillDir,
      slug,
      name: parsed.name,
      description: parsed.description,
      rawMarkdown,
      bodyMarkdown: parsed.bodyMarkdown,
      frontmatter: parsed.frontmatter,
      headings: parsed.headings,
      wordCount: parsed.wordCount,
      lineCount: parsed.lineCount,
      qualityScore: parsed.qualityScore,
      qualityNotes: parsed.qualityNotes,
      companionFiles,
      htmlUrl,
      rawUrl,
      repoStars: meta.stars,
      repoUpdatedAt: meta.updatedAt,
      repoLicense: meta.license,
      security,
      installedTargets: [],
      bookmarked: this.storage.getBookmarks().includes(id) || this.storage.getBookmarks().includes(params.fullName),
    };
  }

  async readCompanionFile(params: {
    fullName: string;
    skillDir: string;
    relativePath: string;
    branch?: string;
  }): Promise<CompanionFilePreview> {
    const cleanedRel = params.relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!cleanedRel || cleanedRel.includes("..") || cleanedRel.includes("\0")) {
      throw new Error(`Invalid companion file path: ${params.relativePath}`);
    }
    const defaultBranch = params.branch || (await this.getRepoMeta(params.fullName)).defaultBranch;
    const repoRel = params.skillDir ? `${params.skillDir}/${cleanedRel}` : cleanedRel;
    const encoded = repoRel.split("/").map(encodeURIComponent).join("/");
    const rawUrl = `https://raw.githubusercontent.com/${params.fullName}/${encodeURIComponent(defaultBranch)}/${encoded}`;
    const fullText = await this.fetchRawText(rawUrl, 8000);
    const maxChars = 32000;
    const truncated = fullText.length > maxChars;
    return {
      path: cleanedRel,
      content: truncated ? `${fullText.slice(0, maxChars)}\n\n… (truncated at 32,000 chars)` : fullText,
      sizeBytes: Buffer.byteLength(fullText, "utf8"),
      truncated,
    };
  }
}
