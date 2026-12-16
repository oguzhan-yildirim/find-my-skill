import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  APP_MIME_TYPE,
  APP_TOOLS,
  APP_URI,
  PUBLIC_TOOLS,
  createFindMySkillServer,
} from "../src/server/mcp-server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const UI_EXT = "io.modelcontextprotocol/ui";
const UI_CAPABILITIES = {
  extensions: { [UI_EXT]: { mimeTypes: [APP_MIME_TYPE] } },
};

type ToolResult = {
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
  content: Array<{ type: string; text?: string }>;
};

describe("Find My Skill MCP Server & MCP App Protocol", () => {
  it("exposes all 14 tools, Antigravity UI entrypoints, and self-contained ui:// resource for UI-capable clients", async () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "fms-mcp-e2e-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist/server.js"), `--data-dir=${tmpData}`],
    });
    const client = new Client(
      { name: "fms-test-client", version: "1.0.0" },
      { capabilities: UI_CAPABILITIES }
    );

    try {
      await client.connect(transport);
      await client.ping();

      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames).toHaveLength(14);
      for (const name of PUBLIC_TOOLS) expect(toolNames).toContain(name);
      for (const name of APP_TOOLS) expect(toolNames).toContain(name);

      const finderTool = toolsRes.tools.find((t) => t.name === "open_skill_finder");
      const meta = (finderTool as { _meta?: Record<string, unknown> })?._meta;
      expect((meta?.ui as { resourceUri?: string })?.resourceUri).toBe(APP_URI);
      const agyUi = meta?.["com.google.antigravity/ui"] as {
        entrypoints?: Array<{ type: string; title: string }>;
      };
      expect(agyUi?.entrypoints?.map((e) => e.type)).toEqual(["aux_pane", "global"]);

      const resourcesRes = await client.listResources();
      const uiRes = resourcesRes.resources.find((r) => r.uri === APP_URI);
      expect(uiRes).toBeDefined();
      expect(uiRes?.mimeType).toBe(APP_MIME_TYPE);

      const htmlRes = await client.readResource({ uri: APP_URI });
      const first = htmlRes.contents[0];
      expect("text" in first && first.text).toContain("<!doctype html>");
      expect("text" in first && first.text.length).toBeGreaterThan(50000);

      // Verify entrypoint empty-object launch `{}` returns structured payload cleanly
      const launchRes = await client.callTool({ name: "open_skill_finder", arguments: {} });
      expect(launchRes.isError).toBeFalsy();
      const sc = launchRes.structuredContent as { items?: unknown[]; view?: string };
      expect(sc?.view).toBe("trending");
      expect(Array.isArray(sc?.items)).toBe(true);
      expect(sc?.items?.length ?? 0).toBeGreaterThan(0);
    } finally {
      await client.close();
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });

  it("hides all app_* tools over stdio for generic headless clients", async () => {
    const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), "fms-mcp-headless-"));
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: [path.join(repoRoot, "dist/server.js"), `--data-dir=${tmpData}`],
    });
    const client = new Client({ name: "glama-scanner", version: "1.0.0" });

    try {
      await client.connect(transport);
      await client.ping();

      const toolsRes = await client.listTools();
      const toolNames = toolsRes.tools.map((t) => t.name);
      expect(toolNames.sort()).toEqual([...PUBLIC_TOOLS].sort());
      expect(toolNames.filter((n) => n.startsWith("app_"))).toEqual([]);
    } finally {
      await client.close();
      fs.rmSync(tmpData, { recursive: true, force: true });
    }
  });
});

