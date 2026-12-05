import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");

describe("Find My Skill MCP Server & MCP App Protocol", () => {
  it("exposes MCP tools, Antigravity UI entrypoints, and self-contained ui:// resource", async () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "fms-mcp-e2e-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist/server.js"), `--data-dir=${tmpData}`],
    });
    const client = new Client({ name: "fms-test-client", version: "1.0.0" });

    try {
      await client.connect(transport);

      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toContain("open_skill_finder");
      expect(toolNames).toContain("search_github_skills");
      expect(toolNames).toContain("list_repo_skills");
      expect(toolNames).toContain("inspect_github_skill");
      expect(toolNames).toContain("install_github_skill");
      expect(toolNames).toContain("app_search");

      const finderTool = toolsRes.tools.find((t) => t.name === "open_skill_finder");
      const meta = (finderTool as { _meta?: Record<string, unknown> })?._meta;
      expect((meta?.ui as { resourceUri?: string })?.resourceUri).toBe(
        "ui://find-my-skill/app.html"
      );
      const agyUi = meta?.["com.google.antigravity/ui"] as {
        entrypoints?: Array<{ type: string; title: string }>;
      };
      expect(agyUi?.entrypoints?.map((e) => e.type)).toEqual(["aux_pane", "global"]);

      const resourcesRes = await client.listResources();
      const uiRes = resourcesRes.resources.find((r) => r.uri === "ui://find-my-skill/app.html");
      expect(uiRes).toBeDefined();
      expect(uiRes?.mimeType).toBe("text/html;profile=mcp-app");

      const htmlRes = await client.readResource({ uri: "ui://find-my-skill/app.html" });
      const first = htmlRes.contents[0];
      expect("text" in first && first.text).toContain("<!doctype html>");
      expect("text" in first && first.text.length).toBeGreaterThan(50000);

      // Verify entrypoint empty-object launch `{}` returns structured payload cleanly
      const launchRes = await client.callTool({ name: "open_skill_finder", arguments: {} });
      expect(launchRes.isError).toBeFalsy();
      const sc = launchRes.structuredContent as { items?: unknown[]; view?: string };
      expect(sc?.view).toBe("trending");
      expect(Array.isArray(sc?.items)).toBe(true);
      expect((sc?.items?.length ?? 0)).toBeGreaterThan(0);
    } finally {
      await client.close();
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });
});
