import assert from "node:assert/strict";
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
const DIST_ELECTRON = path.join(REPO_ROOT, "apps/desktop/dist-electron");
const { AddonManager } = req(path.join(DIST_ELECTRON, "electron/addons/manager.js"));
const { ADDON_ID } = { ADDON_ID: "com.logixzen.ai-assistant" };

test.after(() => {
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
  assert.ok(installedRenderer.includes("__LOGIXZEN_ADDON_HOST__"));
  assert.ok(!installedRenderer.includes("react-dom/client"));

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
    assert.ok(provReq.body.messages[0].content.includes("LogixZen SQL Assistant."));

    await manager.uninstall(ADDON_ID, true);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});
