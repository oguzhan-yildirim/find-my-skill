import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useApp, useHostStyles } from "@modelcontextprotocol/ext-apps/react";
import { VERSION } from "../shared/version.js";
import {
  Search,
  Star,
  Flame,
  FolderTree,
  HardDriveDownload,
  Bookmark,
  Settings,
  ShieldCheck,
  Download,
  ExternalLink,
  Loader2,
  Clock,
  X,
  CheckCircle2,
  Trash2,
  AlertTriangle,
  RefreshCw,
} from "lucide-react";
import type {
  AgentTarget,
  AppSettingsView,
  CompanionFilePreview,
  InspectedSkill,
  InstallSkillResult,
  InstalledSkillInfo,
  RateLimitInfo,
  RepoSkillEntry,
  SearchResultPayload,
  SkillCategory,
  SkillRepoCard,
  SortOption,
} from "../shared/types.js";
import { RepoExplorerModal } from "./components/RepoExplorerModal.js";
import { SettingsModal } from "./components/SettingsModal.js";
import { SkillDetailModal } from "./components/SkillDetailModal.js";

const CATEGORIES: Array<{ id: SkillCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "antigravity", label: "Antigravity" },
  { id: "ai-agents", label: "AI Agents" },
  { id: "frontend", label: "Frontend" },
  { id: "backend", label: "Backend" },
  { id: "testing", label: "Testing & QA" },
  { id: "design", label: "Design & UI" },
  { id: "architecture", label: "Architecture" },
  { id: "security", label: "Security" },
  { id: "devops", label: "DevOps" },
  { id: "productivity", label: "Productivity" },
];

const QUICK_QUERIES = ["playwright", "react", "security", "postgres", "diagram", "seo", "docker"];

