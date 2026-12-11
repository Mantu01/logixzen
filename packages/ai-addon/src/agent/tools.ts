import type {
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
  AiProcessStep,
  ChatTurnRequest,
  ChatTurnResponse,
} from "../shared/types";

interface TableColumnSnapshot {
  name: string;
  type: string;
  primaryKey: boolean;
}

interface ForeignKeySnapshot {
  from: string;
  table: string;
  to: string;
}

interface TableSnapshot {
  name: string;
  columns: TableColumnSnapshot[];
  primaryKey?: string[];
  foreignKeys: ForeignKeySnapshot[];
}

export interface AssistantNoteEntry {
  id: string;
  title: string;
  category: string;
  content: string;
}

export interface AssistantModelOption {
  id: string;
  name: string;
  providerName?: string;
  isDefault?: boolean;
}

export interface AssistantReadQueryResult {
  columns: string[];
  rows: Record<string, unknown>[];
  rowCount: number;
  executionTimeMs: number;
}

export interface AssistantPageContext {
  page: "editor" | "schema" | "practice" | "notes";
  open: boolean;
  onClose: () => void;
  dialect: "sqlite" | "postgres" | "mysql" | "tsql";
  engineName: string;
  databaseName: string | null;
  selectedModelId?: string;
  models?: AssistantModelOption[];
  onSelectModel?: (modelId: string) => void;
  onOpenSettings?: () => void;
  applySql?: (sql: string, mode?: "replace" | "insert" | "new-tab") => void;
  runSqlInWorkspace?: (sql: string) => void;
  getSchemaSummary: () => TableSnapshot[];
  getProgressSummary?: () => {
    solved: number;
    points: number;
    streak: number;
    revealedUnsolved?: number;
    netPoints?: number;
  };
  sampleTableRows?: (
    table: string,
    limit: number,
  ) => Promise<{ columns: string[]; rows: Record<string, unknown>[] }>;
  runReadQuery?: (sql: string) => Promise<AssistantReadQueryResult>;
  listNotes?: () => AssistantNoteEntry[];
  editor?: {
    fileName: string;
    sql: string;
    lastError: string | null;
    recentQueries: () => string[];
  };
  schema?: {
    selectedTable: string | null;
    viewMode: "diagram" | "tables";
  };
  practice?: {
    question: {
      id: string;
      topicId: string;
      title: string;
      type: string;
      difficulty: string;
      description: string;
      datasetId: string;
      hints: string[];
      points: number;
    };
    answer: string;
    errorMessage: string | null;
    hintsRevealed: number;
    attemptCount: number;
  };
  notes?: {
    note: AssistantNoteEntry | null;
    activeCategory: string;
  };
}

export interface AgentToolStep {
  id: string;
  name: string;
  label: string;
  output: string;
  status: "running" | "done" | "error";
}

export interface AgentTurnSessionResult {
  status: "completed" | "aborted";
  text: string;
  thinking: string;
  thinkingSignature?: string;
  truncated?: boolean;
  toolSteps: AgentToolStep[];
  processSteps: AiProcessStep[];
  messages: AgentMessage[];
}

const MAX_AGENT_ROUNDS = 20;
const MAX_TOOL_ROWS = 50;
const MAX_TOOL_OUTPUT_CHARS = 16000;

function serializeToolOutput(payload: unknown): string {
  const json = JSON.stringify(payload);
  if (json.length <= MAX_TOOL_OUTPUT_CHARS) return json;
  return JSON.stringify({
    truncated: true,
    preview: json.slice(0, MAX_TOOL_OUTPUT_CHARS),
  });
}

