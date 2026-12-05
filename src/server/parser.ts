export interface ParsedSkillMd {
  frontmatter: Record<string, unknown>;
  name: string;
  description: string;
  bodyMarkdown: string;
  headings: string[];
  wordCount: number;
  lineCount: number;
  qualityScore: number;
  qualityNotes: string[];
}

/**
 * Lightweight, dependency-free YAML frontmatter parser tailored for SKILL.md files.
 * Handles simple key: value pairs, quoted strings, folded/literal block scalars (>, >-, |, |-),
 * inline arrays [a, b], and simple nested metadata blocks.
 */
export function parseFrontmatter(raw: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const normalized = raw.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) {
    return { frontmatter: {}, body: normalized };
  }

  const endIdx = normalized.indexOf("\n---", 4);
  if (endIdx === -1) {
    return { frontmatter: {}, body: normalized };
  }

  const fmBlock = normalized.slice(4, endIdx);
  const afterClose = normalized.slice(endIdx + 4);
  const body = afterClose.replace(/^\n+/, "");

  const frontmatter: Record<string, unknown> = {};
  const lines = fmBlock.split("\n");

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith("#")) {
      i++;
      continue;
    }

    const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) {
      i++;
      continue;
    }

    const key = match[1];
    const rest = match[2].trim();

    // Block scalar (> or >- or | or |-)
    if (rest === ">" || rest === ">-" || rest === "|" || rest === "|-") {
      const folded = rest.startsWith(">");
      const blockLines: string[] = [];
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (nextLine.trim() === "") {
          blockLines.push("");
          i++;
          continue;
        }
        if (/^\s+/.test(nextLine)) {
          blockLines.push(nextLine.replace(/^\s+/, ""));
          i++;
        } else {
          break;
        }
      }
      frontmatter[key] = folded
        ? blockLines.join(" ").replace(/\s+/g, " ").trim()
        : blockLines.join("\n").trim();
      continue;
    }

    // Nested mapping or list block
    if (rest === "") {
      const nestedObj: Record<string, string> = {};
      const nestedList: string[] = [];
      i++;
      while (i < lines.length) {
        const nextLine = lines[i];
        if (nextLine.trim() === "") {
          i++;
          continue;
        }
        if (!/^\s+/.test(nextLine)) break;
        const trimmed = nextLine.trim();
        if (trimmed.startsWith("- ")) {
          nestedList.push(unquote(trimmed.slice(2).trim()));
        } else {
          const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(trimmed);
          if (kv) {
            nestedObj[kv[1]] = unquote(kv[2].trim());
          }
        }
        i++;
      }
      if (nestedList.length > 0) {
        frontmatter[key] = nestedList;
      } else if (Object.keys(nestedObj).length > 0) {
        frontmatter[key] = nestedObj;
      } else {
        frontmatter[key] = "";
      }
      continue;
    }

    // Inline list [a, b, c]
    if (rest.startsWith("[") && rest.endsWith("]")) {
      frontmatter[key] = rest
        .slice(1, -1)
        .split(",")
        .map((v) => unquote(v.trim()))
        .filter(Boolean);
      i++;
      continue;
    }

    frontmatter[key] = unquote(rest);
    i++;
  }

  return { frontmatter, body };
}

function unquote(val: string): string {
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    return val.slice(1, -1);
  }
  return val;
}

export function slugifySkillName(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64) || "unnamed-skill";
}

export function deriveSkillSlug(skillPath: string, fallbackRepo: string): string {
  const normalized = skillPath.replace(/^\/+/, "");
  const parts = normalized.split("/");
  if (parts.length >= 2) {
    // e.g. skills/frontend-design/SKILL.md -> frontend-design
    return slugifySkillName(parts[parts.length - 2]);
  }
  return slugifySkillName(fallbackRepo);
}

export function parseSkillMarkdown(
  raw: string,
  fallbackName: string,
  fallbackDescription = ""
): ParsedSkillMd {
  const { frontmatter, body } = parseFrontmatter(raw);
  const lines = raw.replace(/\r\n/g, "\n").split("\n");
  const headings: string[] = [];

  for (const line of body.split("\n")) {
    const h = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (h) {
      headings.push(h[1].trim());
    }
  }

  const fmName =
    typeof frontmatter.name === "string" && frontmatter.name.trim()
      ? frontmatter.name.trim()
      : headings[0] || fallbackName;

  let fmDesc =
    typeof frontmatter.description === "string" && frontmatter.description.trim()
      ? frontmatter.description.trim()
      : fallbackDescription;

  if (!fmDesc) {
    const firstParagraph = body
      .split("\n\n")
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#") && !p.startsWith("```") && !p.startsWith("<!--"));
    fmDesc = firstParagraph ? firstParagraph.replace(/\s+/g, " ").slice(0, 220) : "";
  }

  const words = body.trim() ? body.trim().split(/\s+/).length : 0;

  // Quality heuristic (0-100)
  let qualityScore = 30;
  const qualityNotes: string[] = [];

  if (typeof frontmatter.name === "string" && frontmatter.name.trim()) {
    qualityScore += 15;
  } else {
    qualityNotes.push("Missing YAML frontmatter 'name'");
  }

  if (typeof frontmatter.description === "string" && frontmatter.description.trim().length >= 30) {
    qualityScore += 20;
  } else {
    qualityNotes.push("Short or missing trigger description in frontmatter");
  }

  if (headings.length >= 2) {
    qualityScore += 15;
  } else {
    qualityNotes.push("Minimal section structure");
  }

  if (body.includes("```")) {
    qualityScore += 10;
  }

  if (words >= 120 && words <= 4500) {
    qualityScore += 10;
  } else if (words < 120) {
    qualityNotes.push("Very brief instructions (<120 words)");
  } else {
    qualityNotes.push("Very long skill (>4,500 words; may consume extra context)");
  }

  if (qualityNotes.length === 0) {
    qualityNotes.push("Well-structured SKILL.md with clear frontmatter and sections");
  }

  return {
    frontmatter,
    name: fmName,
    description: fmDesc,
    bodyMarkdown: body,
    headings,
    wordCount: words,
    lineCount: lines.length,
    qualityScore: Math.min(100, Math.max(0, qualityScore)),
    qualityNotes,
  };
}