function formatStars(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}k`;
  return String(n);
}

function formatRelativeTime(iso: string): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return "recently";
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${Math.max(1, mins)}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

const DEFAULT_SETTINGS: AppSettingsView = {
  hasGithubToken: false,
  tokenHint: null,
  defaultTarget: "antigravity",
  requireReviewBeforeInstall: true,
  cacheEntries: 0,
  dataDir: "~/.find-my-skill",
};

const DEFAULT_RATE_LIMIT: RateLimitInfo = {
  remaining: null,
  limit: null,
  resetAt: null,
  authenticated: false,
  mode: "public",
};

export const AppView: React.FC = () => {
  const [activeTab, setActiveTab] = useState<"trending" | "hubs" | "installed" | "saved">("trending");
  const [queryInput, setQueryInput] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [category, setCategory] = useState<SkillCategory>("all");
  const [sort, setSort] = useState<SortOption>("stars");
  const [agentFilter, setAgentFilter] = useState<AgentTarget | "all">("all");

  const [items, setItems] = useState<SkillRepoCard[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [sourceNote, setSourceNote] = useState("Connecting to Find My Skill…");
  const [installed, setInstalled] = useState<InstalledSkillInfo[]>([]);
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [rateLimit, setRateLimit] = useState<RateLimitInfo>(DEFAULT_RATE_LIMIT);
  const [settings, setSettings] = useState<AppSettingsView>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState<string | null>(null);

  // Repo Explorer drawer state
  const [activeRepo, setActiveRepo] = useState<SkillRepoCard | null>(null);
  const [repoSkills, setRepoSkills] = useState<RepoSkillEntry[]>([]);
  const [repoTotalSkills, setRepoTotalSkills] = useState(0);
  const [repoLoading, setRepoLoading] = useState(false);
  const [repoError, setRepoError] = useState<string | null>(null);

  // Skill Detail & Security Audit drawer state
  const [detailOpen, setDetailOpen] = useState(false);
  const [inspectedSkill, setInspectedSkill] = useState<InspectedSkill | null>(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);

  // Settings modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Toast feedback
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);
  const receivedInitialRef = useRef(false);

  const showToast = useCallback((text: string, isError = false) => {
    setToast({ text, isError });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4200);
  }, []);

  const hydratePayload = useCallback((payload: SearchResultPayload) => {
    receivedInitialRef.current = true;
    setItems(payload.items || []);
    setTotalCount(payload.totalCount || 0);
    setSourceNote(payload.sourceNote || "GitHub Skill Registry");
    setInstalled(payload.installed || []);
    setBookmarks(payload.bookmarks || []);
    if (payload.rateLimit) setRateLimit(payload.rateLimit);
    if (payload.settings) setSettings(payload.settings);
    setBannerError(payload.error || null);
    if (payload.query !== undefined) {
      setQueryInput(payload.query);
      setSubmittedQuery(payload.query);
    }
    if (payload.category) setCategory(payload.category);
    if (payload.sort) setSort(payload.sort);
    if (payload.agentFilter) setAgentFilter(payload.agentFilter);
    if (payload.view === "hubs" || payload.view === "installed" || payload.view === "saved") {
      setActiveTab(payload.view);
    } else {
      setActiveTab("trending");
    }
    setLoading(false);
  }, []);

  const { app, isConnected, error: connectError } = useApp({
    appInfo: { name: "Find My Skill", version: VERSION },
    capabilities: {},
    onAppCreated: (createdApp) => {
      createdApp.ontoolinput = (params) => {
        setLoading(true);
        const args = params.arguments as Record<string, unknown> | undefined;
        if (typeof args?.query === "string") {
          setQueryInput(args.query);
          setSubmittedQuery(args.query);
        }
      };
      createdApp.ontoolresult = (result) => {
        const sc = result.structuredContent as unknown as SearchResultPayload | undefined;
        if (sc && Array.isArray(sc.items)) {
          hydratePayload(sc);
        } else {
          setLoading(false);
        }
      };
      createdApp.ontoolcancelled = () => {
        setLoading(false);
      };
    },
  });

  useHostStyles(app, app?.getHostContext());

  const callTool = useCallback(
    async <T,>(name: string, args: Record<string, unknown>): Promise<T> => {
      if (!app) throw new Error("Not connected to MCP host");
      const res = await app.callServerTool({ name, arguments: args });
      if (res.isError) {
        const errText =
          res.content?.find((c) => c.type === "text")?.text || `Tool ${name} failed`;
        throw new Error(errText);
      }
      return res.structuredContent as unknown as T;
    },
    [app]
  );

  const runSearch = useCallback(
    async (overrides?: {
      view?: "trending" | "search" | "hubs" | "installed" | "saved";
      query?: string;
      category?: SkillCategory;
      sort?: SortOption;
      agentFilter?: AgentTarget | "all";
    }) => {
      if (!app) return;
      const nextQuery = overrides?.query !== undefined ? overrides.query : submittedQuery;
      const nextCat = overrides?.category !== undefined ? overrides.category : category;
      const nextSort = overrides?.sort !== undefined ? overrides.sort : sort;
      const nextAgent = overrides?.agentFilter !== undefined ? overrides.agentFilter : agentFilter;
      const nextView =
        overrides?.view ?? (activeTab === "hubs" ? "hubs" : nextQuery.trim() ? "search" : "trending");

      setLoading(true);
      setBannerError(null);
      try {
        const payload = await callTool<SearchResultPayload>("app_search", {
          view: nextView,
          query: nextQuery,
          category: nextCat,
          sort: nextSort,
          agentFilter: nextAgent,
          limit: 24,
        });
        hydratePayload(payload);
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : String(err));
        setLoading(false);
      }
    },
    [app, activeTab, submittedQuery, category, sort, agentFilter, callTool, hydratePayload]
  );

  // Fallback load if host opens view without replaying toolResult
  useEffect(() => {
    if (!isConnected || !app) return;
    const timer = window.setTimeout(() => {
      if (!receivedInitialRef.current) {
        void runSearch({ view: "trending", query: "" });
      }
    }, 550);
    return () => window.clearTimeout(timer);
  }, [isConnected, app, runSearch]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = queryInput.trim();
    setSubmittedQuery(q);
    if (activeTab === "installed" || activeTab === "saved") {
      setActiveTab("trending");
    }
    void runSearch({
      view: q ? "search" : activeTab === "hubs" ? "hubs" : "trending",
      query: q,
      sort: q ? "relevance" : sort,
    });
  };

  const handleQuickQuery = (q: string) => {
    setQueryInput(q);
    setSubmittedQuery(q);
    setActiveTab("trending");
    void runSearch({ view: "search", query: q, sort: "relevance" });
  };

  const handleOpenRepoExplorer = async (repo: SkillRepoCard, filter = "") => {
    setActiveRepo(repo);
    setRepoLoading(true);
    setRepoError(null);
    try {
      const res = await callTool<{
        totalSkills: number;
        skills: RepoSkillEntry[];
        rateLimit?: RateLimitInfo;
      }>("app_list_repo_skills", {
        repo: repo.fullName,
        branch: repo.defaultBranch,
        filter,
        limit: 50,
      });
      setRepoSkills(res.skills || []);
      setRepoTotalSkills(res.totalSkills || 0);
      if (res.rateLimit) setRateLimit(res.rateLimit);
    } catch (err) {
      setRepoError(err instanceof Error ? err.message : String(err));
    } finally {
      setRepoLoading(false);
    }
  };

  const handleInspectSkill = async (fullName: string, skillPath?: string, branch?: string) => {
    setDetailOpen(true);
    setInspectLoading(true);
    setInspectError(null);
    setInspectedSkill(null);
    try {
      const res = await callTool<{
        skill: InspectedSkill;
        rateLimit?: RateLimitInfo;
      }>("app_inspect_skill", {
        repo: fullName,
        skillPath,
        branch,
      });
      setInspectedSkill(res.skill);
      if (res.rateLimit) setRateLimit(res.rateLimit);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : String(err));
    } finally {
      setInspectLoading(false);
    }
  };

  const handleInstallSkill = async (
    fullName: string,
    skillPath: string | undefined,
    branch: string | undefined,
    target: AgentTarget,
    dryRun = false
  ): Promise<InstallSkillResult | null> => {
    setInstalling(true);
    try {
      const res = await callTool<{
        result: InstallSkillResult;
        installed: InstalledSkillInfo[];
      }>("app_install_skill", {
        repo: fullName,
        skillPath,
        branch,
        target,
        includeCompanions: true,
        dryRun,
      });
      if (!dryRun) {
        setInstalled(res.installed || []);
        if (inspectedSkill && inspectedSkill.fullName === fullName) {
          const nextTargets = Array.from(new Set([...inspectedSkill.installedTargets, target]));
          setInspectedSkill({ ...inspectedSkill, installedTargets: nextTargets });
        }
        setItems((prev) =>
          prev.map((it) =>
            it.fullName.toLowerCase() === fullName.toLowerCase()
              ? {
                  ...it,
                  installedTargets: Array.from(new Set([...(it.installedTargets || []), target])),
                }
              : it
          )
        );
      }
      showToast(res.result.message);
      return res.result;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
      return null;
    } finally {
      setInstalling(false);
    }
  };

  const handleReadCompanionFile = async (
    skill: InspectedSkill,
    relativePath: string
  ): Promise<CompanionFilePreview | null> => {
    try {
      const res = await callTool<{ file: CompanionFilePreview }>("app_read_companion_file", {
        repo: skill.fullName,
        skillDir: skill.skillDir,
        relativePath,
        branch: skill.defaultBranch,
      });
      return res.file;
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
      return null;
    }
  };

  const handleUninstall = async (info: InstalledSkillInfo) => {
    try {
      const res = await callTool<{
        result: { success: boolean; message: string };
        installed: InstalledSkillInfo[];
      }>("app_uninstall_skill", {
        slug: info.slug,
        target: info.target,
      });
      setInstalled(res.installed || []);
      showToast(res.result.message);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleToggleBookmark = async (card: SkillRepoCard) => {
    try {
      const res = await callTool<{ bookmarked: boolean; bookmarks: string[] }>(
        "app_toggle_bookmark",
        { id: card.id }
      );
      setBookmarks(res.bookmarks);
      setItems((prev) =>
        prev.map((it) => (it.id === card.id ? { ...it, bookmarked: res.bookmarked } : it))
      );
      showToast(res.bookmarked ? `Saved ${card.name}` : `Removed ${card.name} from saved`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    }
  };

  const handleSaveSettings = async (opts: {
    githubToken?: string | null;
    defaultTarget?: AgentTarget;
    requireReviewBeforeInstall?: boolean;
    clearCache?: boolean;
  }) => {
    setSavingSettings(true);
    try {
      const res = await callTool<{
        settings: AppSettingsView;
        rateLimit: RateLimitInfo;
      }>("app_save_settings", opts);
      setSettings(res.settings);
      setRateLimit(res.rateLimit);
      showToast(opts.clearCache ? "Cache cleared" : "Settings saved");
      if (!opts.clearCache) setSettingsOpen(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err), true);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleOpenExternal = (url: string) => {
    if (app?.getHostCapabilities()?.openLinks) {
      void app.openLink({ url });
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const canSendMessage = Boolean(app?.getHostCapabilities()?.message);

  const handleSendToChat = (skill: InspectedSkill) => {
    if (!app || !canSendMessage) return;
    void app.sendMessage({
      role: "user",
      content: [
        {
          type: "text",
          text: `I inspected the GitHub skill "${skill.name}" (${skill.fullName}/${skill.skillPath}, Security: ${skill.security.level.toUpperCase()} ${skill.security.score}/100). Help me decide how to apply it in my workflow or install it cleanly.`,
        },
      ],
    });
    showToast("Sent skill context to conversation");
  };

  const displayedItems = useMemo(() => {
    if (activeTab === "saved") {
      return items.filter(
        (it) => bookmarks.includes(it.id) || bookmarks.includes(it.fullName)
      );
    }
    return items;
  }, [activeTab, items, bookmarks]);

  if (connectError) {
    return (
      <div className="fms-shell" style={{ padding: 20 }}>
        <div className="fms-banner danger">
          <AlertTriangle size={16} />
          <span>Failed to connect to Antigravity MCP host: {connectError.message}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="fms-shell">
      <header className="fms-header">
        <div className="fms-header-top">
          <div className="fms-brand">
            <svg className="fms-brand-icon" viewBox="0 0 256 256" aria-hidden="true">
              <defs>
                <linearGradient id="fmsBg" x1="0" y1="0" x2="256" y2="256" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#0F172A" />
                  <stop offset="100%" stopColor="#1E1B4B" />
                </linearGradient>
                <linearGradient id="fmsRing" x1="40" y1="40" x2="210" y2="210" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#38BDF8" />
                  <stop offset="50%" stopColor="#818CF8" />
                  <stop offset="100%" stopColor="#34D399" />
                </linearGradient>
              </defs>
              <rect width="256" height="256" rx="56" fill="url(#fmsBg)" />
              <circle cx="116" cy="116" r="46" fill="none" stroke="url(#fmsRing)" strokeWidth="14" />
              <path d="M150 150 L200 200" stroke="url(#fmsRing)" strokeWidth="22" strokeLinecap="round" />
              <path
                d="M116 82 C118 102 130 114 150 116 C130 118 118 130 116 150 C114 130 102 118 82 116 C102 114 114 102 116 82 Z"
                fill="#FFFFFF"
              />
            </svg>
            <div>
              <h1 className="fms-brand-title">Find My Skill</h1>
              <p className="fms-brand-sub">GitHub AI Agent Skill Explorer · Security Audit · 1-Click Install</p>
            </div>
          </div>

          <div className="fms-header-actions">
            <span
              className="fms-rate-pill"
              title={
                rateLimit.authenticated
                  ? "Authenticated GitHub API (5,000 req/hr + Deep Code Search)"
                  : "Public GitHub API (add optional token in Settings for 5,000 req/hr + Deep Code Search)"
              }
            >
              <span className={`fms-rate-dot ${rateLimit.authenticated ? "" : "public"}`} />
              {rateLimit.authenticated ? "GitHub Token" : "Public API"}
              {rateLimit.remaining !== null && ` · ${rateLimit.remaining} left`}
            </span>

            <button
              type="button"
              className="fms-icon-btn"
              onClick={() => void runSearch()}
              title="Refresh"
              disabled={loading}
            >
              <RefreshCw size={13} className={loading ? "fms-spin" : ""} />
            </button>

            <button
              type="button"
              className="fms-icon-btn"
              onClick={() => setSettingsOpen(true)}
              title="Settings & GitHub Token"
            >
              <Settings size={13} />
              Settings
            </button>
          </div>
        </div>

        {/* Search Form */}
        <form className="fms-search-row" onSubmit={handleSearchSubmit}>
          <div className="fms-search-box">
            <Search size={14} className="fms-search-icon" />
            <input
              type="text"
              className="fms-search-input"
              placeholder="Search GitHub skills… (e.g. playwright, react, supabase, security, diagram)"
              value={queryInput}
              onChange={(e) => setQueryInput(e.target.value)}
            />
            {queryInput && (
              <button
                type="button"
                className="fms-clear-btn"
                aria-label="Clear search"
                onClick={() => {
                  setQueryInput("");
                  setSubmittedQuery("");
                  void runSearch({ view: activeTab === "hubs" ? "hubs" : "trending", query: "" });
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>
          <button type="submit" className="fms-btn-primary" disabled={loading || !isConnected}>
            {loading ? <Loader2 size={14} className="fms-spin" /> : <Search size={14} />}
            Search
          </button>
        </form>

        {/* Tabs + Controls */}
        <div className="fms-tabs-row">
          <div className="fms-tabs">
            <button
              type="button"
              className={`fms-tab ${activeTab === "trending" ? "active" : ""}`}
              onClick={() => {
                setActiveTab("trending");
                void runSearch({ view: submittedQuery ? "search" : "trending" });
              }}
            >
              <Flame size={13} />
              {submittedQuery ? "Results" : "Trending"}
            </button>
            <button
              type="button"
              className={`fms-tab ${activeTab === "hubs" ? "active" : ""}`}
              onClick={() => {
                setActiveTab("hubs");
                void runSearch({ view: "hubs" });
              }}
            >
              <FolderTree size={13} />
              Skill Hubs
            </button>
            <button
              type="button"
              className={`fms-tab ${activeTab === "installed" ? "active" : ""}`}
              onClick={() => setActiveTab("installed")}
            >
              <HardDriveDownload size={13} />
              Installed
              <span className="fms-tab-badge">{installed.length}</span>
            </button>
            <button
              type="button"
              className={`fms-tab ${activeTab === "saved" ? "active" : ""}`}
              onClick={() => setActiveTab("saved")}
            >
              <Bookmark size={13} />
              Saved
              <span className="fms-tab-badge">{bookmarks.length}</span>
            </button>
          </div>

          {(activeTab === "trending" || activeTab === "hubs") && (
            <div className="fms-controls">
              <select
                className="fms-select"
                aria-label="Filter by agent"
                value={agentFilter}
                onChange={(e) => {
                  const next = e.target.value as AgentTarget | "all";
                  setAgentFilter(next);
                  void runSearch({ agentFilter: next });
                }}
              >
                <option value="all">All Agents</option>
                <option value="antigravity">Antigravity</option>
                <option value="claude">Claude Code</option>
                <option value="cursor">Cursor</option>
                <option value="codex">Codex</option>
              </select>

              <select
                className="fms-select"
                aria-label="Sort skills"
                value={sort}
                onChange={(e) => {
                  const next = e.target.value as SortOption;
                  setSort(next);
                  void runSearch({ sort: next });
                }}
              >
                <option value="stars">Most Stars</option>
                <option value="updated">Recently Updated</option>
                <option value="relevance">Best Match</option>
              </select>
            </div>
          )}
        </div>

        {/* Category Pills */}
        {(activeTab === "trending" || activeTab === "hubs") && (
          <div className="fms-pills">
            {CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                className={`fms-pill ${category === cat.id ? "active" : ""}`}
                onClick={() => {
                  setCategory(cat.id);
                  void runSearch({ category: cat.id });
                }}
              >
                {cat.label}
              </button>
            ))}
          </div>
        )}
      </header>

      <main className="fms-main">
        {bannerError && (
          <div className="fms-banner warn">
            <AlertTriangle size={15} />
            <span>
              Live GitHub notice: {bannerError} — showing curated/cached results. Add an optional
              GitHub token in Settings for 5,000 req/hr.
            </span>
          </div>
        )}

        {activeTab === "installed" ? (
          installed.length === 0 ? (
            <div className="fms-empty">
              <HardDriveDownload size={26} style={{ opacity: 0.45, marginBottom: 8 }} />
              <div style={{ fontWeight: 600 }}>No skills installed yet</div>
              <p style={{ margin: "6px 0 0", fontSize: 12 }}>
                Browse Trending or Skill Hubs and click <strong>Install</strong> to download any
                GitHub skill directly into Antigravity, Claude Code, Cursor, or Codex.
              </p>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="fms-status-bar">
                <span>
                  Found <strong>{installed.length}</strong> locally installed skill(s) across your
                  agent directories
                </span>
              </div>
              {installed.map((inst) => (
                <div key={`${inst.target}:${inst.slug}`} className="fms-skill-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5 }}>{inst.name}</strong>
                      <span className="fms-badge accent">{inst.target}</span>
                      {inst.managedByFindMySkill && (
                        <span className="fms-badge safe">Find My Skill</span>
                      )}
                    </div>
                    <div className="fms-card-repo" style={{ marginTop: 2 }}>
                      {inst.installPath}
                    </div>
                    {inst.description && (
                      <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--fms-text-muted)" }}>
                        {inst.description}
                      </p>
                    )}
                    {inst.sourceRepo && (
                      <div style={{ marginTop: 4, fontSize: 11, color: "var(--fms-text-faint)" }}>
                        Source: <code>{inst.sourceRepo}</code>
                        {inst.sourceSkillPath ? ` / ${inst.sourceSkillPath}` : ""}
                      </div>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    {inst.sourceRepo && (
                      <button
                        type="button"
                        className="fms-btn-secondary fms-btn-sm"
                        onClick={() =>
                          void handleInspectSkill(inst.sourceRepo!, inst.sourceSkillPath)
                        }
                      >
                        <ShieldCheck size={12} />
                        Inspect
                      </button>
                    )}
                    <button
                      type="button"
                      className="fms-btn-secondary fms-btn-sm fms-btn-danger"
                      onClick={() => void handleUninstall(inst)}
                    >
                      <Trash2 size={12} />
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <>
            <div className="fms-status-bar">
              <span>
                {sourceNote} · <strong>{displayedItems.length}</strong> shown
                {totalCount > displayedItems.length && ` of ${totalCount.toLocaleString()}`}
              </span>
              {activeTab === "trending" && !submittedQuery && (
                <div className="fms-quick-chips">
                  <span>Try:</span>
                  {QUICK_QUERIES.map((q) => (
                    <button
                      key={q}
                      type="button"
                      className="fms-quick-chip"
                      onClick={() => handleQuickQuery(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {loading ? (
              <div className="fms-empty">
                <Loader2 size={24} className="fms-spin" style={{ marginBottom: 8 }} />
                <div>Searching GitHub Agent Skill repositories…</div>
              </div>
            ) : displayedItems.length === 0 ? (
              <div className="fms-empty">
                <div style={{ fontWeight: 600 }}>
                  {activeTab === "saved"
                    ? "No saved skills yet"
                    : "No matching GitHub skills found"}
                </div>
                <p style={{ margin: "6px 0 0", fontSize: 12 }}>
                  {activeTab === "saved"
                    ? "Click the bookmark icon on any skill card to keep it here."
                    : "Try broader keywords or reset your category/agent filters."}
                </p>
              </div>
            ) : (
              <div className="fms-grid">
                {displayedItems.map((card) => (
                  <article key={card.id} className="fms-card">
                    <div className="fms-card-head">
                      <div className="fms-card-title-wrap">
                        <div className="fms-card-repo">
                          {card.fullName}
                          {card.skillPath ? ` · ${card.skillPath}` : ""}
                        </div>
                        <h3 className="fms-card-title">{card.name}</h3>
                      </div>
                      <button
                        type="button"
                        className={`fms-bookmark-btn ${card.bookmarked ? "saved" : ""}`}
                        onClick={() => void handleToggleBookmark(card)}
                        title={card.bookmarked ? "Remove bookmark" : "Save skill"}
                      >
                        <Bookmark size={14} fill={card.bookmarked ? "currentColor" : "none"} />
                      </button>
                    </div>

                    <p className="fms-card-desc">{card.description}</p>

                    <div className="fms-badges">
                      {card.curatedBadge && (
                        <span className="fms-badge accent">{card.curatedBadge}</span>
                      )}
                      {card.isMultiSkillHub && (
                        <span className="fms-badge">
                          <FolderTree size={10} />
                          {card.estimatedSkillCount
                            ? `${card.estimatedSkillCount.toLocaleString()}+ skills`
                            : "Multi-Skill Hub"}
                        </span>
                      )}
                      {card.installedTargets && card.installedTargets.length > 0 && (
                        <span className="fms-badge safe">
                          <CheckCircle2 size={10} />
                          Installed ({card.installedTargets.join(", ")})
                        </span>
                      )}
                      {card.compatibleAgents.slice(0, 3).map((ag) => (
                        <span key={ag} className="fms-badge">
                          {ag}
                        </span>
                      ))}
                    </div>

                    <div className="fms-card-meta">
                      <span className="fms-meta-item" title="GitHub Stars">
                        <Star size={12} style={{ color: "#f59e0b" }} />
                        {formatStars(card.stars)}
                      </span>
                      {card.updatedAt && (
                        <span className="fms-meta-item" title="Last updated on GitHub">
                          <Clock size={11} />
                          {formatRelativeTime(card.updatedAt)}
                        </span>
                      )}
                      {card.license && <span className="fms-meta-item">{card.license}</span>}
                      <button
                        type="button"
                        className="fms-bookmark-btn"
                        style={{ marginLeft: "auto" }}
                        onClick={() => handleOpenExternal(card.htmlUrl)}
                        title="Open on GitHub"
                      >
                        <ExternalLink size={12} />
                      </button>
                    </div>

                    <div className="fms-card-actions">
                      {card.isMultiSkillHub ? (
                        <>
                          <button
                            type="button"
                            className="fms-btn-primary fms-btn-sm"
                            onClick={() => void handleOpenRepoExplorer(card)}
                          >
                            <FolderTree size={12} />
                            Browse Skills
                          </button>
                          <button
                            type="button"
                            className="fms-btn-secondary fms-btn-sm"
                            onClick={() =>
                              void handleInspectSkill(
                                card.fullName,
                                card.skillPath,
                                card.defaultBranch
                              )
                            }
                          >
                            <ShieldCheck size={12} />
                            Inspect
                          </button>
                        </>
                      ) : settings.requireReviewBeforeInstall ? (
                        <button
                          type="button"
                          className="fms-btn-primary fms-btn-sm"
                          onClick={() =>
                            void handleInspectSkill(
                              card.fullName,
                              card.skillPath,
                              card.defaultBranch
                            )
                          }
                        >
                          <ShieldCheck size={12} />
                          Review &amp; Install
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="fms-btn-secondary fms-btn-sm"
                            onClick={() =>
                              void handleInspectSkill(
                                card.fullName,
                                card.skillPath,
                                card.defaultBranch
                              )
                            }
                          >
                            <ShieldCheck size={12} />
                            Audit &amp; Preview
                          </button>
                          <button
                            type="button"
                            className="fms-btn-primary fms-btn-sm"
                            disabled={installing}
                            onClick={() =>
                              void handleInstallSkill(
                                card.fullName,
                                card.skillPath,
                                card.defaultBranch,
                                settings.defaultTarget
                              )
                            }
                          >
                            <Download size={12} />
                            Install
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
      </main>

      {activeRepo && (
        <RepoExplorerModal
          repo={activeRepo}
          skills={repoSkills}
          totalSkills={repoTotalSkills}
          loading={repoLoading}
          error={repoError}
          requireReviewBeforeInstall={settings.requireReviewBeforeInstall}
          onClose={() => setActiveRepo(null)}
          onFilter={(filterText) => void handleOpenRepoExplorer(activeRepo, filterText)}
          onInspectSkill={(repoFull, skillPath, branch) =>
            void handleInspectSkill(repoFull, skillPath, branch)
          }
          onQuickInstall={(repoFull, skillPath, branch) =>
            void handleInstallSkill(repoFull, skillPath, branch, settings.defaultTarget)
          }
          onOpenExternal={handleOpenExternal}
        />
      )}

      {detailOpen && (
        <SkillDetailModal
          skill={inspectedSkill}
          loading={inspectLoading}
          error={inspectError}
          defaultTarget={settings.defaultTarget}
          requireReviewBeforeInstall={settings.requireReviewBeforeInstall}
          installing={installing}
          canSendMessage={canSendMessage}
          onClose={() => setDetailOpen(false)}
          onInstall={(skill, target, dryRun) =>
            handleInstallSkill(skill.fullName, skill.skillPath, skill.defaultBranch, target, dryRun)
          }
          onReadCompanion={handleReadCompanionFile}
          onOpenExternal={handleOpenExternal}
          onSendToChat={handleSendToChat}
        />
      )}

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          saving={savingSettings}
          onClose={() => setSettingsOpen(false)}
          onSave={handleSaveSettings}
        />
      )}

      {toast && (
        <div className={`fms-toast ${toast.isError ? "error" : ""}`}>
          {toast.isError ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
};
