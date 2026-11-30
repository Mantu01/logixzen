import type {
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
  ChatTurnRequest,
  ChatTurnResponse,
  PrivacySettings,
} from "../shared/types";

export interface TableColumnSnapshot {
  name: string;
  type: string;
  primaryKey: boolean;
}

export interface ForeignKeySnapshot {
  from: string;
  table: string;
  to: string;
}

export interface TableSnapshot {
  name: string;
  columns: TableColumnSnapshot[];
  primaryKey?: string[];
  foreignKeys: ForeignKeySnapshot[];
}

export interface AssistantPageContext {
  page: "editor" | "schema" | "practice" | "notes";
  open: boolean;
  onClose: () => void;
  dialect: "sqlite" | "postgres" | "mysql" | "tsql";
  engineName: string;
  databaseName: string | null;
  getSchemaSummary: () => TableSnapshot[];
  getProgressSummary?: () => { solved: number; points: number; streak: number };
  selectedModelId?: string;
  hideModelPicker?: boolean;
  editor?: {
    fileName: string;
    sql: string;
    lastError: string | null;
    recentQueries: () => string[];
    onInsertSql: (sql: string) => void;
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
    onInsertSql?: (sql: string) => void;
  };
  notes?: {
    note: {
      id: string;
      title: string;
      category: string;
      tags: string[];
      content: string;
    } | null;
    activeCategory: string;
  };
}