const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    name: "get_active_context",
    description: "Read full active editor SQL/error, practice problem/attempt, schema selection, or active note.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_tables",
    description: "List active database tables and their column counts.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "describe_tables",
    description: "Read full column types, primary keys, and foreign keys for specified tables or all tables.",
    parameters: {
      type: "object",
      properties: {
        names: {
          type: "array",
          description: "Optional table names (omit to describe all tables)",
          items: { type: "string" },
        },
      },
    },
  },
  {
    name: "sample_rows",
    description: "Read sample rows from a table (read-only).",
    parameters: {
      type: "object",
      properties: {
        table: { type: "string", description: "Exact table name" },
        limit: { type: "number", description: "Row count (default 10)" },
      },
      required: ["table"],
    },
  },
  {
    name: "run_read_query",
    description: "Run a read-only SELECT, WITH, PRAGMA, SHOW, or EXPLAIN SQL query against the active database.",
    parameters: {
      type: "object",
      properties: {
        sql: { type: "string", description: "Read-only SQL query to run" },
      },
      required: ["sql"],
    },
  },
  {
    name: "explain_query",
    description: "Inspect the query execution plan for a read-only SQL query in the active dialect.",
    parameters: {
      type: "object",
      properties: {
        sql: { type: "string", description: "SQL statement to explain" },
      },
      required: ["sql"],
    },
  },
  {
    name: "search_notes",
    description: "Search notes by keyword/category, or read full note content by noteId.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search keyword" },
        category: { type: "string", description: "Category filter" },
        noteId: { type: "string", description: "Specific note ID to read" },
      },
    },
  },
  {
    name: "get_active_note",
    description: "Read full active note content on Notes page.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_recent_queries",
    description: "Read recent SQL queries from Editor.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Optional maximum number of recent queries" },
      },
    },
  },
  {
    name: "get_progress_summary",
    description: "Read solved count, points, and streak.",
    parameters: { type: "object", properties: {} },
  },
];

function compactContextHeader(context: AssistantPageContext): string {
  return [
    `page=${context.page}`,
    `dialect=${context.dialect}`,
    `engine=${context.engineName}`,
    `db=${context.databaseName ?? "none"}`,
  ].join(" ");
}

function encodeTable(table: TableSnapshot): string {
  const fkMap = new Map<string, string>();
  for (const fk of table.foreignKeys) {
    fkMap.set(fk.from, `${fk.table}.${fk.to}`);
  }
  const cols = table.columns
    .map((col) => {
      const pk = col.primaryKey ? " PK" : "";
      const ref = fkMap.get(col.name);
      const fk = ref ? ` -> ${ref}` : "";
      return `${col.name} ${col.type}${pk}${fk}`;
    })
    .join(", ");
  return `${table.name}: ${cols}`;
}

function formatExplainSql(sql: string, dialect: AssistantPageContext["dialect"]): string {
  const cleaned = sql.trim().replace(/;+\s*$/, "");
  if (dialect === "sqlite") return `EXPLAIN QUERY PLAN ${cleaned}`;
  if (dialect === "postgres" || dialect === "mysql") return `EXPLAIN ${cleaned}`;
  return cleaned;
}