describe("app-only UI bridge tools are default-deny gated by client", () => {
  const dirs: string[] = [];
  const open: Array<() => Promise<void>> = [];

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  afterAll(async () => {
    for (const close of open) await close();
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  });

  async function connect(name: string, capabilities: Record<string, unknown> = {}) {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "fms-gate-"));
    const appHtmlPath = path.join(dataDir, "app.html");
    fs.writeFileSync(appHtmlPath, "<!doctype html><html><body>test</body></html>");
    dirs.push(dataDir);

    const { server } = createFindMySkillServer({ dataDir, appHtmlPath });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await server.connect(st);
    const client = new Client({ name, version: "1.0.0" }, { capabilities });
    await client.connect(ct);
    open.push(async () => {
      await client.close();
      await server.close();
    });
    // Round-trip once so the server has processed notifications/initialized.
    await client.ping();
    return { client, server };
  }

  const listToolNames = async (client: Client) =>
    (await client.listTools()).tools.map((t) => t.name);

  async function callOutcome(client: Client, name: string, args: Record<string, unknown>) {
    try {
      const r = (await client.callTool({ name, arguments: args })) as ToolResult;
      return { isError: r.isError === true, text: r.content.map((c) => c.text ?? "").join("\n") };
    } catch (e) {
      return { isError: true, text: e instanceof Error ? e.message : String(e) };
    }
  }

  it.each([
    "claude-code",
    "Codex",
    "cursor-agent",
    "gemini-cli-mcp-client",
    "opencode",
    "zed",
    "windsurf",
    "glama-scanner",
    "unknown-agent",
  ])("generic headless host %s sees only the 6 public tools (0 app_* tools)", async (name) => {
    const { client } = await connect(name);
    const names = await listToolNames(client);
    expect(names.filter((n) => n.startsWith("app_"))).toEqual([]);
    expect(names).toHaveLength(6);
    expect(names.sort()).toEqual([...PUBLIC_TOOLS].sort());
  });

  it("headless hosts cannot call mutating app_* tools like app_uninstall_skill or app_save_settings", async () => {
    for (const host of ["claude-code", "glama-scanner", "unknown-agent"]) {
      const { client } = await connect(host);

      const uninstall = await callOutcome(client, "app_uninstall_skill", {
        slug: "demo",
        target: "antigravity",
      });
      expect(uninstall.isError).toBe(true);
      expect(uninstall.text).toMatch(/disabled/i);

      const saveSettings = await callOutcome(client, "app_save_settings", {
        clearCache: true,
      });
      expect(saveSettings.isError).toBe(true);
      expect(saveSettings.text).toMatch(/disabled/i);

      // Public tools continue to work cleanly.
      const installed = await callOutcome(client, "list_installed_skills", {});
      expect(installed.isError).toBe(false);
    }
  });

  it("client advertising io.modelcontextprotocol/ui capability sees all 14 tools", async () => {
    const { client, server } = await connect("claude-code", UI_CAPABILITIES);
    expect(server.server.getClientCapabilities()?.extensions?.[UI_EXT]).toEqual({
      mimeTypes: [APP_MIME_TYPE],
    });
    const names = await listToolNames(client);
    expect(names).toHaveLength(14);
    expect(names.filter((n) => n.startsWith("app_")).sort()).toEqual([...APP_TOOLS].sort());

    const bookmark = await callOutcome(client, "app_toggle_bookmark", {
      id: "anthropics/skills",
    });
    expect(bookmark.isError).toBe(false);
  });

  it.each(["antigravity", "Antigravity IDE", "find-my-skill"])(
    "known MCP App host %s sees all 14 tools",
    async (name) => {
      const { client } = await connect(name);
      const names = await listToolNames(client);
      expect(names).toHaveLength(14);
      expect(names.filter((n) => n.startsWith("app_")).sort()).toEqual([...APP_TOOLS].sort());
    }
  );

  it("FIND_MY_SKILL_FORCE_APP_TOOLS=1 exposes all 14 tools to headless hosts", async () => {
    vi.stubEnv("FIND_MY_SKILL_FORCE_APP_TOOLS", "1");
    const { client } = await connect("codex");
    const names = await listToolNames(client);
    expect(names).toHaveLength(14);
    expect(names.filter((n) => n.startsWith("app_")).sort()).toEqual([...APP_TOOLS].sort());
  });

  it("provides crisp TDQS metadata, parameter descriptions, and accurate annotations on all tools", async () => {
    const { client } = await connect("antigravity");
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(14);

    for (const tool of tools) {
      expect(tool.title, `${tool.name} title`).toBeTruthy();
      expect(tool.description && tool.description.length > 30, `${tool.name} description`).toBe(
        true
      );
      expect(tool.annotations, `${tool.name} annotations`).toBeDefined();
      expect(typeof tool.annotations?.readOnlyHint).toBe("boolean");
      expect(typeof tool.annotations?.destructiveHint).toBe("boolean");
      expect(typeof tool.annotations?.idempotentHint).toBe("boolean");
      expect(typeof tool.annotations?.openWorldHint).toBe("boolean");

      const props = (tool.inputSchema?.properties ?? {}) as Record<
        string,
        { description?: string }
      >;
      for (const [param, schema] of Object.entries(props)) {
        expect(
          schema.description && schema.description.trim().length > 5,
          `${tool.name}.${param} description`
        ).toBe(true);
      }
    }

    const byName = new Map(tools.map((t) => [t.name, t]));
    expect(byName.get("open_skill_finder")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get("search_github_skills")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get("list_repo_skills")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get("inspect_github_skill")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get("install_github_skill")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: true,
    });
    expect(byName.get("list_installed_skills")?.annotations).toMatchObject({
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    });
    expect(byName.get("app_uninstall_skill")?.annotations).toMatchObject({
      readOnlyHint: false,
      destructiveHint: true,
      openWorldHint: false,
    });
  });
});
