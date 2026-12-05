import React, { useState } from "react";
import {
  X,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  Download,
  ExternalLink,
  MessageSquarePlus,
  Loader2,
  CheckCircle2,
  FolderOpen,
  Star,
  Sparkles,
} from "lucide-react";
import type { AgentTarget, InspectedSkill } from "../../shared/types.js";
import { MarkdownPreview } from "./MarkdownPreview.js";

interface SkillDetailModalProps {
  skill: InspectedSkill | null;
  loading: boolean;
  error: string | null;
  defaultTarget: AgentTarget;
  installing: boolean;
  canSendMessage: boolean;
  onClose: () => void;
  onInstall: (skill: InspectedSkill, target: AgentTarget) => Promise<void>;
  onOpenExternal: (url: string) => void;
  onSendToChat: (skill: InspectedSkill) => void;
}

const TARGET_OPTIONS: Array<{ id: AgentTarget; label: string; hint: string }> = [
  { id: "antigravity", label: "Antigravity", hint: "~/.gemini/config/skills" },
  { id: "claude", label: "Claude Code", hint: "~/.claude/skills" },
  { id: "cursor", label: "Cursor", hint: "~/.cursor/skills" },
  { id: "codex", label: "Codex", hint: "~/.codex/skills" },
];

export const SkillDetailModal: React.FC<SkillDetailModalProps> = ({
  skill,
  loading,
  error,
  defaultTarget,
  installing,
  canSendMessage,
  onClose,
  onInstall,
  onOpenExternal,
  onSendToChat,
}) => {
  const [target, setTarget] = useState<AgentTarget>(
    defaultTarget === "project" ? "antigravity" : defaultTarget
  );

  const selectedHint = TARGET_OPTIONS.find((t) => t.id === target)?.hint ?? "";

  return (
    <div className="fms-overlay" onClick={onClose}>
      <div className="fms-drawer" onClick={(e) => e.stopPropagation()}>
        <div className="fms-drawer-header">
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="fms-card-repo">
              {skill ? `${skill.fullName} / ${skill.skillPath}` : "Inspecting GitHub Skill…"}
            </div>
            <h2 style={{ margin: "3px 0 0", fontSize: 16, fontWeight: 700 }}>
              {skill ? skill.name : "Loading SKILL.md & running security audit"}
            </h2>
            {skill && (
              <div className="fms-badges" style={{ marginTop: 7 }}>
                {typeof skill.repoStars === "number" && skill.repoStars > 0 && (
                  <span className="fms-badge">
                    <Star size={10} /> {skill.repoStars.toLocaleString()}
                  </span>
                )}
                <span className="fms-badge accent">
                  <Sparkles size={10} /> Quality {skill.qualityScore}/100
                </span>
                {skill.repoLicense && <span className="fms-badge">{skill.repoLicense}</span>}
                {skill.installedTargets.map((t) => (
                  <span key={t} className="fms-badge safe">
                    <CheckCircle2 size={10} /> Installed ({t})
                  </span>
                ))}
              </div>
            )}
          </div>
          <button
            type="button"
            className="fms-icon-btn"
            onClick={onClose}
            aria-label="Close"
          >
            <X size={15} />
          </button>
        </div>

        <div className="fms-drawer-body">
          {loading && (
            <div className="fms-empty">
              <Loader2 size={24} className="fms-spin" style={{ marginBottom: 8 }} />
              <div>Fetching SKILL.md, companion scripts, and running static security scan…</div>
            </div>
          )}

          {!loading && error && (
            <div className="fms-banner danger">
              <AlertTriangle size={15} />
              <span>{error}</span>
            </div>
          )}

          {!loading && skill && (
            <>
              {skill.description && (
                <p style={{ margin: 0, color: "var(--fms-text-muted)", fontSize: 13 }}>
                  {skill.description}
                </p>
              )}

              {/* Security Audit Box */}
              <div className={`fms-security-box ${skill.security.level}`}>
                <div className="fms-security-head">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    {skill.security.level === "safe" && <ShieldCheck size={16} />}
                    {skill.security.level === "review" && <AlertTriangle size={16} />}
                    {skill.security.level === "caution" && <ShieldAlert size={16} />}
                    Security Audit: {skill.security.level.toUpperCase()} ({skill.security.score}/100)
                  </span>
                  <span style={{ fontSize: 11, fontWeight: 500, opacity: 0.85 }}>
                    {skill.security.scannedLines} lines scanned · {skill.security.externalUrls.length} URL(s)
                  </span>
                </div>
                <div style={{ fontSize: 12 }}>{skill.security.summary}</div>

                {skill.security.findings.length > 0 && (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
                    {skill.security.findings.map((finding, idx) => (
                      <div key={idx} className="fms-finding">
                        <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 600 }}>
                          <span
                            className={`fms-badge ${
                              finding.severity === "high"
                                ? "danger"
                                : finding.severity === "medium"
                                  ? "warn"
                                  : ""
                            }`}
                          >
                            {finding.severity.toUpperCase()}
                          </span>
                          <span>{finding.title}</span>
                          {finding.line && (
                            <span style={{ marginLeft: "auto", color: "var(--fms-text-faint)", fontSize: 11 }}>
                              Line {finding.line}
                            </span>
                          )}
                        </div>
                        <div style={{ marginTop: 3, color: "var(--fms-text-muted)" }}>
                          {finding.detail}
                        </div>
                        {finding.snippet && (
                          <div className="fms-finding-code">{finding.snippet}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* One-Click Installer Bar */}
              <div className="fms-install-bar">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                  <span style={{ fontWeight: 650, fontSize: 12.5 }}>One-Click Install Target</span>
                  <span style={{ fontSize: 11, fontFamily: "var(--fms-mono)", color: "var(--fms-text-faint)" }}>
                    {selectedHint}/{skill.slug}
                  </span>
                </div>

                <div className="fms-target-group">
                  {TARGET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`fms-target-btn ${target === opt.id ? "active" : ""}`}
                      onClick={() => setTarget(opt.id)}
                    >
                      {opt.label}
                      {skill.installedTargets.includes(opt.id) && (
                        <CheckCircle2 size={11} style={{ color: "var(--fms-safe-text)" }} />
                      )}
                    </button>
                  ))}
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="fms-btn-primary"
                    disabled={installing}
                    onClick={() => onInstall(skill, target)}
                    style={{ flex: 1, minWidth: 180 }}
                  >
                    {installing ? (
                      <Loader2 size={14} className="fms-spin" />
                    ) : (
                      <Download size={14} />
                    )}
                    {installing
                      ? "Installing…"
                      : skill.installedTargets.includes(target)
                        ? `Reinstall to ${TARGET_OPTIONS.find((t) => t.id === target)?.label}`
                        : `Install to ${TARGET_OPTIONS.find((t) => t.id === target)?.label}`}
                  </button>

                  {canSendMessage && (
                    <button
                      type="button"
                      className="fms-btn-secondary"
                      style={{ height: 36 }}
                      onClick={() => onSendToChat(skill)}
                    >
                      <MessageSquarePlus size={14} />
                      Ask in Chat
                    </button>
                  )}

                  <button
                    type="button"
                    className="fms-btn-secondary"
                    style={{ height: 36 }}
                    onClick={() => onOpenExternal(skill.htmlUrl)}
                  >
                    <ExternalLink size={14} />
                    GitHub
                  </button>
                </div>
              </div>

              {/* Companion Files */}
              {skill.companionFiles.length > 0 && (
                <div
                  style={{
                    padding: "10px 12px",
                    borderRadius: 10,
                    border: "1px solid var(--fms-border)",
                    background: "var(--fms-bg-elevated)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      fontWeight: 600,
                      fontSize: 12,
                      marginBottom: 6,
                    }}
                  >
                    <FolderOpen size={13} />
                    Companion Files Included on Install ({skill.companionFiles.length})
                  </div>
                  <div className="fms-badges">
                    {skill.companionFiles.slice(0, 14).map((f) => (
                      <span
                        key={f}
                        className="fms-badge"
                        style={{ fontFamily: "var(--fms-mono)", fontWeight: 500 }}
                      >
                        {f}
                      </span>
                    ))}
                    {skill.companionFiles.length > 14 && (
                      <span className="fms-badge">+{skill.companionFiles.length - 14} more</span>
                    )}
                  </div>
                </div>
              )}

              {/* Markdown Preview */}
              <MarkdownPreview
                rawMarkdown={skill.rawMarkdown}
                bodyMarkdown={skill.bodyMarkdown}
                wordCount={skill.wordCount}
                lineCount={skill.lineCount}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
