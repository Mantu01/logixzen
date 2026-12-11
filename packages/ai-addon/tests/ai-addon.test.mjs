import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import Module from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "logixzen-ai-addon-test-"));
const USER_DATA_DIR = path.join(TEST_ROOT, "userData");
fs.mkdirSync(USER_DATA_DIR, { recursive: true });

const origLoad = Module._load;
Module._load = function (request) {
  if (request === "electron") {
    return {
      app: {
        isPackaged: false,
        getVersion: () => "0.1.0",
        getLocale: () => "en-US",
        getPath: (name) => (name === "userData" ? USER_DATA_DIR : TEST_ROOT),
      },
      BrowserWindow: { getAllWindows: () => [] },
      Notification: { isSupported: () => false },
      safeStorage: {
        isEncryptionAvailable: () => true,
        encryptString: (s) => Buffer.from(s, "utf8"),
        decryptString: (b) => b.toString("utf8"),
      },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    };
  }
  return origLoad.apply(this, arguments);
};

const req = Module.createRequire(import.meta.url);
const REPO_ROOT = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, "$1")),
  "../../..",
);
const APP_ROOT = path.join(REPO_ROOT, "apps/desktop");
const DIST_ELECTRON = path.join(APP_ROOT, "dist-electron");
let addonsDist = DIST_ELECTRON;
if (!fs.existsSync(path.join(DIST_ELECTRON, "electron/addons/manager.js"))) {
  addonsDist = path.join(TEST_ROOT, "dist-electron");
  const tscBin = req.resolve("typescript/bin/tsc", { paths: [APP_ROOT] });
  execFileSync(
    process.execPath,
    [tscBin, "-p", "tsconfig.electron.json", "--outDir", addonsDist],
    { cwd: APP_ROOT, stdio: "pipe" },
  );
}
const { AddonManager } = req(path.join(addonsDist, "electron/addons/manager.js"));
const { closeAppDb } = req(path.join(addonsDist, "electron/app-db.js"));
const { ADDON_ID } = { ADDON_ID: "com.logixzen.ai-assistant" };

test.after(() => {
  closeAppDb();
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
});

test("packaged ai-assistant .lzxaddon is under 1 MB and uses host React without bundling React", async () => {
  const packPath = path.join(REPO_ROOT, "packages/ai-addon/build/com.logixzen.ai-assistant.lzxaddon");
  assert.ok(fs.existsSync(packPath));
  const sizeBytes = fs.statSync(packPath).size;
  assert.ok(sizeBytes < 1024 * 1024, `Expected < 1 MB, got ${sizeBytes}`);

  const manager = new AddonManager();
  await manager.initialize();
  const res = await manager.installFromFile(packPath);
  assert.equal(res.addon.error, undefined);
  assert.equal(res.addon.state, "active");

  const installedRenderer = fs.readFileSync(
    path.join(manager.getAddonPath(ADDON_ID), "renderer/index.js"),
    "utf8",
  );
  const installedCss = fs.readFileSync(
    path.join(manager.getAddonPath(ADDON_ID), res.addon.styles[0]),
    "utf8",
  );
  assert.ok(installedRenderer.includes("__LOGIXZEN_ADDON_HOST__"));
  assert.ok(!installedRenderer.includes("react-dom/client"));
  assert.ok(installedRenderer.includes("Deep thinking"));
  assert.ok(!installedRenderer.includes("Deep Think:"));
  assert.ok(installedCss.includes(".ai-composer-box"));
  assert.ok(installedCss.includes(".ai-sidebar-backdrop.is-open"));

  await manager.uninstall(ADDON_ID, true);
});