const MAX_SQL_BYTES = 4096;
const MAX_ERROR_BYTES = 1024;
const MAX_NOTE_BYTES = 6144;
const MAX_TOOL_ITERATIONS = 4;

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n[truncated]`;
}

export const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    name: "get_active_context",
    description:
      "Read active page state (SQL, error, practice question, selected table, or active note summary).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "list_tables",
    description: "List tables in active database as name(colCount).",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "describe_tables",
    description: "Read column types, primary keys, and foreign keys for given table names.",
    parameters: {
      type: "object",
      properties: {
        names: {
          type: "array",
          description: "Table names to inspect.",
          items: { type: "string" },
        },
      },
      required: ["names"],
    },
  },
  {
    name: "get_active_note",
    description: "Read full body text of active note on Notes page.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
  {
    name: "get_recent_queries",
    description: "Read up to 5 recent SQL queries from Editor history.",
    parameters: {
      type: "object",
      properties: {
        limit: {
          type: "number",
          description: "Number of queries (1-5).",
        },
      },
    },
  },
  {
    name: "get_progress_summary",
    description: "Read solved count, points, and streak.",
    parameters: {
      type: "object",
      properties: {},
    },
  },
];

export function compactContextHeader(
  context: AssistantPageContext,
  privacy: PrivacySettings,
): string {
  return [
    `page=${context.page}`,
    `dialect=${context.dialect}`,
    `engine=${context.engineName}`,
    `db=${context.databaseName ?? "none"}`,
    `schema=${privacy.sendSchemaOnly ? "on" : "off"}`,
    `history=${privacy.sendHistory ? "on" : "off"}`,
    `progress=${privacy.sendProgress ? "on" : "off"}`,
  ].join(" ");
}

function encodeCompactTable(table: TableSnapshot): string {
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

export function executeClientTool(
  name: string,
  rawArgsJson: string,
  context: AssistantPageContext,
  privacy: PrivacySettings,
): { summaryLabel: string; output: string } {
  let args: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(rawArgsJson || "{}");
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      args = parsed as Record<string, unknown>;
    }
  } catch {}

  switch (name) {
    case "get_active_context": {
      if (context.page === "editor" && context.editor !== undefined) {
        return {
          summaryLabel: `read editor(${context.editor.fileName})`,
          output: JSON.stringify({
            page: "editor",
            fileName: context.editor.fileName,
            sql: clipText(context.editor.sql, MAX_SQL_BYTES),
            lastError:
              context.editor.lastError !== null
                ? clipText(context.editor.lastError, MAX_ERROR_BYTES)
                : null,
          }),
        };
      }
      if (context.page === "schema" && context.schema !== undefined) {
        return {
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
          summaryLabel: "read practice problem",
          output: JSON.stringify({
            page: "practice",
            title: q.title,
            type: q.type,
            difficulty: q.difficulty,
            description: clipText(q.description, MAX_SQL_BYTES),
            datasetId: q.datasetId,
            answer: clipText(context.practice.answer, MAX_SQL_BYTES),
            errorMessage:
              context.practice.errorMessage !== null
                ? clipText(context.practice.errorMessage, MAX_ERROR_BYTES)
                : null,
            hintsRevealed: context.practice.hintsRevealed,
            totalHints: q.hints.length,
            attemptCount: context.practice.attemptCount,
          }),
        };
      }
      if (context.page === "notes" && context.notes !== undefined) {
        const note = context.notes.note;
        return {
          summaryLabel: "read active note",
          output: JSON.stringify({
            page: "notes",
            activeCategory: context.notes.activeCategory,
            note:
              note !== null
                ? {
                    title: note.title,
                    category: note.category,
                    tags: note.tags,
                  }
                : null,
          }),
        };
      }
      return { summaryLabel: "read context", output: JSON.stringify({ page: context.page }) };
    }

    case "list_tables": {
      if (!privacy.sendSchemaOnly) {
        return {
          summaryLabel: "schema blocked by privacy",
          output: JSON.stringify({ disabled: "Schema context disabled in Settings." }),
        };
      }
      const tables = context.getSchemaSummary();
      return {
        summaryLabel: `list_tables(${tables.length})`,
        output: JSON.stringify(tables.map((t) => `${t.name}(${t.columns.length})`)),
      };
    }

    case "describe_tables": {
      if (!privacy.sendSchemaOnly) {
        return {
          summaryLabel: "schema blocked by privacy",
          output: JSON.stringify({ disabled: "Schema context disabled in Settings." }),
        };
      }
      const requested = Array.isArray(args.names)
        ? args.names.filter((v): v is string => typeof v === "string")
        : [];
      const wanted = new Set(requested.map((n) => n.toLowerCase()));
      const all = context.getSchemaSummary();
      const matched =
        wanted.size > 0
          ? all.filter((t) => wanted.has(t.name.toLowerCase()))
          : all.slice(0, 6);
      const capped = matched.slice(0, 12);
      return {
        summaryLabel: `describe_tables(${capped.length})`,
        output: capped.map(encodeCompactTable).join("\n") || "No matching tables found.",
      };
    }

    case "get_active_note": {
      const note = context.notes?.note ?? null;
      if (note === null) {
        return { summaryLabel: "no active note", output: "No note selected." };
      }
      return {
        summaryLabel: `read note(${note.title})`,
        output: JSON.stringify({
          title: note.title,
          category: note.category,
          tags: note.tags,
          content: clipText(note.content, MAX_NOTE_BYTES),
        }),
      };
    }

    case "get_recent_queries": {
      if (!privacy.sendHistory) {
        return {
          summaryLabel: "history blocked by privacy",
          output: JSON.stringify({ disabled: "Query history disabled in Settings." }),
        };
      }
      const limit =
        typeof args.limit === "number"
          ? Math.max(1, Math.min(5, Math.floor(args.limit)))
          : 5;
      const queries = context.editor?.recentQueries().slice(0, limit) ?? [];
      return {
        summaryLabel: `recent_queries(${queries.length})`,
        output: JSON.stringify(queries.map((q) => clipText(q, 512))),
      };
    }

    case "get_progress_summary": {
      if (!privacy.sendProgress) {
        return {
          summaryLabel: "progress blocked by privacy",
          output: JSON.stringify({ disabled: "Progress summary disabled in Settings." }),
        };
      }
      const summary = context.getProgressSummary?.() ?? {
        solved: 0,
        points: 0,
        streak: 0,
      };
      return {
        summaryLabel: "read progress",
        output: JSON.stringify(summary),
      };
    }

    default:
      return {
        summaryLabel: `unknown tool(${name})`,
        output: JSON.stringify({ error: `Unknown tool "${name}".` }),
      };
  }
}

function buildFallbackUserContext(
  context: AssistantPageContext,
  privacy: PrivacySettings,
): string {
  const ctx = executeClientTool("get_active_context", "{}", context, privacy);
  const parts = [`Active state: ${ctx.output}`];
  if (privacy.sendSchemaOnly) {
    const tables = executeClientTool("list_tables", "{}", context, privacy);
    parts.push(`Tables: ${tables.output}`);
  }
  return parts.join("\n");
}

export async function runAgentTurn(params: {
  userText: string;
  history: AgentMessage[];
  context: AssistantPageContext;
  privacy: PrivacySettings;
  modelId?: string;
  callMainTurn: (req: ChatTurnRequest) => Promise<ChatTurnResponse>;
  onToolBadge: (label: string) => void;
  isCancelled: () => boolean;
}): Promise<string> {
  const {
    userText,
    history,
    context,
    privacy,
    modelId,
    callMainTurn,
    onToolBadge,
    isCancelled,
  } = params;

  const header = compactContextHeader(context, privacy);
  const working: AgentMessage[] = [
    ...history.slice(-6),
    { role: "user", content: userText },
  ];
  const seenSignatures = new Set<string>();
  let useTools = true;

  for (let step = 0; step <= MAX_TOOL_ITERATIONS; step += 1) {
    if (isCancelled()) {
      throw new Error("Cancelled");
    }

    const response = await callMainTurn({
      contextHeader: header,
      messages: working,
      tools: useTools ? AGENT_TOOL_DEFINITIONS : [],
      useTools,
      modelId,
    });

    if (isCancelled()) {
      throw new Error("Cancelled");
    }

    if (response.type === "tools_unsupported") {
      useTools = false;
      onToolBadge("compact fallback");
      const fallbackBundle = buildFallbackUserContext(context, privacy);
      working[working.length - 1] = {
        role: "user",
        content: `${fallbackBundle}\n\nRequest: ${userText}`,
      };
      const fallbackResponse = await callMainTurn({
        contextHeader: header,
        messages: working,
        tools: [],
        useTools: false,
        modelId,
      });
      if (fallbackResponse.type === "final") {
        return fallbackResponse.text;
      }
      throw new Error("Provider rejected assistant request.");
    }

    if (response.type === "final") {
      return response.text;
    }

    const toolCalls: AgentToolCall[] = response.calls;
    working.push({
      role: "assistant",
      content: response.text,
      toolCalls,
    });

    if (step === MAX_TOOL_ITERATIONS) {
      useTools = false;
      working.push({
        role: "user",
        content: "Summarize your final answer now using collected context.",
      });
      continue;
    }

    for (const call of toolCalls) {
      const signature = `${call.name}:${call.argumentsJson}`;
      if (seenSignatures.has(signature)) {
        working.push({
          role: "tool",
          toolCallId: call.id,
          toolName: call.name,
          content: "Duplicate tool call skipped; reuse earlier output.",
        });
        continue;
      }
      seenSignatures.add(signature);
      const { summaryLabel, output } = executeClientTool(
        call.name,
        call.argumentsJson,
        context,
        privacy,
      );
      onToolBadge(summaryLabel);
      working.push({
        role: "tool",
        toolCallId: call.id,
        toolName: call.name,
        content: output,
      });
    }
  }

  return "Unable to finish within tool step limit.";
}
