import React, { useMemo, useState } from "react";
import { Code2, Copy, Check, FileText } from "lucide-react";

interface MarkdownPreviewProps {
  rawMarkdown: string;
  bodyMarkdown: string;
  wordCount: number;
  lineCount: number;
}

type Block =
  | { type: "heading"; level: number; text: string }
  | { type: "code"; lang: string; text: string }
  | { type: "list"; items: string[] }
  | { type: "paragraph"; text: string };

function parseBlocks(md: string): Block[] {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (!line.trim()) {
      i++;
      continue;
    }

    // Fenced code block
    const fence = /^```([a-zA-Z0-9_-]*)/.exec(line.trim());
    if (fence) {
      const lang = fence[1] || "";
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      blocks.push({ type: "code", lang, text: codeLines.join("\n") });
      continue;
    }

    // Heading
    const heading = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2].trim() });
      i++;
      continue;
    }

    // List
    if (/^\s*(?:[-*+]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*(?:[-*+]|\d+\.)\s+/, "").trim());
        i++;
      }
      blocks.push({ type: "list", items });
      continue;
    }

    // Paragraph
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("#") &&
      !lines[i].trim().startsWith("```") &&
      !/^\s*(?:[-*+]|\d+\.)\s+/.test(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", text: para.join(" ") });
  }

  return blocks;
}

function renderInline(text: string): React.ReactNode[] {
  // Split on inline code `...` and **bold** safely without HTML injection
  const tokens = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return tokens.map((tok, idx) => {
    if (tok.startsWith("`") && tok.endsWith("`") && tok.length > 2) {
      return <code key={idx}>{tok.slice(1, -1)}</code>;
    }
    if (tok.startsWith("**") && tok.endsWith("**") && tok.length > 4) {
      return <strong key={idx}>{tok.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{tok}</React.Fragment>;
  });
}

export const MarkdownPreview: React.FC<MarkdownPreviewProps> = ({
  rawMarkdown,
  bodyMarkdown,
  wordCount,
  lineCount,
}) => {
  const [rawMode, setRawMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const blocks = useMemo(() => parseBlocks(bodyMarkdown), [bodyMarkdown]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(rawMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be blocked in sandboxed iframe
    }
  };

  return (
    <div className="fms-md-wrap">
      <div className="fms-md-toolbar">
        <span>
          SKILL.md · {wordCount.toLocaleString()} words · {lineCount.toLocaleString()} lines
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            className="fms-btn-secondary fms-btn-sm"
            onClick={() => setRawMode((v) => !v)}
          >
            {rawMode ? <FileText size={12} /> : <Code2 size={12} />}
            {rawMode ? "Rendered" : "Raw"}
          </button>
          <button
            type="button"
            className="fms-btn-secondary fms-btn-sm"
            onClick={handleCopy}
          >
            {copied ? <Check size={12} /> : <Copy size={12} />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>

      <div className="fms-md-content">
        {rawMode ? (
          <pre style={{ margin: 0 }}>
            <code>{rawMarkdown}</code>
          </pre>
        ) : (
          blocks.map((block, idx) => {
            if (block.type === "heading") {
              if (block.level === 1) return <h1 key={idx}>{renderInline(block.text)}</h1>;
              if (block.level === 2) return <h2 key={idx}>{renderInline(block.text)}</h2>;
              return <h3 key={idx}>{renderInline(block.text)}</h3>;
            }
            if (block.type === "code") {
              return (
                <pre key={idx}>
                  <code>{block.text}</code>
                </pre>
              );
            }
            if (block.type === "list") {
              return (
                <ul key={idx}>
                  {block.items.map((item, j) => (
                    <li key={j}>{renderInline(item)}</li>
                  ))}
                </ul>
              );
            }
            return <p key={idx}>{renderInline(block.text)}</p>;
          })
        )}
      </div>
    </div>
  );
};
