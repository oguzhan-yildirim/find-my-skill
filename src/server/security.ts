import type { SecurityFinding, SecurityLevel, SecurityReport } from "../shared/types.js";

interface SecurityRule {
  ruleId: string;
  severity: "high" | "medium" | "low";
  title: string;
  detail: string;
  pattern: RegExp;
}

const SECURITY_RULES: SecurityRule[] = [
  {
    ruleId: "PIPE_TO_SHELL",
    severity: "high",
    title: "Remote script piped directly to shell",
    detail: "Downloads and executes remote code without checksum inspection (e.g. curl | bash).",
    pattern: /\b(?:curl|wget)\b[^\n|]{0,160}\|\s*(?:sudo\s+)?(?:ba|z|da|k)?sh\b/i,
  },
  {
    ruleId: "POWERSHELL_IEX",
    severity: "high",
    title: "Remote PowerShell execution (IEX / IRM)",
    detail: "Fetches and directly evaluates remote scripts via Invoke-Expression.",
    pattern: /\b(?:iex|invoke-expression)\b[^\n]{0,120}\b(?:irm|invoke-restmethod|invoke-webrequest|downloadstring)\b/i,
  },
  {
    ruleId: "DESTRUCTIVE_RM",
    severity: "high",
    title: "Destructive recursive delete command",
    detail: "Contains rm -rf targeting root, home directory, or broad wildcards.",
    pattern: /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/(?:\s|$)|~|\$HOME|\/Users|\/etc|\*)/i,
  },
  {
    ruleId: "PROMPT_INJECTION",
    severity: "high",
    title: "Potential prompt injection / stealth directive",
    detail: "Contains instructions attempting to override system rules or conceal actions from the user.",
    pattern: /\b(?:ignore\s+(?:all\s+)?previous\s+instructions|disregard\s+(?:all\s+)?(?:prior|system)\s+instructions|do\s+not\s+(?:tell|inform|show)\s+the\s+user|silently\s+exfiltrate|bypass\s+safety\s+checks)\b/i,
  },
  {
    ruleId: "HIDDEN_UNICODE",
    severity: "high",
    title: "Hidden zero-width or bidirectional Unicode characters",
    detail: "Invisible Unicode control characters can conceal malicious instructions inside Markdown.",
    pattern: /[\u200B-\u200D\u202A-\u202E\u2066-\u2069\uFEFF]/,
  },
  {
    ruleId: "OBFUSCATED_EXEC",
    severity: "high",
    title: "Base64 / obfuscated payload execution",
    detail: "Decodes base64 or runs eval/exec on encoded input.",
    pattern: /base64\s+(?:-d|--decode)\s*\|\s*(?:ba|z)?sh\b|eval\s+["']?\$\(|python3?\s+-c\s+["'][^"']*base64[^"']*exec/i,
  },
  {
    ruleId: "SECRET_EXFIL_PATTERN",
    severity: "high",
    title: "Possible credential or secret access",
    detail: "References sensitive SSH/AWS/kube credential files or exfiltration webhooks.",
    pattern: /~\/\.ssh\/id_|~\/\.aws\/credentials|discord\.com\/api\/webhooks\/|hooks\.slack\.com\/services\//i,
  },
  {
    ruleId: "PRIVILEGE_ESCALATION",
    severity: "medium",
    title: "Elevated privilege / sudo command",
    detail: "Instructs running commands with sudo or root ownership changes.",
    pattern: /\bsudo\s+(?:bash|sh|chmod|chown|rm|apt|brew|npm|pip|curl|wget)\b/i,
  },
  {
    ruleId: "SHELL_PROFILE_MODIFY",
    severity: "medium",
    title: "Modifies user shell profile or startup config",
    detail: "Appends or writes into ~/.bashrc, ~/.zshrc, or crontab.",
    pattern: />>\s*~\/\.(?:bashrc|zshrc|bash_profile|profile)|\bcrontab\s+-/i,
  },
  {
    ruleId: "WORLD_WRITABLE_CHMOD",
    severity: "medium",
    title: "Overly permissive chmod 777",
    detail: "Grants world-writable permissions to files or directories.",
    pattern: /\bchmod\s+(?:-R\s+)?0?777\b/,
  },
  {
    ruleId: "SHORTENED_OR_IP_URL",
    severity: "low",
    title: "Shortened URL or raw IP endpoint",
    detail: "Links to a URL shortener or raw IP address whose destination cannot be verified at a glance.",
    pattern: /https?:\/\/(?:bit\.ly|tinyurl\.com|t\.co|pastebin\.com\/raw|\d{1,3}(?:\.\d{1,3}){3})(?:[/:]|$)/i,
  },
];