export async function executeClientTool(
  name: string,
  rawArgsJson: string,
  context: AssistantPageContext,
): Promise<{ summaryLabel: string; output: string; ok: boolean }> {
  let args: Record<string, unknown> = {};
  if (rawArgsJson.trim()) {
    try {
      const parsed: unknown = JSON.parse(rawArgsJson);
      if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
        args = parsed as Record<string, unknown>;
      } else {
        return {
          ok: false,
          summaryLabel: `${name}(invalid args)`,
          output: JSON.stringify({ error: "Tool arguments must be a JSON object." }),
        };
      }
    } catch {
      return {
        ok: false,
        summaryLabel: `${name}(bad json)`,
        output: JSON.stringify({ error: "Malformed JSON arguments in tool call." }),
      };
    }
  }

  switch (name) {
    case "get_active_context": {
      if (context.page === "editor" && context.editor !== undefined) {
        return {
          ok: true,
          summaryLabel: `read editor(${context.editor.fileName})`,
          output: JSON.stringify({
            page: "editor",
            fileName: context.editor.fileName,
            sql: context.editor.sql,
            lastError: context.editor.lastError,
          }),
        };
      }
      if (context.page === "schema" && context.schema !== undefined) {
        return {
          ok: true,
          summaryLabel: "read schema view",
          output: JSON.stringify({
            page: "schema",
            selectedTable: context.schema.selectedTable,
            viewMode: context.schema.viewMode,
          }),
        };
      }
      if (context.page === "practice" && context.practice !== undefined) {
        const q = context.practice.question;
        return {
          ok: true,
          summaryLabel: "read practice problem",
          output: JSON.stringify({
            page: "practice",
            title: q.title,
            type: q.type,
            difficulty: q.difficulty,
            description:
              typeof q.description === "string"
                ? q.description
                : JSON.stringify(q.description),
            datasetId: q.datasetId,
            answer: context.practice.answer,
            errorMessage: context.practice.errorMessage,
            hintsRevealed: context.practice.hintsRevealed,
            totalHints: q.hints.length,
            attemptCount: context.practice.attemptCount,
          }),
        };
      }
      if (context.page === "notes" && context.notes !== undefined) {
        const note = context.notes.note;
        return {
          ok: true,
          summaryLabel: "read active note",
          output: JSON.stringify({
            page: "notes",
            activeCategory: context.notes.activeCategory,
            note:
              note !== null
                ? {
                    id: note.id,
                    title: note.title,
                    category: note.category,
                    content: note.content,
                  }
                : null,
          }),
        };
      }
      return {
        ok: true,
        summaryLabel: "read context",
        output: JSON.stringify({ page: context.page }),
      };
    }

    case "list_tables": {
      const tables = context.getSchemaSummary();
      return {
        ok: true,
        summaryLabel: `list_tables(${tables.length})`,
        output: JSON.stringify(tables.map((t) => `${t.name}(${t.columns.length})`)),
      };
    }

    case "describe_tables": {
      const requested = Array.isArray(args.names)
        ? args.names.filter((v): v is string => typeof v === "string")
        : [];
      const wanted = new Set(requested.map((n) => n.toLowerCase()));
      const all = context.getSchemaSummary();
      const matched =
        wanted.size > 0
          ? all.filter((t) => wanted.has(t.name.toLowerCase()))
          : all;
      return {
        ok: true,
        summaryLabel: `describe_tables(${matched.length})`,
        output: matched.map(encodeTable).join("\n") || "No matching tables found.",
      };
    }

    case "sample_rows": {
      const rawTable = typeof args.table === "string" ? args.table.trim() : "";
      const limit =
        typeof args.limit === "number" && Number.isFinite(args.limit) && args.limit >= 1
          ? Math.floor(args.limit)
          : 10;
      const schemaTables = context.getSchemaSummary();
      const tableMatch = schemaTables.find(
        (t) => t.name.toLowerCase() === rawTable.toLowerCase(),
      );
      if (!tableMatch) {
        return {
          ok: false,
          summaryLabel: "sample_rows(missing)",
          output: JSON.stringify({
            error: `Table "${rawTable}" not found in active database.`,
          }),
        };
      }
      if (!context.sampleTableRows) {
        return {
          ok: false,
          summaryLabel: "sample_rows(unavailable)",
          output: JSON.stringify({
            error: "Row sampling is unavailable in the current view.",
          }),
        };
      }
      try {
        const res = await context.sampleTableRows(
          tableMatch.name,
          Math.min(limit, MAX_TOOL_ROWS),
        );
        return {
          ok: true,
          summaryLabel: `sample_rows(${tableMatch.name}:${res.rows.length})`,
          output: serializeToolOutput({
            table: tableMatch.name,
            columns: res.columns,
            rows: res.rows.slice(0, MAX_TOOL_ROWS),
          }),
        };
      } catch (error) {
        return {
          ok: false,
          summaryLabel: "sample_rows(error)",
          output: JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          }),
        };
      }
    }

    case "run_read_query": {
      const sql = typeof args.sql === "string" ? args.sql.trim() : "";
      if (!sql) {
        return {
          ok: false,
          summaryLabel: "run_read_query(empty)",
          output: JSON.stringify({ error: "SQL query is empty." }),
        };
      }
      if (!context.runReadQuery) {
        return {
          ok: false,
          summaryLabel: "run_read_query(unavailable)",
          output: JSON.stringify({
            error: "Read-only query execution is unavailable without a connected engine.",
          }),
        };
      }
      try {
        const res = await context.runReadQuery(sql);
        const clipped = res.rows.length > MAX_TOOL_ROWS;
        return {
          ok: true,
          summaryLabel: `run_read_query(${res.rowCount} rows · ${res.executionTimeMs}ms)`,
          output: serializeToolOutput({
            columns: res.columns,
            rows: clipped ? res.rows.slice(0, MAX_TOOL_ROWS) : res.rows,
            rowCount: res.rowCount,
            executionTimeMs: res.executionTimeMs,
            ...(clipped ? { truncated: true, shownRows: MAX_TOOL_ROWS } : {}),
          }),
        };
      } catch (error) {
        return {
          ok: false,
          summaryLabel: "run_read_query(error)",
          output: JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          }),
        };
      }
    }

    case "explain_query": {
      const sql = typeof args.sql === "string" ? args.sql.trim() : "";
      if (!sql) {
        return {
          ok: false,
          summaryLabel: "explain_query(empty)",
          output: JSON.stringify({ error: "SQL query is empty." }),
        };
      }
      if (!context.runReadQuery) {
        return {
          ok: false,
          summaryLabel: "explain_query(unavailable)",
          output: JSON.stringify({
            error: "Query plan inspection requires an active SQL engine.",
          }),
        };
      }
      if (context.dialect === "tsql") {
        return {
          ok: false,
          summaryLabel: "explain_query(tsql)",
          output: JSON.stringify({
            error: "SQL Server LocalDB does not allow EXPLAIN via single-statement read runner; analyze the SQL statically or run SELECT via run_read_query.",
          }),
        };
      }
      try {
        const res = await context.runReadQuery(formatExplainSql(sql, context.dialect));
        return {
          ok: true,
          summaryLabel: `explain_query(${res.rowCount} steps)`,
          output: serializeToolOutput(res),
        };
      } catch (error) {
        return {
          ok: false,
          summaryLabel: "explain_query(error)",
          output: JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          }),
        };
      }
    }

    case "search_notes": {
      const all =
        context.listNotes?.() ?? (context.notes?.note ? [context.notes.note] : []);
      const noteId = typeof args.noteId === "string" ? args.noteId.trim() : "";
      if (noteId) {
        const found = all.find((n) => n.id === noteId);
        if (!found) {
          return { ok: true, summaryLabel: "search_notes(0)", output: "Note not found." };
        }
        return {
          ok: true,
          summaryLabel: `read note(${found.title})`,
          output: JSON.stringify({
            id: found.id,
            title: found.title,
            category: found.category,
            content: found.content,
          }),
        };
      }
      const cat = typeof args.category === "string" ? args.category.trim().toLowerCase() : "";
      const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
      const matches = all
        .filter((n) => (cat ? n.category.toLowerCase().includes(cat) : true))
        .filter((n) =>
          query
            ? n.title.toLowerCase().includes(query) ||
              n.category.toLowerCase().includes(query) ||
              n.content.toLowerCase().includes(query)
            : true,
        )
        .map((n) => ({
          id: n.id,
          title: n.title,
          category: n.category,
          content: n.content,
        }));
      return {
        ok: true,
        summaryLabel: `search_notes(${matches.length})`,
        output: serializeToolOutput(matches),
      };
    }

    case "get_active_note": {
      const note = context.notes?.note ?? null;
      if (note === null) {
        return { ok: true, summaryLabel: "no active note", output: "No note selected." };
      }
      return {
        ok: true,
        summaryLabel: `read note(${note.title})`,
        output: JSON.stringify({
          id: note.id,
          title: note.title,
          category: note.category,
          content: note.content,
        }),
      };
    }

    case "get_recent_queries": {
      const allQueries = context.editor?.recentQueries() ?? [];
      const limit =
        typeof args.limit === "number" && Number.isFinite(args.limit) && args.limit >= 1
          ? Math.floor(args.limit)
          : allQueries.length;
      const queries = allQueries.slice(0, limit);
      return {
        ok: true,
        summaryLabel: `recent_queries(${queries.length})`,
        output: JSON.stringify(queries),
      };
    }

    case "get_progress_summary": {
      const summary = context.getProgressSummary?.() ?? {
        solved: 0,
        points: 0,
        streak: 0,
      };
      return {
        ok: true,
        summaryLabel: "read progress",
        output: JSON.stringify(summary),
      };
    }

    default:
      return {
        ok: false,
        summaryLabel: `unknown tool(${name})`,
        output: JSON.stringify({ error: `Unknown tool "${name}".` }),
      };
  }
}

