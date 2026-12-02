import {
  DatasetSchema,
  QuestionSchema,
  TopicSchema,
} from "@logixzen/shared/content";
import { errorMessage } from "@logixzen/ui/lib/utils";
import type { Dataset, Question, Topic } from "@logixzen/shared/content";
import type {
  BundlePack,
  DatabasePack,
  Note,
  NotesPack,
  PackFile,
  PackIssue,
  PackKind,
  PackParseResult,
  QuestionsPack,
} from "./types";

const PACK_VERSION = 2;

function failPack<T>(issues: PackIssue[]): PackParseResult<T> {
  return { ok: false, data: null, issues };
}

function readObject(
  text: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; issues: PackIssue[] } {
  if (text.trim().length === 0) {
    return { ok: false, issues: [{ path: "$", message: "File is empty" }] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, issues: [{ path: "$", message: `Invalid JSON: ${errorMessage(error)}` }] };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { ok: false, issues: [{ path: "$", message: "Expected a JSON object with a version field" }] };
  }
  const record = parsed as Record<string, unknown>;
  if (typeof record.version !== "number" || !Number.isInteger(record.version)) {
    return { ok: false, issues: [{ path: "version", message: "version must be an integer" }] };
  }
  return { ok: true, value: record };
}

function validateArray<T>(
  items: unknown[],
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
  prefix: string,
  maxIssues = 25,
): { data: T[]; issues: PackIssue[] } {
  const data: T[] = [];
  const issues: PackIssue[] = [];
  items.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (result.success && result.data !== undefined) {
      data.push(result.data);
      return;
    }
    if (issues.length < maxIssues) {
      issues.push({ path: `${prefix}[${index}]`, message: "Item does not match the pack schema" });
    } else if (issues.length === maxIssues) {
      issues.push({ path: prefix, message: "Additional schema errors omitted" });
    }
  });
  return { data, issues };
}

function validateField<T>(
  value: Record<string, unknown>,
  key: string,
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
): { present: boolean; data: T[]; issues: PackIssue[] } {
  const raw = value[key];
  if (!Array.isArray(raw)) {
    return { present: false, data: [], issues: [] };
  }
  return { present: true, ...validateArray<T>(raw, schema, key) };
}

function noteSchema(strict: boolean) {
  return {
    safeParse: (value: unknown) => {
      if (typeof value !== "object" || value === null) return { success: false as const };
      const note = value as Record<string, unknown>;
      if (
        typeof note.id !== "string" || !note.id ||
        typeof note.title !== "string" || !note.title ||
        typeof note.content !== "string" || !note.content
      ) {
        return { success: false as const };
      }
      if (strict && (typeof note.category !== "string" || !note.category || !Array.isArray(note.tags))) {
        return { success: false as const };
      }
      return {
        success: true as const,
        data: {
          id: note.id,
          title: note.title,
          category: typeof note.category === "string" ? note.category : "General",
          content: note.content,
          tags: Array.isArray(note.tags) ? note.tags.filter((t): t is string => typeof t === "string") : [],
        } satisfies Note,
      };
    },
  };
}

function parseSingleSection<T, P extends PackFile>(
  value: Record<string, unknown>,
  key: string,
  schema: { safeParse: (value: unknown) => { success: boolean; data?: T } },
  build: (items: T[]) => P,
): PackParseResult<P> {
  const res = validateField<T>(value, key, schema);
  if (!res.present) return failPack([{ path: key, message: `Missing ${key} array` }]);
  if (res.issues.length > 0) return failPack(res.issues);
  if (res.data.length === 0) return failPack([{ path: key, message: `No ${key} found in this file` }]);
  return { ok: true, data: build(res.data), issues: [] };
}

function parseQuestionsPack(value: Record<string, unknown>): PackParseResult<QuestionsPack> {
  const qRes = validateField<Question>(value, "questions", QuestionSchema);
  if (!qRes.present) return failPack([{ path: "questions", message: "Missing questions array" }]);
  const tRes = validateField<Topic>(value, "topics", TopicSchema);
  const issues = [...qRes.issues, ...tRes.issues];
  if (issues.length > 0) return failPack(issues);
  if (qRes.data.length === 0) return failPack([{ path: "questions", message: "No questions found in this file" }]);
  return {
    ok: true,
    data: {
      version: PACK_VERSION,
      topics: tRes.data.length > 0 ? tRes.data : undefined,
      questions: qRes.data,
    },
    issues: [],
  };
}

function parseBundlePack(value: Record<string, unknown>): PackParseResult<BundlePack> {
  const dRes = validateField<Dataset>(value, "datasets", DatasetSchema);
  const qRes = validateField<Question>(value, "questions", QuestionSchema);
  const tRes = validateField<Topic>(value, "topics", TopicSchema);
  const nRes = validateField<Note>(value, "notes", noteSchema(false));
  const issues = [...dRes.issues, ...qRes.issues, ...tRes.issues, ...nRes.issues];
  if (issues.length > 0) return failPack(issues);
  const hasAny = dRes.data.length > 0 || qRes.data.length > 0 || nRes.data.length > 0;
  if (!hasAny) {
    return failPack([{ path: "$", message: "Bundle contains no datasets, questions, or notes" }]);
  }
  return {
    ok: true,
    data: {
      version: PACK_VERSION,
      datasets: dRes.present ? dRes.data : undefined,
      questions: qRes.present ? qRes.data : undefined,
      topics: tRes.present ? tRes.data : undefined,
      notes: nRes.present ? nRes.data : undefined,
    },
    issues: [],
  };
}

function detectPackKind(record: Record<string, unknown>): PackKind | null {
  const hasDatasets = Array.isArray(record.datasets);
  const hasQuestions = Array.isArray(record.questions);
  const hasNotes = Array.isArray(record.notes);
  if ([hasDatasets, hasQuestions, hasNotes].filter(Boolean).length >= 2) return "bundle";
  if (hasDatasets) return "databases";
  if (hasQuestions) return "questions";
  if (hasNotes) return "notes";
  return null;
}

export function parsePackFile(
  text: string,
): { kind: PackKind; result: PackParseResult<PackFile> } {
  const probe = readObject(text);
  if (!probe.ok) return { kind: "questions", result: failPack(probe.issues) };
  const kind = detectPackKind(probe.value);
  if (kind === null) {
    return {
      kind: "questions",
      result: failPack([{ path: "$", message: "Unrecognized pack: expected a datasets, questions, or notes array" }]),
    };
  }
  if (kind === "bundle") return { kind, result: parseBundlePack(probe.value) };
  if (kind === "databases") {
    return {
      kind,
      result: parseSingleSection<Dataset, DatabasePack>(
        probe.value,
        "datasets",
        DatasetSchema,
        (datasets) => ({ version: PACK_VERSION, datasets }),
      ),
    };
  }
  if (kind === "questions") return { kind, result: parseQuestionsPack(probe.value) };
  return {
    kind,
    result: parseSingleSection<Note, NotesPack>(
      probe.value,
      "notes",
      noteSchema(true),
      (notes) => ({ version: PACK_VERSION, notes }),
    ),
  };
}

export function serializeQuestionsPack(topics: Topic[], questions: Question[]): string {
  return JSON.stringify({ version: PACK_VERSION, topics, questions }, null, 2);
}

export function serializeNotesPack(notes: Note[]): string {
  return JSON.stringify({ version: PACK_VERSION, notes }, null, 2);
}

export function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const map = new Map(current.map((item) => [item.id, item]));
  for (const item of incoming) map.set(item.id, item);
  return Array.from(map.values());
}
