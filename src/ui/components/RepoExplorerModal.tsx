import React, { useState } from "react";
import {
  X,
  Search,
  Loader2,
  ShieldCheck,
  Download,
  ExternalLink,
  FolderTree,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import type { RepoSkillEntry, SkillRepoCard } from "../../shared/types.js";

interface RepoExplorerModalProps {
  repo: SkillRepoCard;
  skills: RepoSkillEntry[];
  totalSkills: number;
  loading: boolean;
  error: string | null;
  requireReviewBeforeInstall: boolean;
  onClose: () => void;
  onFilter: (filterText: string) => void;
  onInspectSkill: (repoFullName: string, skillPath: string, branch: string) => void;
  onQuickInstall: (repoFullName: string, skillPath: string, branch: string) => void;
  onOpenExternal: (url: string) => void;
}

export const RepoExplorerModal: React.FC<RepoExplorerModalProps> = ({
  repo,
  skills,
  totalSkills,
  loading,
  error,
  requireReviewBeforeInstall,
  onClose,
  onFilter,
  onInspectSkill,
  onQuickInstall,
  onOpenExternal,
}) => {
  const [filterText, setFilterText] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onFilter(filterText);
  };

  return (
    <div className="fms-overlay" onClick={onClose}>
      <div className="fms-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="fms-drawer-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="fms-card-repo">{repo.fullName}</div>
            <h2 style={{ margin: "3px 0 0", fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 7 }}>
              <FolderTree size={16} />
              {repo.name}
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 12, color: "var(--fms-text-muted)" }}>
              {totalSkills > 0
                ? `${totalSkills.toLocaleString()} individual SKILL.md entries discovered inside this repository`
                : repo.description}
            </p>
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="fms-icon-btn"
              onClick={() => onOpenExternal(repo.htmlUrl)}
              title="Open repository on GitHub"
            >
              <ExternalLink size={13} />
            </button>
            <button type="button" className="fms-icon-btn" onClick={onClose} aria-label="Close">
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="fms-drawer-body">
          <form className="fms-search-row" onSubmit={handleSubmit}>
            <div className="fms-search-box">
              <Search size={14} className="fms-search-icon" />
              <input
                type="text"
                className="fms-search-input"
                placeholder={`Filter skills inside ${repo.repo} (e.g. pdf, frontend, react, docker)…`}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </div>
            <button type="submit" className="fms-btn-primary" disabled={loading}>
              Filter
            </button>
          </form>

          {loading && (
            <div className="fms-empty">
              <Loader2 size={22} className="fms-spin" style={{ marginBottom: 8 }} />
              <div>Scanning repository file tree & reading SKILL.md frontmatter…</div>
            </div>
          )}

          {!loading && error && (
            <div className="fms-banner danger">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
          )}

          {!loading && !error && skills.length === 0 && (
            <div className="fms-empty">
              No <code>SKILL.md</code> files matched your filter in <strong>{repo.fullName}</strong>.
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="fms-btn-secondary"
                  onClick={() => onInspectSkill(repo.fullName, "README.md", repo.defaultBranch)}
                >
                  Inspect README.md instead
                </button>
              </div>
            </div>
          )}

          {!loading && skills.length > 0 && (
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {skills.map((entry) => (
                <div key={entry.id} className="fms-skill-row">
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      <strong style={{ fontSize: 13.5 }}>{entry.name}</strong>
                      {entry.installedTargets && entry.installedTargets.length > 0 && (
                        <span className="fms-badge safe">
                          <CheckCircle2 size={10} /> Installed
                        </span>
                      )}
                      {entry.companionFiles.length > 0 && (
                        <span className="fms-badge">+{entry.companionFiles.length} files</span>
                      )}
                    </div>
                    <div className="fms-card-repo" style={{ marginTop: 2 }}>
                      {entry.skillPath}
                    </div>
                    {entry.description && (
                      <p
                        style={{
                          margin: "5px 0 0",
                          fontSize: 12,
                          color: "var(--fms-text-muted)",
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {entry.description}
                      </p>
                    )}
                  </div>

                  <div style={{ display: "flex", flexDirection: "column", gap: 5, flexShrink: 0 }}>
                    {requireReviewBeforeInstall ? (
                      <button
                        type="button"
                        className="fms-btn-primary fms-btn-sm"
                        onClick={() =>
                          onInspectSkill(entry.fullName, entry.skillPath, entry.defaultBranch)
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
                            onInspectSkill(entry.fullName, entry.skillPath, entry.defaultBranch)
                          }
                        >
                          <ShieldCheck size={12} />
                          Audit &amp; Preview
                        </button>
                        <button
                          type="button"
                          className="fms-btn-primary fms-btn-sm"
                          onClick={() =>
                            onQuickInstall(entry.fullName, entry.skillPath, entry.defaultBranch)
                          }
                        >
                          <Download size={12} />
                          Install
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
