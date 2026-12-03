import type {
  AgentMessage,
  AgentToolCall,
  AgentToolDefinition,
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

export interface AssistantPageContext {
  page: "editor" | "schema" | "practice" | "notes";
  open: boolean;
  onClose: () => void;
  dialect: "sqlite" | "postgres" | "mysql" | "tsql";
  engineName: string;
  databaseName: string | null;
  selectedModelId?: string;
  getSchemaSummary: () => TableSnapshot[];
  getProgressSummary?: () => { solved: number; points: number; streak: number };
  sampleTableRows?: (
    table: string,
    limit: number,
  ) => Promise<{ columns: string[]; rows: Record<string, unknown>[] }>;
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

const MAX_SQL_BYTES = 3072;
const MAX_ERROR_BYTES = 768;
const MAX_NOTE_BYTES = 4096;
const MAX_CELL_CHARS = 120;
const MAX_TOOL_ITERATIONS = 4;

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}\n[truncated]`;
}

function compactCell(value: unknown): unknown {
  if (typeof value === "string" && value.length > MAX_CELL_CHARS) {
    return `${value.slice(0, MAX_CELL_CHARS)}…`;
  }
  return value;
}

const AGENT_TOOL_DEFINITIONS: AgentToolDefinition[] = [
  {
    name: "get_active_context",
    description: "Read active editor SQL/error, practice question/attempt, schema selection, or active note.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "list_tables",
    description: "List active DB tables as name(colCount).",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "describe_tables",
    description: "Read column types, PKs, and FKs for specified tables.",
    parameters: {
      type: "object",
      properties: {
        names: {
          type: "array",
          description: "Table names",
          items: { type: "string" },
        },
      },
      required: ["names"],
    },
  },
  {
    name: "sample_rows",
    description: "Read up to 5 sample rows from a single table (read-only).",
    parameters: {
      type: "object",
      properties: {
        table: { type: "string", description: "Exact table name" },
        limit: { type: "number", description: "Rows 1-5 (default 3)" },
      },
      required: ["table"],
    },
  },
  {
    name: "search_notes",
    description: "Search notes by keyword/category, or read one full note by noteId.",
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
    description: "Read active note content on Notes page.",
    parameters: { type: "object", properties: {} },
  },
  {
    name: "get_recent_queries",
    description: "Read up to 5 recent SQL queries from Editor.",
    parameters: {
      type: "object",
      properties: {
        limit: { type: "number", description: "Count 1-5" },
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

export async function executeClientTool(
  name: string,
  rawArgsJson: string,
  context: AssistantPageContext,
): Promise<{ summaryLabel: string; output: string }> {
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
                    id: note.id,
                    title: note.title,
                    category: note.category,
                  }
                : null,
          }),
        };
      }
      return { summaryLabel: "read context", output: JSON.stringify({ page: context.page }) };
    }

    case "list_tables": {
      const tables = context.getSchemaSummary();
      return {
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
          : all.slice(0, 6);
      const capped = matched.slice(0, 12);
      return {
        summaryLabel: `describe_tables(${capped.length})`,
        output: capped.map(encodeCompactTable).join("\n") || "No matching tables found.",
      };
    }

    case "sample_rows": {
      const rawTable = typeof args.table === "string" ? args.table.trim() : "";
      const limit =
        typeof args.limit === "number"
          ? Math.max(1, Math.min(5, Math.floor(args.limit)))
          : 3;
      const schemaTables = context.getSchemaSummary();
      const tableMatch = schemaTables.find(
        (t) => t.name.toLowerCase() === rawTable.toLowerCase(),
      );
      if (!tableMatch) {
        return {
          summaryLabel: `sample_rows(missing)`,
          output: JSON.stringify({ error: `Table "${rawTable}" not found in active database.` }),
        };
      }
      if (!context.sampleTableRows) {
        return {
          summaryLabel: `sample_rows(unavailable)`,
          output: JSON.stringify({ error: "Row sampling is unavailable in the current view." }),
        };
      }
      try {
        const res = await context.sampleTableRows(tableMatch.name, limit);
        const rows = res.rows.slice(0, limit).map((row) => {
          const clean: Record<string, unknown> = {};
          for (const col of res.columns) {
            clean[col] = compactCell(row[col]);
          }
          return clean;
        });
        return {
          summaryLabel: `sample_rows(${tableMatch.name}:${rows.length})`,
          output: JSON.stringify({ table: tableMatch.name, columns: res.columns, rows }),
        };
      } catch (error) {
        return {
          summaryLabel: `sample_rows(error)`,
          output: JSON.stringify({
            error: error instanceof Error ? error.message : String(error),
          }),
        };
      }
    }

    case "search_notes": {
      const all = context.listNotes?.() ?? (context.notes?.note ? [context.notes.note] : []);
      const noteId = typeof args.noteId === "string" ? args.noteId.trim() : "";
      if (noteId) {
        const found = all.find((n) => n.id === noteId);
        if (!found) {
          return { summaryLabel: "search_notes(0)", output: "Note not found." };
        }
        return {
          summaryLabel: `read note(${found.title})`,
          output: JSON.stringify({
            id: found.id,
            title: found.title,
            category: found.category,
            content: clipText(found.content, MAX_NOTE_BYTES),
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
        .slice(0, 8)
        .map((n) => ({
          id: n.id,
          title: n.title,
          category: n.category,
          excerpt: n.content.replace(/[#*`\n]+/g, " ").trim().slice(0, 120),
        }));
      return {
        summaryLabel: `search_notes(${matches.length})`,
        output: JSON.stringify(matches),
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
          id: note.id,
          title: note.title,
          category: note.category,
          content: clipText(note.content, MAX_NOTE_BYTES),
        }),
      };
    }

    case "get_recent_queries": {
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

async function buildFallbackUserContext(
  context: AssistantPageContext,
): Promise<string> {
  const ctx = await executeClientTool("get_active_context", "{}", context);
  const tables = await executeClientTool("list_tables", "{}", context);
  return [`Active state: ${ctx.output}`, `Tables: ${tables.output}`].join("\n");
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
  const { userText, history, context, modelId, callMainTurn, onToolBadge, isCancelled } = params;
  const header = compactContextHeader(context);
  const working: AgentMessage[] = [...history, { role: "user", content: userText }];
  const seenSignatures = new Set<string>();
  let useTools = true;

  for (let step = 0; step <= MAX_TOOL_ITERATIONS; step++) {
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
      const fallbackBundle = await buildFallbackUserContext(context);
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
      const { summaryLabel, output } = await executeClientTool(
        call.name,
        call.argumentsJson,
        context,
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