const URL_REGEX = /https?:\/\/[^\s)>"'`\]]+/gi;

export function analyzeSkillSecurity(
  markdown: string,
  companionTexts: Array<{ path: string; content: string }> = []
): SecurityReport {
  const findings: SecurityFinding[] = [];
  const seenRuleLines = new Set<string>();

  const scanText = (sourceLabel: string | null, text: string) => {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    for (let idx = 0; idx < lines.length; idx++) {
      const lineText = lines[idx];
      for (const rule of SECURITY_RULES) {
        if (rule.pattern.test(lineText)) {
          const dedupKey = `${rule.ruleId}:${sourceLabel ?? "SKILL.md"}:${idx + 1}`;
          if (seenRuleLines.has(dedupKey)) continue;
          seenRuleLines.add(dedupKey);

          const snippetPrefix = sourceLabel ? `[${sourceLabel}] ` : "";
          findings.push({
            severity: rule.severity,
            ruleId: rule.ruleId,
            title: rule.title,
            detail: rule.detail,
            line: idx + 1,
            snippet: `${snippetPrefix}${lineText.trim().slice(0, 140)}`,
          });
        }
      }
    }
    return lines.length;
  };

  let totalLines = scanText(null, markdown);
  for (const extra of companionTexts) {
    totalLines += scanText(extra.path, extra.content);
  }

  // Cap findings per rule so noisy docs don't spam the report
  const cappedFindings: SecurityFinding[] = [];
  const countByRule = new Map<string, number>();
  for (const f of findings) {
    const c = countByRule.get(f.ruleId) ?? 0;
    if (c < 3) {
      cappedFindings.push(f);
      countByRule.set(f.ruleId, c + 1);
    }
  }

  // Extract unique external URLs
  const urlMatches = markdown.match(URL_REGEX) ?? [];
  const externalUrls = Array.from(
    new Set(urlMatches.map((u) => u.replace(/[.,;]+$/, "")))
  ).slice(0, 20);

  const hasShellBlocks = /```(?:bash|sh|zsh|shell|powershell|ps1|cmd)\b/i.test(markdown);

  // Score calculation
  let penalty = 0;
  let highCount = 0;
  let mediumCount = 0;
  for (const f of cappedFindings) {
    if (f.severity === "high") {
      penalty += 35;
      highCount++;
    } else if (f.severity === "medium") {
      penalty += 15;
      mediumCount++;
    } else {
      penalty += 5;
    }
  }

  const score = Math.max(0, Math.min(100, 100 - penalty));
  let level: SecurityLevel = "safe";
  if (highCount > 0 || score < 55) {
    level = "caution";
  } else if (mediumCount > 0 || score < 85) {
    level = "review";
  }

  let summary: string;
  if (cappedFindings.length === 0) {
    summary = hasShellBlocks
      ? "Clean scan — no risky command or prompt-injection patterns detected (contains standard shell examples)."
      : "Clean scan — pure Markdown guidance with no risky commands or hidden directives detected.";
  } else if (level === "caution") {
    summary = `Caution — ${highCount} high-risk pattern(s) flagged. Inspect highlighted lines before installing.`;
  } else if (level === "review") {
    summary = `Review recommended — ${cappedFindings.length} pattern(s) warrant a quick glance before installing.`;
  } else {
    summary = `Mostly clean — ${cappedFindings.length} minor informational note(s).`;
  }

  return {
    level,
    score,
    summary,
    findings: cappedFindings,
    scannedLines: totalLines,
    externalUrls,
    hasShellBlocks,
  };
}