async function buildFallbackUserContext(
  context: AssistantPageContext,
): Promise<string> {
  const ctx = await executeClientTool("get_active_context", "{}", context);
  const tables = await executeClientTool("describe_tables", "{}", context);
  return [`Active state: ${ctx.output}`, `Schema:\n${tables.output}`].join("\n\n");
}

function sanitizeHistoryMessages(messages: AgentMessage[]): AgentMessage[] {
  const result: AgentMessage[] = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!;
    if (msg.role === "assistant" && msg.toolCalls && msg.toolCalls.length > 0) {
      const respondedIds = new Set<string>();
      for (let j = i + 1; j < messages.length; j += 1) {
        const next = messages[j]!;
        if (next.role !== "tool") break;
        if (next.toolCallId) respondedIds.add(next.toolCallId);
      }
      result.push(msg);
      for (const call of msg.toolCalls) {
        if (!respondedIds.has(call.id)) {
          result.push({
            role: "tool",
            toolCallId: call.id,
            toolName: call.name,
            content: JSON.stringify({
              interrupted: true,
              message: "Execution paused before completion.",
            }),
          });
        }
      }
      continue;
    }
    result.push(msg);
  }
  return result;
}

function formatToolInput(rawArgsJson: string): string | undefined {
  const trimmed = rawArgsJson.trim();
  if (!trimmed || trimmed === "{}") return undefined;
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2);
  } catch {
    return trimmed;
  }
}

