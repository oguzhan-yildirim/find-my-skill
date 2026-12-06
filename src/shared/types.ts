export type AgentTarget = "antigravity" | "claude" | "cursor" | "codex" | "project";

export type SkillCategory =
  | "all"
  | "antigravity"
  | "frontend"
  | "backend"
  | "testing"
  | "devops"
  | "security"
  | "ai-agents"
  | "architecture"
  | "design"
  | "productivity";

export type SortOption = "stars" | "updated" | "relevance";

export type SecurityLevel = "safe" | "review" | "caution";

export interface SecurityFinding {
  severity: "high" | "medium" | "low";
  ruleId: string;
  title: string;
  detail: string;
  line?: number;
  snippet?: string;
}

export interface SecurityReport {
  level: SecurityLevel;
  score: number;
  summary: string;
  findings: SecurityFinding[];
  scannedLines: number;
  externalUrls: string[];
  hasShellBlocks: boolean;
}

export interface SkillRepoCard {
  id: string;
  kind: "repo" | "skill";
  name: string;
  slug: string;
  fullName: string;
  owner: string;
  repo: string;
  ownerAvatar?: string;
  defaultBranch: string;
  skillPath?: string;
  description: string;
  stars: number;
  forks: number;
  updatedAt: string;
  license?: string;
  homepage?: string;
  htmlUrl: string;
  topics: string[];
  categories: SkillCategory[];
  compatibleAgents: AgentTarget[];
  isMultiSkillHub: boolean;
  estimatedSkillCount?: number;
  curatedBadge?: string;
  bookmarked?: boolean;
  installedTargets?: AgentTarget[];
}

export interface RepoSkillEntry {
  id: string;
  fullName: string;
  defaultBranch: string;
  skillPath: string;
  skillDir: string;
  slug: string;
  name: string;
  description: string;
  companionFiles: string[];
  htmlUrl: string;
  rawUrl: string;
  stars?: number;
  installedTargets?: AgentTarget[];
}

export interface InspectedSkill {
  id: string;
  fullName: string;
  defaultBranch: string;
  skillPath: string;
  skillDir: string;
  slug: string;
  name: string;
  description: string;
  rawMarkdown: string;
  bodyMarkdown: string;
  frontmatter: Record<string, unknown>;
  headings: string[];
  wordCount: number;
  lineCount: number;
  qualityScore: number;
  qualityNotes: string[];
  companionFiles: string[];
  htmlUrl: string;
  rawUrl: string;
  repoStars?: number;
  repoUpdatedAt?: string;
  repoLicense?: string;
  security: SecurityReport;
  installedTargets: AgentTarget[];
  bookmarked: boolean;
}

export interface InstalledSkillInfo {
  slug: string;
  name: string;
  description: string;
  target: AgentTarget;
  installPath: string;
  sourceRepo?: string;
  sourceSkillPath?: string;
  installedAt?: string;
  managedByFindMySkill: boolean;
}

export interface RateLimitInfo {
  remaining: number | null;
  limit: number | null;
  resetAt: string | null;
  authenticated: boolean;
  mode: "authenticated" | "public";
}

export interface AppSettingsView {
  hasGithubToken: boolean;
  tokenHint: string | null;
  defaultTarget: AgentTarget;
  requireReviewBeforeInstall: boolean;
  cacheEntries: number;
  dataDir: string;
}

export interface CompanionFilePreview {
  path: string;
  content: string;
  sizeBytes: number;
  truncated: boolean;
}

export interface SearchResultPayload {
  view: "trending" | "search" | "hubs" | "installed" | "saved";
  query: string;
  category: SkillCategory;
  sort: SortOption;
  agentFilter: AgentTarget | "all";
  totalCount: number;
  items: SkillRepoCard[];
  installed: InstalledSkillInfo[];
  bookmarks: string[];
  rateLimit: RateLimitInfo;
  settings: AppSettingsView;
  sourceNote: string;
  error?: string;
}

export interface InstallSkillResult {
  success: boolean;
  dryRun?: boolean;
  slug: string;
  target: AgentTarget;
  installPath: string;
  filesWritten: string[];
  plannedFiles?: string[];
  message: string;
  securityLevel?: SecurityLevel;
}
