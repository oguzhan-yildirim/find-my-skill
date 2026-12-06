import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentTarget, AppSettingsView } from "../shared/types.js";

interface StoredConfig {
  githubToken?: string;
  defaultTarget: AgentTarget;
  requireReviewBeforeInstall: boolean;
  bookmarks: string[];
}

interface CacheEntry<T = unknown> {
  expiresAt: number;
  value: T;
}

interface InstallRecord {
  slug: string;
  target: AgentTarget;
  installPath: string;
  sourceRepo: string;
  sourceSkillPath: string;
  installedAt: string;
}

export class PluginStorage {
  readonly dataDir: string;
  private readonly configPath: string;
  private readonly cachePath: string;
  private readonly installsPath: string;
  private cache: Record<string, CacheEntry> = {};

  constructor(dataDir?: string) {
    this.dataDir = dataDir || path.join(os.homedir(), ".find-my-skill");
    this.configPath = path.join(this.dataDir, "config.json");
    this.cachePath = path.join(this.dataDir, "cache.json");
    this.installsPath = path.join(this.dataDir, "installs.json");
    this.ensureDir();
    this.loadCache();
  }

  private ensureDir(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  private loadConfig(): StoredConfig {
    try {
      if (fs.existsSync(this.configPath)) {
        const raw = fs.readFileSync(this.configPath, "utf8");
        const parsed = JSON.parse(raw) as Partial<StoredConfig>;
        return {
          githubToken: typeof parsed.githubToken === "string" ? parsed.githubToken : undefined,
          defaultTarget: parsed.defaultTarget || "antigravity",
          requireReviewBeforeInstall:
            typeof parsed.requireReviewBeforeInstall === "boolean"
              ? parsed.requireReviewBeforeInstall
              : true,
          bookmarks: Array.isArray(parsed.bookmarks) ? parsed.bookmarks : [],
        };
      }
    } catch {
      // Fall back to default config on corrupt file
    }
    return {
      defaultTarget: "antigravity",
      requireReviewBeforeInstall: true,
      bookmarks: [],
    };
  }

  private saveConfig(cfg: StoredConfig): void {
    this.ensureDir();
    const tmpPath = `${this.configPath}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(cfg, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, this.configPath);
  }

  getGithubToken(): string | undefined {
    const cfg = this.loadConfig();
    const saved = cfg.githubToken?.trim();
    if (saved) return saved;
    const envToken = (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "").trim();
    return envToken || undefined;
  }

  getDefaultTarget(): AgentTarget {
    return this.loadConfig().defaultTarget;
  }

  getBookmarks(): string[] {
    return this.loadConfig().bookmarks;
  }

  toggleBookmark(id: string): { bookmarked: boolean; bookmarks: string[] } {
    const cfg = this.loadConfig();
    const exists = cfg.bookmarks.includes(id);
    cfg.bookmarks = exists
      ? cfg.bookmarks.filter((b) => b !== id)
      : [id, ...cfg.bookmarks].slice(0, 200);
    this.saveConfig(cfg);
    return { bookmarked: !exists, bookmarks: cfg.bookmarks };
  }

  updateSettings(opts: {
    githubToken?: string | null;
    defaultTarget?: AgentTarget;
    requireReviewBeforeInstall?: boolean;
    clearCache?: boolean;
  }): AppSettingsView {
    const cfg = this.loadConfig();
    if (opts.githubToken === null) {
      delete cfg.githubToken;
    } else if (typeof opts.githubToken === "string" && opts.githubToken.trim() !== "") {
      cfg.githubToken = opts.githubToken.trim();
    }
    if (opts.defaultTarget) {
      cfg.defaultTarget = opts.defaultTarget;
    }
    if (typeof opts.requireReviewBeforeInstall === "boolean") {
      cfg.requireReviewBeforeInstall = opts.requireReviewBeforeInstall;
    }
    this.saveConfig(cfg);
    if (opts.clearCache) {
      this.clearCache();
    }
    return this.getSettingsView();
  }

  getSettingsView(): AppSettingsView {
    const cfg = this.loadConfig();
    const token = this.getGithubToken();
    let tokenHint: string | null = null;
    if (token) {
      if (token.length >= 10) {
        tokenHint = `${token.slice(0, 4)}••••${token.slice(-4)}`;
      } else {
        tokenHint = "••••••";
      }
    }
    this.pruneExpiredCache();
    return {
      hasGithubToken: Boolean(token),
      tokenHint,
      defaultTarget: cfg.defaultTarget,
      requireReviewBeforeInstall: cfg.requireReviewBeforeInstall,
      cacheEntries: Object.keys(this.cache).length,
      dataDir: this.dataDir,
    };
  }

  private loadCache(): void {
    try {
      if (fs.existsSync(this.cachePath)) {
        const raw = fs.readFileSync(this.cachePath, "utf8");
        this.cache = JSON.parse(raw) as Record<string, CacheEntry>;
        this.pruneExpiredCache();
      }
    } catch {
      this.cache = {};
    }
  }

  private persistCache(): void {
    try {
      this.ensureDir();
      // Keep at most 180 cache entries to stay lean
      const keys = Object.keys(this.cache);
      if (keys.length > 180) {
        const sorted = keys.sort((a, b) => this.cache[a].expiresAt - this.cache[b].expiresAt);
        for (const k of sorted.slice(0, keys.length - 180)) {
          delete this.cache[k];
        }
      }
      fs.writeFileSync(this.cachePath, JSON.stringify(this.cache), "utf8");
    } catch {
      // Non-fatal cache write error
    }
  }

  private pruneExpiredCache(): void {
    const now = Date.now();
    let changed = false;
    for (const key of Object.keys(this.cache)) {
      if (this.cache[key].expiresAt <= now) {
        delete this.cache[key];
        changed = true;
      }
    }
    if (changed) {
      this.persistCache();
    }
  }

  getCache<T>(key: string): T | undefined {
    const entry = this.cache[key];
    if (!entry) return undefined;
    if (entry.expiresAt <= Date.now()) {
      delete this.cache[key];
      return undefined;
    }
    return entry.value as T;
  }

  setCache<T>(key: string, value: T, ttlMs: number): void {
    this.cache[key] = {
      expiresAt: Date.now() + ttlMs,
      value,
    };
    this.persistCache();
  }

  clearCache(): void {
    this.cache = {};
    try {
      if (fs.existsSync(this.cachePath)) {
        fs.unlinkSync(this.cachePath);
      }
    } catch {
      // Ignore
    }
  }

  recordInstall(record: InstallRecord): void {
    const records = this.getInstallRecords().filter(
      (r) => !(r.slug === record.slug && r.target === record.target)
    );
    records.unshift(record);
    this.ensureDir();
    fs.writeFileSync(this.installsPath, JSON.stringify(records.slice(0, 500), null, 2), "utf8");
  }

  removeInstallRecord(slug: string, target: AgentTarget): void {
    const records = this.getInstallRecords().filter(
      (r) => !(r.slug === slug && r.target === target)
    );
    this.ensureDir();
    fs.writeFileSync(this.installsPath, JSON.stringify(records, null, 2), "utf8");
  }

  getInstallRecords(): InstallRecord[] {
    try {
      if (fs.existsSync(this.installsPath)) {
        return JSON.parse(fs.readFileSync(this.installsPath, "utf8")) as InstallRecord[];
      }
    } catch {
      // Ignore
    }
    return [];
  }
}
