import React, { useState } from "react";
import { X, KeyRound, Trash2, Check, Shield } from "lucide-react";
import type { AgentTarget, AppSettingsView } from "../../shared/types.js";

interface SettingsModalProps {
  settings: AppSettingsView;
  saving: boolean;
  onClose: () => void;
  onSave: (opts: {
    githubToken?: string | null;
    defaultTarget?: AgentTarget;
    requireReviewBeforeInstall?: boolean;
    clearCache?: boolean;
  }) => Promise<void>;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  saving,
  onClose,
  onSave,
}) => {
  const [tokenInput, setTokenInput] = useState("");
  const [defaultTarget, setDefaultTarget] = useState<AgentTarget>(settings.defaultTarget);
  const [requireReview, setRequireReview] = useState<boolean>(settings.requireReviewBeforeInstall);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSave({
      githubToken: tokenInput.trim() ? tokenInput.trim() : undefined,
      defaultTarget,
      requireReviewBeforeInstall: requireReview,
    });
    setTokenInput("");
  };

  return (
    <div className="fms-overlay" onClick={onClose}>
      <div className="fms-modal-center" onClick={(e) => e.stopPropagation()}>
        <div className="fms-drawer-header">
          <div>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Find My Skill Settings</h2>
            <p className="fms-help-text" style={{ marginTop: 2 }}>
              Stored locally in {settings.dataDir} (mode 0600)
            </p>
          </div>
          <button type="button" className="fms-icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <form className="fms-drawer-body" onSubmit={handleSave}>
          <div className="fms-field">
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <KeyRound size={13} />
              GitHub Personal Access Token (Optional)
            </label>
            <input
              type="password"
              placeholder={
                settings.hasGithubToken
                  ? `Active token (${settings.tokenHint}) — paste new token to replace`
                  : "ghp_... or github_pat_... (public_repo read-only is enough)"
              }
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <p className="fms-help-text">
              Works out of the box without a token! Adding a free read-only GitHub token boosts
              rate limit from 60/hr to <strong>5,000/hr</strong> and unlocks GitHub-wide{" "}
              <code>filename:SKILL.md</code> deep code search.
            </p>
            <p className="fms-help-text" style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <Shield size={12} /> Never shared with the LLM or sent anywhere except api.github.com.
            </p>
            {settings.hasGithubToken && (
              <div>
                <button
                  type="button"
                  className="fms-btn-secondary fms-btn-sm fms-btn-danger"
                  disabled={saving}
                  onClick={() => onSave({ githubToken: null })}
                >
                  Remove Saved Token
                </button>
              </div>
            )}
          </div>

          <div className="fms-field">
            <label>Default One-Click Install Target</label>
            <select
              className="fms-select"
              style={{ height: 34 }}
              value={defaultTarget}
              onChange={(e) => setDefaultTarget(e.target.value as AgentTarget)}
            >
              <option value="antigravity">Antigravity (~/.gemini/config/skills)</option>
              <option value="claude">Claude Code (~/.claude/skills)</option>
              <option value="cursor">Cursor (~/.cursor/skills)</option>
              <option value="codex">Codex (~/.codex/skills)</option>
            </select>
          </div>

          <div className="fms-field">
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                cursor: "pointer",
                padding: "9px 11px",
                borderRadius: 9,
                border: "1px solid var(--fms-border)",
                background: "var(--fms-bg-elevated)",
              }}
            >
              <input
                type="checkbox"
                checked={requireReview}
                onChange={(e) => setRequireReview(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <div>
                <div style={{ fontWeight: 600, fontSize: 12 }}>
                  Read-first safety gate (Recommended)
                </div>
                <div className="fms-help-text" style={{ fontWeight: 400, marginTop: 2 }}>
                  Requires opening and confirming <code>SKILL.md</code> &amp; companion scripts before
                  anything is written to disk. Uncheck to enable instant 1-click install on cards.
                </div>
              </div>
            </label>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "10px 12px",
              borderRadius: 9,
              border: "1px solid var(--fms-border)",
              background: "var(--fms-bg-elevated)",
            }}
          >
            <div>
              <div style={{ fontWeight: 600, fontSize: 12 }}>Local Metadata Cache</div>
              <div className="fms-help-text">{settings.cacheEntries} cached GitHub response(s)</div>
            </div>
            <button
              type="button"
              className="fms-btn-secondary fms-btn-sm"
              disabled={saving}
              onClick={() => onSave({ clearCache: true })}
            >
              <Trash2 size={12} />
              Clear Cache
            </button>
          </div>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
            <button type="button" className="fms-btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="fms-btn-primary" disabled={saving}>
              <Check size={14} />
              Save Settings
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