test("OpenAI Base URL, encrypted secret masking, testConnection, and tool-calling + fallback work", async () => {
  let rejectToolsMode = false;
  let capturedRequests = [];

  const server = http.createServer((incoming, outgoing) => {
    let body = "";
    incoming.on("data", (chunk) => {
      body += chunk.toString("utf8");
    });
    incoming.on("end", () => {
      const parsed = JSON.parse(body);
      capturedRequests.push({ url: incoming.url, headers: incoming.headers, body: parsed });
      outgoing.setHeader("content-type", "application/json");

      if (parsed.max_tokens === 8) {
        outgoing.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
        return;
      }

      if (rejectToolsMode && Array.isArray(parsed.tools) && parsed.tools.length > 0) {
        outgoing.statusCode = 400;
        outgoing.end(JSON.stringify({ error: { message: "tools parameter is unsupported" } }));
        return;
      }

      const hasToolResult = parsed.messages.some((m) => m.role === "tool");
      if (!rejectToolsMode && !hasToolResult) {
        outgoing.end(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: null,
                  tool_calls: [
                    { id: "call_1", function: { name: "get_active_context", arguments: "{}" } },
                    { id: "call_2", function: { name: "describe_tables", arguments: '{"names":["users"]}' } },
                  ],
                },
              },
            ],
          }),
        );
        return;
      }

      outgoing.end(
        JSON.stringify({
          choices: [{ message: { content: "```sql\nSELECT id, email FROM users;\n```" } }],
        }),
      );
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/v1`;

  const manager = new AddonManager();
  await manager.initialize();
  const packPath = path.join(REPO_ROOT, "packages/ai-addon/build/com.logixzen.ai-assistant.lzxaddon");
  await manager.installFromFile(packPath);

  await manager.invoke(ADDON_ID, "key.set", {
    apiKey: "sk-secret-test-999",
    modelId: "primary",
  });
  const cfg = await manager.invoke(ADDON_ID, "config.set", {
    defaultModelId: "primary",
    models: [
      { id: "primary", name: "Primary", model: "gpt-4o-mini", baseUrl },
    ],
  });
  assert.equal(cfg.defaultModelId, "primary");
  assert.equal(cfg.models[0].baseUrl, baseUrl);
  assert.equal(cfg.modelViews[0].hasKey, true);
  assert.ok(!JSON.stringify(cfg).includes("sk-secret-test-999"));

  const conn = await manager.invoke(ADDON_ID, "connection.test", {});
  assert.equal(conn.ok, true);

  const esbuild = req(path.join(REPO_ROOT, "packages/ai-addon/node_modules/esbuild"));
  const agentOut = await esbuild.build({
    entryPoints: [path.join(REPO_ROOT, "packages/ai-addon/src/agent/tools.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    write: false,
  });
  const agentMod = { exports: {} };
  new Function("exports", "require", "module", agentOut.outputFiles[0].text)(
    agentMod.exports,
    req,
    agentMod,
  );
  const { runAgentTurn, executeClientTool } = agentMod.exports;

  const schemaTables = [
    {
      name: "users",
      columns: [
        { name: "id", type: "INTEGER", primaryKey: true },
        { name: "email", type: "TEXT", primaryKey: false },
      ],
      foreignKeys: [],
    },
    {
      name: "orders",
      columns: [
        { name: "id", type: "INTEGER", primaryKey: true },
        { name: "user_id", type: "INTEGER", primaryKey: false },
      ],
      foreignKeys: [{ from: "user_id", table: "users", to: "id" }],
    },
  ];

  const listOut = JSON.parse(
    (
      await executeClientTool(
        "list_tables",
        "{}",
        { page: "schema", open: true, onClose: () => {}, dialect: "sqlite", engineName: "SQLite", databaseName: "shop", getSchemaSummary: () => schemaTables, schema: { selectedTable: "orders", viewMode: "diagram" } },
      )
    ).output,
  );
  assert.deepEqual(listOut, ["users(2)", "orders(2)"]);

  const descOut = (
    await executeClientTool(
      "describe_tables",
      '{"names":["orders"]}',
      { page: "schema", open: true, onClose: () => {}, dialect: "sqlite", engineName: "SQLite", databaseName: "shop", getSchemaSummary: () => schemaTables, schema: { selectedTable: "orders", viewMode: "diagram" } },
    )
  ).output;
  assert.match(descOut, /orders: id INTEGER PK, user_id INTEGER -> users\.id/);

  const sampleOut = JSON.parse(
    (
      await executeClientTool(
        "sample_rows",
        '{"table":"users","limit":2}',
        {
          page: "schema",
          open: true,
          onClose: () => {},
          dialect: "sqlite",
          engineName: "SQLite",
          databaseName: "shop",
          getSchemaSummary: () => schemaTables,
          sampleTableRows: async (table, limit) => ({
            columns: ["id", "email"],
            rows: table === "users" ? [{ id: 1, email: "alice@test.edu" }].slice(0, limit) : [],
          }),
        },
      )
    ).output,
  );
  assert.equal(sampleOut.table, "users");
  assert.equal(sampleOut.rows[0].email, "alice@test.edu");

  const practiceCtxOut = JSON.parse(
    (
      await executeClientTool(
        "get_active_context",
        "{}",
        {
          page: "practice",
          open: true,
          onClose: () => {},
          dialect: "postgres",
          engineName: "PostgreSQL",
          databaseName: "shop",
          getSchemaSummary: () => schemaTables,
          practice: {
            question: { id: "q1", topicId: "joins", title: "User orders", type: "query", difficulty: "easy", description: "Count orders", datasetId: "shop", hints: ["Use GROUP BY"], points: 10 },
            answer: "SELECT * FROM users;",
            errorMessage: "column missing",
            hintsRevealed: 1,
            attemptCount: 2,
          },
        },
      )
    ).output,
  );
  assert.equal(practiceCtxOut.page, "practice");
  assert.equal(practiceCtxOut.attemptCount, 2);

  const noteOut = JSON.parse(
    (
      await executeClientTool(
        "get_active_note",
        "{}",
        {
          page: "notes",
          open: true,
          onClose: () => {},
          dialect: "sqlite",
          engineName: "SQLite",
          databaseName: null,
          getSchemaSummary: () => [],
          notes: { note: { id: "n1", title: "Window Fn", category: "SQL", content: "SELECT ROW_NUMBER() OVER ()" }, activeCategory: "SQL" },
        },
      )
    ).output,
  );
  assert.equal(noteOut.title, "Window Fn");

  const searchNoteOut = JSON.parse(
    (
      await executeClientTool(
        "search_notes",
        '{"query":"window"}',
        {
          page: "notes",
          open: true,
          onClose: () => {},
          dialect: "sqlite",
          engineName: "SQLite",
          databaseName: null,
          getSchemaSummary: () => [],
          listNotes: () => [{ id: "n1", title: "Window Fn", category: "SQL", content: "SELECT ROW_NUMBER() OVER ()" }],
        },
      )
    ).output,
  );
  assert.equal(searchNoteOut.length, 1);
  assert.equal(searchNoteOut[0].id, "n1");

  const queriesOut = JSON.parse(
    (
      await executeClientTool(
        "get_recent_queries",
        '{"limit":2}',
        { page: "editor", open: true, onClose: () => {}, dialect: "sqlite", engineName: "SQLite", databaseName: "shop", getSchemaSummary: () => schemaTables, editor: { fileName: "q.sql", sql: "SELECT 1;", lastError: null, recentQueries: () => ["SELECT 1;", "SELECT 2;", "SELECT 3;"] } },
      )
    ).output,
  );
  assert.deepEqual(queriesOut, ["SELECT 1;", "SELECT 2;"]);

  const progOut = JSON.parse(
    (
      await executeClientTool(
        "get_progress_summary",
        "{}",
        { page: "practice", open: true, onClose: () => {}, dialect: "sqlite", engineName: "SQLite", databaseName: "shop", getSchemaSummary: () => [], getProgressSummary: () => ({ solved: 5, points: 90, streak: 3 }) },
      )
    ).output,
  );
  assert.deepEqual(progOut, { solved: 5, points: 90, streak: 3 });

  const unrestrictedSchema = JSON.parse(
    (
      await executeClientTool(
        "list_tables",
        "{}",
        { page: "schema", open: true, onClose: () => {}, dialect: "sqlite", engineName: "SQLite", databaseName: "shop", getSchemaSummary: () => schemaTables },
      )
    ).output,
  );
  assert.deepEqual(unrestrictedSchema, ["users(2)", "orders(2)"]);

  const toolBadges = [];
  const sampleContext = {
    page: "editor",
    open: true,
    onClose: () => {},
    dialect: "sqlite",
    engineName: "SQLite",
    databaseName: "demo",
    getSchemaSummary: () => [
      {
        name: "users",
        columns: [
          { name: "id", type: "INTEGER", primaryKey: true },
          { name: "email", type: "TEXT", primaryKey: false },
        ],
        foreignKeys: [],
      },
    ],
    getProgressSummary: () => ({ solved: 3, points: 50, streak: 2 }),
    editor: {
      fileName: "query.sql",
      sql: "SELECT * FROM usrs;",
      lastError: "no such table: usrs",
      recentQueries: () => ["SELECT COUNT(*) FROM users;"],
    },
  };

    const reply1 = await runAgentTurn({
      userText: "Fix my query",
      history: [],
      context: sampleContext,
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      onToolBadge: (label) => toolBadges.push(label),
      isCancelled: () => false,
    });
    assert.match(reply1, /SELECT id, email FROM users/);
    assert.ok(toolBadges.some((b) => b.includes("read editor")));
    assert.ok(toolBadges.some((b) => b.includes("describe_tables")));
    assert.equal(capturedRequests[0].url, "/v1/chat/completions");
    assert.equal(capturedRequests[1].headers.authorization, "Bearer sk-secret-test-999");

    rejectToolsMode = true;
    const fallbackBadges = [];
    const reply2 = await runAgentTurn({
      userText: "Fix with fallback",
      history: [],
      context: {
        ...sampleContext,
        page: "notes",
        notes: { note: { id: "n1", title: "Joins", category: "SQL", content: "INNER JOIN notes" }, activeCategory: "SQL" },
      },
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      onToolBadge: (label) => fallbackBadges.push(label),
      isCancelled: () => false,
    });
  assert.match(reply2, /SELECT id, email FROM users/);
  assert.ok(fallbackBadges.includes("compact fallback"));

    await manager.invoke(ADDON_ID, "key.set", {
      apiKey: "sk-second-model-key",
      modelId: "second-model",
    });
    const multiCfg = await manager.invoke(ADDON_ID, "config.set", {
      defaultModelId: "second-model",
      models: [
        { id: "primary", name: "Primary", model: "gpt-4o-mini", baseUrl },
        { id: "second-model", name: "Secondary", model: "gpt-4.1-mini", baseUrl },
      ],
    });
    assert.equal(multiCfg.defaultModelId, "second-model");
    assert.equal(multiCfg.modelViews.length, 2);
    assert.equal(
      multiCfg.models.find((item) => item.id === "second-model").model,
      "gpt-4.1-mini",
    );

    const beforeSecondCount = capturedRequests.length;
    await runAgentTurn({
      userText: "Check second model",
      history: [],
      context: sampleContext,
      modelId: "second-model",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      onToolBadge: () => {},
      isCancelled: () => false,
    });
    const secondReq = capturedRequests[beforeSecondCount];
    assert.equal(secondReq.body.model, "gpt-4.1-mini");
    assert.equal(secondReq.headers.authorization, "Bearer sk-second-model-key");

    const trimmedCfg = await manager.invoke(ADDON_ID, "config.set", {
      defaultModelId: "primary",
      models: [multiCfg.models[0]],
    });
    assert.equal(trimmedCfg.modelViews.length, 1);

    await manager.invoke(ADDON_ID, "key.set", {
      apiKey: "sk-shared-provider-key",
      providerId: "prov-openai",
    });
    const customPrompt = "Answer in strict SQLite syntax only.";
    const providerCfg = await manager.invoke(ADDON_ID, "config.set", {
      defaultModelId: "p-fast",
      systemPrompt: customPrompt,
      models: [
        {
          id: "p-fast",
          name: "Fast",
          model: "gpt-4o-mini",
          baseUrl,
          providerId: "prov-openai",
          providerName: "OpenAI",
        },
        {
          id: "p-deep",
          name: "Deep",
          model: "gpt-4.1",
          baseUrl,
          providerId: "prov-openai",
          providerName: "OpenAI",
        },
      ],
    });
    assert.equal(providerCfg.systemPrompt, customPrompt);
    assert.equal(providerCfg.modelViews.length, 2);
    assert.equal(providerCfg.modelViews[0].hasKey, true);
    assert.equal(providerCfg.modelViews[1].hasKey, true);

    const beforeProviderChat = capturedRequests.length;
    await runAgentTurn({
      userText: "Test provider model & prompt",
      history: [],
      context: sampleContext,
      modelId: "p-deep",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      onToolBadge: () => {},
      isCancelled: () => false,
    });
    const provReq = capturedRequests[beforeProviderChat];
    assert.equal(provReq.body.model, "gpt-4.1");
    assert.equal(provReq.headers.authorization, "Bearer sk-shared-provider-key");
    assert.equal(provReq.body.messages[0].role, "system");
    assert.ok(provReq.body.messages[0].content.includes(customPrompt));
    assert.ok(provReq.body.messages[0].content.includes("Operate inside the LogixZen SQL workspace."));

    await manager.uninstall(ADDON_ID, true);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("AI assistant supports unlimited steps/history, streaming thinking/text, Anthropic tool_result grouping, abort & resume, and threads", async () => {
  const { runAgentSession, executeClientTool } = req("esbuild").buildSync
    ? (() => {
        const esbuild = req("esbuild");
        const bundled = esbuild.buildSync({
          entryPoints: [path.join(REPO_ROOT, "packages/ai-addon/src/agent/tools.ts")],
          bundle: true,
          platform: "node",
          format: "cjs",
          write: false,
        });
        const mod = { exports: {} };
        new Function("module", "exports", "require", bundled.outputFiles[0].text)(
          mod,
          mod.exports,
          req,
        );
        return mod.exports;
      })()
    : {};

  const anthropicPayloads = [];
  let streamCallCount = 0;
  let holdSecondStreamRes = null;
  let notifySecondStreamStarted = null;
  const secondStreamStarted = new Promise((resolve) => {
    notifySecondStreamStarted = resolve;
  });

  const server = http.createServer((incoming, outgoing) => {
    let body = "";
    incoming.on("data", (chunk) => {
      body += chunk.toString("utf8");
    });
    incoming.on("end", () => {
      const parsed = JSON.parse(body);

      if (incoming.url === "/v1/messages") {
        anthropicPayloads.push(parsed);
        outgoing.setHeader("content-type", "text/event-stream");
        outgoing.write(
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 0, content_block: { type: "thinking" } })}\n\n`,
        );
        outgoing.write(
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "thinking_delta", thinking: "Checking tables carefully." } })}\n\n`,
        );
        outgoing.write(
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "sig-xyz" } })}\n\n`,
        );
        outgoing.write(
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 0 })}\n\n`,
        );

        const hasResults = parsed.messages.some(
          (m) => m.role === "user" && Array.isArray(m.content) && m.content.some((b) => b.type === "tool_result"),
        );
        if (!hasResults) {
          outgoing.write(
            `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "tu-1", name: "list_tables" } })}\n\n`,
          );
          outgoing.write(
            `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: "{}" } })}\n\n`,
          );
          outgoing.write(
            `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 1 })}\n\n`,
          );
          outgoing.write(
            `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 2, content_block: { type: "tool_use", id: "tu-2", name: "get_progress_summary" } })}\n\n`,
          );
          outgoing.write(
            `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 2, delta: { type: "input_json_delta", partial_json: "{}" } })}\n\n`,
          );
          outgoing.write(
            `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 2 })}\n\n`,
          );
          outgoing.end();
          return;
        }

        outgoing.write(
          `event: content_block_start\ndata: ${JSON.stringify({ type: "content_block_start", index: 1, content_block: { type: "text" } })}\n\n`,
        );
        outgoing.write(
          `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Done via Claude stream." } })}\n\n`,
        );
        outgoing.write(
          `event: content_block_stop\ndata: ${JSON.stringify({ type: "content_block_stop", index: 1 })}\n\n`,
        );
        outgoing.end();
        return;
      }

      streamCallCount += 1;
      if (parsed.stream) {
        outgoing.setHeader("content-type", "text/event-stream");
        const lastUserMsg = [...parsed.messages].reverse().find((m) => m.role === "user");
        const lastUserText = String(lastUserMsg?.content ?? "");
        if (lastUserText.includes("Continue cleanly")) {
          outgoing.write(
            `data: ${JSON.stringify({ choices: [{ delta: { content: "and second half." } }] })}\n\n`,
          );
          outgoing.write("data: [DONE]\n\n");
          outgoing.end();
          return;
        }
        if (parsed.messages.length > 20 && lastUserText.includes("ABORT_ME")) {
          outgoing.write(
            `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Partial thought. ", content: "First half " } }] })}\n\n`,
          );
          holdSecondStreamRes = outgoing;
          notifySecondStreamStarted?.();
          return;
        }
        const toolResultsCount = parsed.messages.filter((m) => m.role === "tool").length;
        if (toolResultsCount < 7) {
          outgoing.write(
            `data: ${JSON.stringify({
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        index: 0,
                        id: `step-${toolResultsCount}`,
                        function: {
                          name: "describe_tables",
                          arguments: JSON.stringify({ names: [`tbl_${toolResultsCount}`] }),
                        },
                      },
                    ],
                  },
                },
              ],
            })}\n\n`,
          );
          outgoing.write("data: [DONE]\n\n");
          outgoing.end();
          return;
        }
        outgoing.write(
          `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "Analyzed all 7 tables.", content: "Unlimited loop finished." } }] })}\n\n`,
        );
        outgoing.write("data: [DONE]\n\n");
        outgoing.end();
        return;
      }

      outgoing.setHeader("content-type", "application/json");
      outgoing.end(JSON.stringify({ choices: [{ message: { content: "ok" } }] }));
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}/v1`;

  try {
    const manager = new AddonManager();
    await manager.initialize();
    const packPath = path.join(REPO_ROOT, "packages/ai-addon/build/com.logixzen.ai-assistant.lzxaddon");
    await manager.installFromFile(packPath);

    const longHistory = [];
    for (let i = 0; i < 16; i += 1) {
      longHistory.push({ role: "user", content: `Old msg ${i} ${"x".repeat(700)}` });
      longHistory.push({ role: "assistant", content: `Old reply ${i}` });
    }

    await manager.invoke(ADDON_ID, "config.set", {
      defaultModelId: "openai-stream",
      models: [
        { id: "openai-stream", name: "OpenAI Stream", model: "gpt-4.1", baseUrl },
        {
          id: "anthropic-stream",
          name: "Claude Stream",
          model: "claude-sonnet-4",
          baseUrl: `http://127.0.0.1:${addr.port}/v1/messages`,
        },
      ],
    });
    await manager.invoke(ADDON_ID, "key.set", { apiKey: "sk-test", modelId: "openai-stream" });
    await manager.invoke(ADDON_ID, "key.set", { apiKey: "ak-test", modelId: "anthropic-stream" });

    const tables = Array.from({ length: 8 }, (_, idx) => ({
      name: `tbl_${idx}`,
      columns: [{ name: "id", type: "INTEGER", primaryKey: true }],
      foreignKeys: [],
    }));
    let executedQuery = "";
    const richContext = {
      page: "editor",
      open: true,
      onClose: () => {},
      dialect: "sqlite",
      engineName: "SQLite",
      databaseName: "demo",
      getSchemaSummary: () => tables,
      getProgressSummary: () => ({ solved: 4, points: 80, streak: 2 }),
      runReadQuery: async (sql) => {
        executedQuery = sql;
        return { columns: ["cnt"], rows: [{ cnt: 10 }], rowCount: 1, executionTimeMs: 2 };
      },
    };

    const qRes = JSON.parse(
      (await executeClientTool("run_read_query", '{"sql":"SELECT COUNT(*) AS cnt FROM tbl_0;"}', richContext)).output,
    );
    assert.equal(qRes.rowCount, 1);
    assert.equal(executedQuery, "SELECT COUNT(*) AS cnt FROM tbl_0;");

    const expRes = JSON.parse(
      (await executeClientTool("explain_query", '{"sql":"SELECT * FROM tbl_0;"}', richContext)).output,
    );
    assert.equal(executedQuery, "EXPLAIN QUERY PLAN SELECT * FROM tbl_0");
    assert.equal(expRes.rowCount, 1);

    const sessionRes = await runAgentSession({
      userText: "Inspect all 7+ tables cleanly",
      history: longHistory,
      context: richContext,
      modelId: "openai-stream",
      streamId: "stream-unlimited",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      isCancelled: () => false,
    });
    assert.equal(sessionRes.status, "completed");
    assert.equal(sessionRes.toolSteps.length, 7);
    assert.equal(sessionRes.text, "Unlimited loop finished.");
    assert.ok(sessionRes.thinking.includes("Analyzed all 7 tables."));
    assert.ok(sessionRes.messages.length > 32);

    const abortedPromise = runAgentSession({
      userText: "ABORT_ME please",
      history: sessionRes.messages,
      context: richContext,
      modelId: "openai-stream",
      streamId: "stream-abort-1",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      isCancelled: () => false,
    });
    await secondStreamStarted;
    await new Promise((resolve) => setTimeout(resolve, 20));
    await manager.invoke(ADDON_ID, "chat.abort", { streamId: "stream-abort-1" });
    if (holdSecondStreamRes) holdSecondStreamRes.end();
    const abortedRes = await abortedPromise;
    assert.equal(abortedRes.status, "aborted");
    assert.equal(abortedRes.text, "First half ");
    assert.ok(abortedRes.thinking.includes("Partial thought."));

    const resumedRes = await runAgentSession({
      userText: "Continue cleanly",
      history: abortedRes.messages,
      context: richContext,
      modelId: "openai-stream",
      streamId: "stream-resume-1",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      isCancelled: () => false,
    });
    assert.equal(resumedRes.status, "completed");
    assert.equal(resumedRes.text, "and second half.");

    const claudeRes = await runAgentSession({
      userText: "Test multi tool grouping",
      history: [],
      context: richContext,
      modelId: "anthropic-stream",
      streamId: "stream-claude",
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      isCancelled: () => false,
    });
    assert.equal(claudeRes.status, "completed");
    assert.equal(claudeRes.text, "Done via Claude stream.");
    assert.ok(claudeRes.thinking.includes("Checking tables carefully."));
    assert.equal(anthropicPayloads.length, 2);
    const secondAnthropicUser = anthropicPayloads[1].messages[2];
    assert.equal(secondAnthropicUser.role, "user");
    assert.equal(secondAnthropicUser.content.length, 2);
    assert.equal(secondAnthropicUser.content[0].type, "tool_result");
    assert.equal(secondAnthropicUser.content[1].type, "tool_result");
    const firstAnthropicAssistant = anthropicPayloads[1].messages[1];
    assert.equal(firstAnthropicAssistant.content[0].type, "thinking");
    assert.equal(firstAnthropicAssistant.content[0].signature, "sig-xyz");

    const deepWithToolsRes = await runAgentSession({
      userText: "Inspect and verify tbl_0",
      history: [],
      context: richContext,
      modelId: "openai-stream",
      streamId: "stream-deep-tools",
      deepThinking: true,
      callMainTurn: (payload) => manager.invoke(ADDON_ID, "chat.turn", payload),
      isCancelled: () => false,
    });
    assert.equal(deepWithToolsRes.status, "completed");
    assert.ok(deepWithToolsRes.toolSteps.length > 0);
    assert.ok(Array.isArray(deepWithToolsRes.processSteps));
    assert.ok(
      deepWithToolsRes.processSteps.some((step) => step.kind === "observation"),
    );

    let directDeepTurns = 0;
    const directDeepRes = await runAgentSession({
      userText: "Explain window functions cleanly",
      history: [],
      context: richContext,
      modelId: "openai-stream",
      deepThinking: true,
      callMainTurn: async () => {
        directDeepTurns += 1;
        return {
          type: "final",
          thinking: "Planning clean window function explanation.",
          text: "Detailed round-1 explanation that must remain intact.",
        };
      },
      isCancelled: () => false,
    });
    assert.equal(directDeepTurns, 1);
    assert.equal(directDeepRes.status, "completed");
    assert.equal(
      directDeepRes.text,
      "Detailed round-1 explanation that must remain intact.",
    );

    await manager.invoke(ADDON_ID, "threads.set", {
      activeId: "t1",
      deepThinking: true,
      threads: [{ id: "t1", title: "Saved", updatedAt: 1, items: [], history: claudeRes.messages }],
    });
    const loadedThreads = await manager.invoke(ADDON_ID, "threads.get");
    assert.equal(loadedThreads.activeId, "t1");
    assert.equal(loadedThreads.deepThinking, true);
    assert.equal(loadedThreads.threads.length, 1);

    await manager.uninstall(ADDON_ID, true);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