export async function runAgentSession(params: {
  userText: string;
  history: AgentMessage[];
  context: AssistantPageContext;
  modelId: string;
  streamId?: string;
  deepThinking?: boolean;
  callMainTurn: (request: ChatTurnRequest) => Promise<ChatTurnResponse>;
  onRoundStart?: (round: number) => void;
  onToolBadge?: (label: string) => void;
  onToolStep?: (step: AgentToolStep) => void;
  onProcessStep?: (steps: AiProcessStep[]) => void;
  isCancelled: () => boolean;
}): Promise<AgentTurnSessionResult> {
  const {
    userText,
    history,
    context,
    modelId,
    streamId,
    deepThinking = false,
    callMainTurn,
    onRoundStart,
    onToolBadge,
    onToolStep,
    onProcessStep,
    isCancelled,
  } = params;
  const header = compactContextHeader(context);
  const baseHistory = sanitizeHistoryMessages(history);
  const working: AgentMessage[] = [
    ...baseHistory,
    { role: "user", content: userText },
  ];
  const seenOutputs = new Map<string, string>();
  const toolSteps: AgentToolStep[] = [];
  const processSteps: AiProcessStep[] = [];
  let accumulatedThinking = "";
  let latestThinkingSignature: string | undefined;
  let accumulatedText = "";
  let useTools = true;
  let turnRound = 0;

  const pushProcessStep = (step: AiProcessStep): void => {
    const idx = processSteps.findIndex((item) => item.id === step.id);
    if (idx >= 0) processSteps[idx] = step;
    else processSteps.push(step);
    onProcessStep?.([...processSteps]);
  };

  const mergeThought = (
    nextThinking?: string,
    nextSignature?: string,
  ): void => {
    if (nextThinking) {
      accumulatedThinking = accumulatedThinking
        ? `${accumulatedThinking}\n\n${nextThinking}`
        : nextThinking;
      pushProcessStep({
        id: `thought-${turnRound}`,
        kind: "thinking",
        title: turnRound <= 1 ? "Reasoning" : `Reasoning (step ${turnRound})`,
        status: "done",
        detail: nextThinking,
      });
    }
    if (nextSignature) {
      latestThinkingSignature = nextSignature;
    }
  };

  while (true) {
    if (turnRound >= MAX_AGENT_ROUNDS) {
      return {
        status: "aborted",
        text:
          accumulatedText ||
          "Stopped after reaching the maximum tool execution steps.",
        thinking: accumulatedThinking,
        thinkingSignature: latestThinkingSignature,
        truncated: true,
        toolSteps,
        processSteps,
        messages: sanitizeHistoryMessages(working),
      };
    }
    turnRound += 1;
    onRoundStart?.(turnRound);
    if (isCancelled()) {
      return {
        status: "aborted",
        text: accumulatedText,
        thinking: accumulatedThinking,
        thinkingSignature: latestThinkingSignature,
        toolSteps,
        processSteps,
        messages: sanitizeHistoryMessages(working),
      };
    }

    const response = await callMainTurn({
      contextHeader: header,
      messages: sanitizeHistoryMessages(working),
      tools: useTools ? AGENT_TOOL_DEFINITIONS : [],
      useTools,
      deepThinking,
      modelId,
      ...(streamId ? { streamId } : {}),
    });

    if (response.type === "aborted") {
      mergeThought(response.thinking, response.thinkingSignature);
      if (response.text) {
        accumulatedText = accumulatedText
          ? `${accumulatedText}${response.text}`
          : response.text;
      }
      if (response.text || response.thinking) {
        working.push({
          role: "assistant",
          content: response.text,
          ...(response.thinking ? { thinking: response.thinking } : {}),
          ...(response.thinkingSignature
            ? { thinkingSignature: response.thinkingSignature }
            : {}),
        });
      }
      return {
        status: "aborted",
        text: accumulatedText,
        thinking: accumulatedThinking,
        thinkingSignature: latestThinkingSignature,
        toolSteps,
        processSteps,
        messages: sanitizeHistoryMessages(working),
      };
    }

    if (response.type === "tools_unsupported") {
      useTools = false;
      onToolBadge?.("compact fallback");
      const fallbackBundle = await buildFallbackUserContext(context);
      working[working.length - 1] = {
        role: "user",
        content: `${fallbackBundle}\n\nRequest: ${userText}`,
      };
      const fallbackResponse = await callMainTurn({
        contextHeader: header,
        messages: sanitizeHistoryMessages(working),
        tools: [],
        useTools: false,
        deepThinking,
        modelId,
        ...(streamId ? { streamId } : {}),
      });
      if (fallbackResponse.type === "aborted") {
        mergeThought(fallbackResponse.thinking, fallbackResponse.thinkingSignature);
        if (fallbackResponse.text) {
          accumulatedText = fallbackResponse.text;
        }
        if (fallbackResponse.text || fallbackResponse.thinking) {
          working.push({
            role: "assistant",
            content: fallbackResponse.text,
            ...(fallbackResponse.thinking
              ? { thinking: fallbackResponse.thinking }
              : {}),
            ...(fallbackResponse.thinkingSignature
              ? { thinkingSignature: fallbackResponse.thinkingSignature }
              : {}),
          });
        }
        return {
          status: "aborted",
          text: accumulatedText,
          thinking: accumulatedThinking,
          thinkingSignature: latestThinkingSignature,
          toolSteps,
          processSteps,
          messages: sanitizeHistoryMessages(working),
        };
      }
      if (fallbackResponse.type === "final") {
        mergeThought(fallbackResponse.thinking, fallbackResponse.thinkingSignature);
        accumulatedText = fallbackResponse.text;
        working.push({
          role: "assistant",
          content: fallbackResponse.text,
          ...(fallbackResponse.thinking
            ? { thinking: fallbackResponse.thinking }
            : {}),
          ...(fallbackResponse.thinkingSignature
            ? { thinkingSignature: fallbackResponse.thinkingSignature }
            : {}),
        });
        return {
          status: "completed",
          text: accumulatedText,
          thinking: accumulatedThinking,
          thinkingSignature: latestThinkingSignature,
          ...(fallbackResponse.truncated ? { truncated: true } : {}),
          toolSteps,
          processSteps,
          messages: sanitizeHistoryMessages(working),
        };
      }
      throw new Error("Provider rejected assistant request.");
    }

    if (response.type === "final") {
      mergeThought(response.thinking, response.thinkingSignature);

      if (deepThinking && toolSteps.length > 0) {
        pushProcessStep({
          id: `verify-summary-${turnRound}`,
          kind: "observation",
          title: `Verified across ${toolSteps.length} tool check${toolSteps.length === 1 ? "" : "s"}`,
          status: "done",
          detail: "Completed tool-grounded verification before finalizing output.",
        });
      }

      accumulatedText = accumulatedText
        ? `${accumulatedText}\n\n${response.text}`
        : response.text;
      working.push({
        role: "assistant",
        content: response.text,
        ...(response.thinking ? { thinking: response.thinking } : {}),
        ...(response.thinkingSignature
          ? { thinkingSignature: response.thinkingSignature }
          : {}),
      });
      return {
        status: "completed",
        text: accumulatedText,
        thinking: accumulatedThinking,
        thinkingSignature: latestThinkingSignature,
        ...(response.truncated ? { truncated: true } : {}),
        toolSteps,
        processSteps,
        messages: sanitizeHistoryMessages(working),
      };
    }

    mergeThought(response.thinking, response.thinkingSignature);
    if (response.text) {
      accumulatedText = accumulatedText
        ? `${accumulatedText}\n\n${response.text}`
        : response.text;
    }
    const toolCalls: AgentToolCall[] = response.calls;
    working.push({
      role: "assistant",
      content: response.text,
      ...(response.thinking ? { thinking: response.thinking } : {}),
      ...(response.thinkingSignature
        ? { thinkingSignature: response.thinkingSignature }
        : {}),
      toolCalls,
    });

    for (const call of toolCalls) {
      if (isCancelled()) {
        return {
          status: "aborted",
          text: accumulatedText,
          thinking: accumulatedThinking,
          thinkingSignature: latestThinkingSignature,
          toolSteps,
          processSteps,
          messages: sanitizeHistoryMessages(working),
        };
      }
      const signature = `${call.name}:${call.argumentsJson}`;
      if (seenOutputs.has(signature)) {
        const cached = seenOutputs.get(signature)!;
        working.push({
          role: "tool",
          toolCallId: call.id,
          toolName: call.name,
          content: cached,
        });
        continue;
      }

      const formattedInput = formatToolInput(call.argumentsJson);
      const runningStep: AgentToolStep = {
        id: call.id,
        name: call.name,
        label: call.name,
        output: "",
        status: "running",
      };
      onToolStep?.(runningStep);
      pushProcessStep({
        id: call.id,
        kind: "tool",
        title: call.name,
        status: "running",
        ...(formattedInput ? { input: formattedInput } : {}),
      });

      const { summaryLabel, output, ok } = await executeClientTool(
        call.name,
        call.argumentsJson,
        context,
      );
      seenOutputs.set(signature, output);

      const doneStep: AgentToolStep = {
        id: call.id,
        name: call.name,
        label: summaryLabel,
        output,
        status: ok ? "done" : "error",
      };
      toolSteps.push(doneStep);
      onToolStep?.(doneStep);
      onToolBadge?.(summaryLabel);
      pushProcessStep({
        id: call.id,
        kind: "tool",
        title: summaryLabel,
        status: ok ? "done" : "error",
        ...(formattedInput ? { input: formattedInput } : {}),
        output,
      });

      working.push({
        role: "tool",
        toolCallId: call.id,
        toolName: call.name,
        content: output,
      });
    }
  }
}

export async function runAgentTurn(params: {
  userText: string;
  history: AgentMessage[];
  context: AssistantPageContext;
  modelId: string;
  callMainTurn: (request: ChatTurnRequest) => Promise<ChatTurnResponse>;
  onToolBadge: (label: string) => void;
  isCancelled: () => boolean;
}): Promise<string> {
  const result = await runAgentSession(params);
  if (result.status === "aborted" && !result.text) {
    throw new Error("Cancelled");
  }
  return result.text;
}
