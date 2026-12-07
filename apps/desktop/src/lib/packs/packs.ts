import {
  DatasetSchema,
  QuestionDescriptionSchema,
  QuestionExplanationSchema,
  TopicSchema,
} from "@logixzen/shared/content";
import type { EngineDialect } from "@/shared/engines";
import { errorMessage, slugify, unwrapCodeFence } from "@/shared/format";
import type {
  BundlePack,
  DatabasePack,
  Dataset,
  DialectSqlMap,
  McqOption,
  Note,
  NotesPack,
  PackFile,
  PackIssue,
  PackKind,
  PackParseResult,
  Question,
  QuestionDescription,
  QuestionDifficulty,
  QuestionExplanation,
  QuestionsPack,
  TestCase,
  Topic,
  ValidationConfig,
} from "./types";

const PACK_VERSION = 3;

const DEFAULT_VALIDATION: ValidationConfig = {
  orderMatters: false,
  columnNamesMatter: false,
  floatTolerance: 0.001,
  caseSensitiveStrings: false,
};

const VALID_DIALECTS: ReadonlyArray<EngineDialect> = [
  "sqlite",
  "postgres",
  "mysql",
  "tsql",
];

function failPack<T>(issues: PackIssue[]): PackParseResult<T> {
  return { ok: false, data: null, issues };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function parseDialectMap(value: unknown): DialectSqlMap | undefined {
  const rec = asRecord(value);
  if (!rec) return undefined;
  const out: DialectSqlMap = {};
  let hasAny = false;
  for (const dialect of VALID_DIALECTS) {
    const sql = rec[dialect];
    if (typeof sql === "string" && sql.trim().length > 0) {
      out[dialect] = sql;
      hasAny = true;
    }
  }
  return hasAny ? out : undefined;
}

function parseValidation(value: unknown): ValidationConfig {
  const rec = asRecord(value);
  if (!rec) return { ...DEFAULT_VALIDATION };
  return {
    orderMatters:
      typeof rec.orderMatters === "boolean"
        ? rec.orderMatters
        : DEFAULT_VALIDATION.orderMatters,
    columnNamesMatter:
      typeof rec.columnNamesMatter === "boolean"
        ? rec.columnNamesMatter
        : DEFAULT_VALIDATION.columnNamesMatter,
    floatTolerance:
      typeof rec.floatTolerance === "number" &&
      Number.isFinite(rec.floatTolerance) &&
      rec.floatTolerance >= 0
        ? rec.floatTolerance
        : DEFAULT_VALIDATION.floatTolerance,
    caseSensitiveStrings:
      typeof rec.caseSensitiveStrings === "boolean"
        ? rec.caseSensitiveStrings
        : DEFAULT_VALIDATION.caseSensitiveStrings,
  };
}

function parseTestCases(value: unknown): TestCase[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const out: TestCase[] = [];
  for (const item of value) {
    const rec = asRecord(item);
    if (!rec) return undefined;
    const id = nonEmptyString(rec.id);
    const exp = asRecord(rec.expected);
    if (!id || !exp) return undefined;
    if (exp.type === "fromSolution") {
      out.push({
        id,
        ...(optionalString(rec.description)
          ? { description: String(rec.description) }
          : {}),
        expected: { type: "fromSolution" },
        ...(typeof rec.hidden === "boolean" ? { hidden: rec.hidden } : {}),
      });
    } else if (
      exp.type === "literal" &&
      Array.isArray(exp.columns) &&
      Array.isArray(exp.rows)
    ) {
      out.push({
        id,
        ...(optionalString(rec.description)
          ? { description: String(rec.description) }
          : {}),
        expected: {
          type: "literal",
          columns: exp.columns.map(String),
          rows: exp.rows as unknown[][],
        },
        ...(typeof rec.hidden === "boolean" ? { hidden: rec.hidden } : {}),
      });
    } else {
      return undefined;
    }
  }
  return out.length > 0 ? out : undefined;
}

interface SafeParseResult<T> {
  success: boolean;
  data?: T;
  errorPath?: string;
  error?: string;
}

function parseMcqOptions(
  value: unknown,
): { ok: true; options: McqOption[] } | { ok: false; message: string } {
  if (!Array.isArray(value) || value.length < 2) {
    return { ok: false, message: "options must contain at least 2 choices" };
  }
  const out: McqOption[] = [];
  const seenIds = new Set<string>();
  for (let i = 0; i < value.length; i++) {
    const item = value[i];
    if (typeof item === "string" && item.trim().length > 0) {
      const id = `opt_${i + 1}`;
      seenIds.add(id);
      out.push({ id, text: item.trim() });
      continue;
    }
    const rec = asRecord(item);
    if (!rec) {
      return { ok: false, message: `options[${i}] must be an object with id and text` };
    }
    const text = nonEmptyString(rec.text);
    const id = nonEmptyString(rec.id) ?? `opt_${i + 1}`;
    if (!text) {
      return { ok: false, message: `options[${i}].text is required` };
    }
    if (seenIds.has(id)) {
      return { ok: false, message: `duplicate option id "${id}"` };
    }
    seenIds.add(id);
    out.push({ id, text });
  }
  return { ok: true, options: out };
}

function normalizeDifficulty(value: unknown): QuestionDifficulty | null {
  if (typeof value !== "string") return null;
  const lower = value.trim().toLowerCase();
  return lower === "easy" || lower === "medium" || lower === "hard" ? lower : null;
}

function defaultPointsFor(difficulty: QuestionDifficulty): number {
  if (difficulty === "easy") return 10;
  if (difficulty === "medium") return 20;
  return 30;
}

const VALID_QUESTION_TYPES = [
  "query",
  "debug-query",
  "dml-check",
  "mcq-single",
  "mcq-multi",
  "fill-blank",
  "predict-output",
] as const;

function failQuestion(
  errorPath: string | undefined,
  error: string,
): SafeParseResult<Question> {
  return { success: false, errorPath, error };
}

const FORBIDDEN_EXPLANATION_KEYS = ["code", "edgeCases", "references"] as const;

export function coerceQuestionExplanation(
  raw: unknown,
  fallbackTitle = "Concept review",
): QuestionExplanation {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const parsed = QuestionExplanationSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const rec = raw as Record<string, unknown>;
    const summary = nonEmptyString(rec.summary) ?? fallbackTitle;
    const examples = Array.isArray(rec.examples) && rec.examples.length > 0
      ? rec.examples.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
      : [{ title: "Example", explanation: summary }];
    const keyConcepts = Array.isArray(rec.keyConcepts) && rec.keyConcepts.length > 0
      ? rec.keyConcepts.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : ["Core concept"];
    return {
      summary,
      examples: examples.length > 0 ? examples : [{ title: "Example", explanation: summary }],
      keyConcepts: keyConcepts.length > 0 ? keyConcepts : ["Core concept"],
      ...(nonEmptyString(rec.intuition) ? { intuition: String(rec.intuition).trim() } : {}),
      ...(nonEmptyString(rec.approach) ? { approach: String(rec.approach).trim() } : {}),
      ...(Array.isArray(rec.steps) && rec.steps.length > 0
        ? { steps: rec.steps.filter((s): s is string => typeof s === "string" && s.trim().length > 0) }
        : {}),
      ...(Array.isArray(rec.commonMistakes) && rec.commonMistakes.length > 0
        ? {
            commonMistakes: rec.commonMistakes.filter(
              (s): s is string => typeof s === "string" && s.trim().length > 0,
            ),
          }
        : {}),
    };
  }
  const text = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : fallbackTitle;
  return {
    summary: text,
    examples: [{ title: "Walkthrough", explanation: text }],
    keyConcepts: ["Core concept"],
  };
}

export function coerceQuestionDescription(raw: unknown): QuestionDescription {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const parsed = QuestionDescriptionSchema.safeParse(raw);
    if (parsed.success) return parsed.data;
    const rec = raw as Record<string, unknown>;
    const summary = nonEmptyString(rec.summary) ?? "Complete the task below.";
    const requirements =
      Array.isArray(rec.requirements) && rec.requirements.length > 0
        ? rec.requirements.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        : [summary];
    const validExamples =
      Array.isArray(rec.examples) && rec.examples.length > 0
        ? rec.examples.filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
        : [];
    return {
      summary,
      requirements: requirements.length > 0 ? requirements : [summary],
      ...(nonEmptyString(rec.context) ? { context: String(rec.context).trim() } : {}),
      ...(Array.isArray(rec.tables) && rec.tables.length > 0
        ? { tables: rec.tables.filter((t): t is string => typeof t === "string" && t.trim().length > 0) }
        : {}),
      ...(nonEmptyString(rec.inputFormat) ? { inputFormat: String(rec.inputFormat).trim() } : {}),
      ...(nonEmptyString(rec.outputFormat) ? { outputFormat: String(rec.outputFormat).trim() } : {}),
      ...(Array.isArray(rec.constraints) && rec.constraints.length > 0
        ? {
            constraints: rec.constraints.filter(
              (c): c is string => typeof c === "string" && c.trim().length > 0,
            ),
          }
        : {}),
      ...(validExamples.length > 0 ? { examples: validExamples } : {}),
      ...(Array.isArray(rec.notes) && rec.notes.length > 0
        ? { notes: rec.notes.filter((n): n is string => typeof n === "string" && n.trim().length > 0) }
        : {}),
    };
  }
  const text = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : "Complete the task below.";
  return {
    summary: text,
    requirements: [text],
  };
}

function parseDescription(
  value: unknown,
): { ok: true; data: QuestionDescription } | { ok: false; path: string; message: string } {
  const rec = asRecord(value);
  if (!rec) {
    return {
      ok: false,
      path: "description",
      message: "description object is required (with summary and requirements)",
    };
  }
  const parsed = QuestionDescriptionSchema.safeParse(rec);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const subPath = issue?.path?.length ? `description.${issue.path.join(".")}` : "description";
    return {
      ok: false,
      path: subPath,
      message: issue?.message ?? "invalid description structure",
    };
  }
  return { ok: true, data: parsed.data };
}

function parseExplanation(
  value: unknown,
): { ok: true; data: QuestionExplanation } | { ok: false; path: string; message: string } {
  const rec = asRecord(value);
  if (!rec) {
    return {
      ok: false,
      path: "explanation",
      message: "explanation object is required (with summary, examples, and keyConcepts)",
    };
  }
  for (const forbidden of FORBIDDEN_EXPLANATION_KEYS) {
    if (forbidden in rec && rec[forbidden] !== undefined) {
      return {
        ok: false,
        path: `explanation.${forbidden}`,
        message: `explanation.${forbidden} has been removed from the schema`,
      };
    }
  }
  const parsed = QuestionExplanationSchema.safeParse(rec);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const subPath = issue?.path?.length ? `explanation.${issue.path.join(".")}` : "explanation";
    return {
      ok: false,
      path: subPath,
      message: issue?.message ?? "invalid explanation structure",
    };
  }
  return { ok: true, data: parsed.data };
}

function parseQuestion(value: unknown, index: number): SafeParseResult<Question> {
  const rec = asRecord(value);
  if (!rec) return failQuestion(undefined, "must be a JSON object");

  const type = typeof rec.type === "string" ? rec.type.trim() : "";
  if (!VALID_QUESTION_TYPES.includes(type as (typeof VALID_QUESTION_TYPES)[number])) {
    return failQuestion(
      "type",
      `type must be one of: ${VALID_QUESTION_TYPES.join(", ")}`,
    );
  }

  const title = nonEmptyString(rec.title);
  if (!title) return failQuestion("title", "title is required");

  const descriptionResult = parseDescription(rec.description);
  if (!descriptionResult.ok) {
    return failQuestion(descriptionResult.path, descriptionResult.message);
  }

  const difficulty = normalizeDifficulty(rec.difficulty ?? "medium");
  if (!difficulty) {
    return failQuestion("difficulty", 'difficulty must be "easy", "medium", or "hard"');
  }

  const rawPoints = rec.points;
  const points =
    rawPoints === undefined
      ? defaultPointsFor(difficulty)
      : typeof rawPoints === "number" && Number.isFinite(rawPoints) && rawPoints > 0
        ? rawPoints
        : null;
  if (points === null) {
    return failQuestion("points", "points must be a positive number");
  }

  const id =
    nonEmptyString(rec.id) ?? `${slugify(title, "question")}-${index + 1}`;
  const rawTopic = nonEmptyString(rec.topicId) ?? nonEmptyString(rec.topic);
  const topicId = rawTopic ?? "general";

  const isNonSqlQuiz =
    type === "mcq-single" || type === "mcq-multi" || type === "fill-blank";
  const datasetId =
    nonEmptyString(rec.datasetId) ?? (isNonSqlQuiz ? "general" : null);
  if (!datasetId) {
    return failQuestion(
      "datasetId",
      'datasetId is required for SQL questions (e.g. "school")',
    );
  }

  const hints = Array.isArray(rec.hints)
    ? rec.hints.filter((item): item is string => typeof item === "string")
    : [];
  const explanationResult = parseExplanation(rec.explanation);
  if (!explanationResult.ok) {
    return failQuestion(explanationResult.path, explanationResult.message);
  }
  const validation = parseValidation(rec.validation);
  const testCases = parseTestCases(rec.testCases);
  const base = {
    id,
    topicId,
    difficulty,
    title,
    description: descriptionResult.data,
    datasetId,
    hints,
    explanation: explanationResult.data,
    points,
    validation,
    ...(testCases ? { testCases } : {}),
  };

  switch (type) {
    case "query": {
      const solutionSql = nonEmptyString(rec.solutionSql);
      if (!solutionSql) {
        return failQuestion("solutionSql", 'solutionSql is required for type "query"');
      }
      const dialects = parseDialectMap(rec.dialects);
      const verifySql = optionalString(rec.verifySql);
      const verifyDialects = parseDialectMap(rec.verifyDialects);
      const starterCode = optionalString(rec.starterCode);
      return {
        success: true,
        data: {
          ...base,
          type: "query",
          solutionSql,
          ...(dialects ? { dialects } : {}),
          ...(verifySql ? { verifySql } : {}),
          ...(verifyDialects ? { verifyDialects } : {}),
          ...(starterCode ? { starterCode } : {}),
        },
      };
    }
    case "debug-query": {
      const brokenQuery = nonEmptyString(rec.brokenQuery);
      if (!brokenQuery) {
        return failQuestion("brokenQuery", 'brokenQuery is required for type "debug-query"');
      }
      const solutionSql = nonEmptyString(rec.solutionSql);
      if (!solutionSql) {
        return failQuestion("solutionSql", 'solutionSql is required for type "debug-query"');
      }
      const dialects = parseDialectMap(rec.dialects);
      const verifySql = optionalString(rec.verifySql);
      const verifyDialects = parseDialectMap(rec.verifyDialects);
      return {
        success: true,
        data: {
          ...base,
          type: "debug-query",
          brokenQuery,
          solutionSql,
          ...(dialects ? { dialects } : {}),
          ...(verifySql ? { verifySql } : {}),
          ...(verifyDialects ? { verifyDialects } : {}),
        },
      };
    }
    case "dml-check": {
      const dmlStatement = nonEmptyString(rec.dmlStatement);
      if (!dmlStatement) {
        return failQuestion("dmlStatement", 'dmlStatement is required for type "dml-check"');
      }
      const verificationQuery = nonEmptyString(rec.verificationQuery);
      if (!verificationQuery) {
        return failQuestion(
          "verificationQuery",
          'verificationQuery is required for type "dml-check"',
        );
      }
      const expectedChanges =
        typeof rec.expectedChanges === "number" &&
        Number.isInteger(rec.expectedChanges) &&
        rec.expectedChanges >= 0
          ? rec.expectedChanges
          : null;
      if (expectedChanges === null) {
        return failQuestion(
          "expectedChanges",
          "expectedChanges must be a non-negative integer",
        );
      }
      const dialects = parseDialectMap(rec.dialects);
      const verifyDialects = parseDialectMap(rec.verifyDialects);
      return {
        success: true,
        data: {
          ...base,
          type: "dml-check",
          dmlStatement,
          verificationQuery,
          expectedChanges,
          ...(dialects ? { dialects } : {}),
          ...(verifyDialects ? { verifyDialects } : {}),
        },
      };
    }
    case "mcq-single": {
      const parsedOptions = parseMcqOptions(rec.options);
      if (!parsedOptions.ok) {
        return failQuestion("options", parsedOptions.message);
      }
      const rawCorrect = nonEmptyString(rec.correctOptionId);
      if (!rawCorrect) {
        return failQuestion(
          "correctOptionId",
          'correctOptionId is required for type "mcq-single"',
        );
      }
      const matched =
        parsedOptions.options.find((opt) => opt.id === rawCorrect) ??
        parsedOptions.options.find((opt) => opt.text === rawCorrect);
      if (!matched) {
        return failQuestion(
          "correctOptionId",
          `correctOptionId "${rawCorrect}" does not match any option`,
        );
      }
      return {
        success: true,
        data: {
          ...base,
          type: "mcq-single",
          options: parsedOptions.options,
          correctOptionId: matched.id,
        },
      };
    }
    case "mcq-multi": {
      const parsedOptions = parseMcqOptions(rec.options);
      if (!parsedOptions.ok) {
        return failQuestion("options", parsedOptions.message);
      }
      if (!Array.isArray(rec.correctOptionIds) || rec.correctOptionIds.length === 0) {
        return failQuestion(
          "correctOptionIds",
          'correctOptionIds must be a non-empty array for type "mcq-multi"',
        );
      }
      const resolvedIds: string[] = [];
      for (const rawId of rec.correctOptionIds) {
        if (typeof rawId !== "string" || rawId.length === 0) {
          return failQuestion("correctOptionIds", "each entry must be a non-empty string");
        }
        const matched =
          parsedOptions.options.find((opt) => opt.id === rawId) ??
          parsedOptions.options.find((opt) => opt.text === rawId);
        if (!matched) {
          return failQuestion(
            "correctOptionIds",
            `option "${rawId}" does not match any option`,
          );
        }
        resolvedIds.push(matched.id);
      }
      return {
        success: true,
        data: {
          ...base,
          type: "mcq-multi",
          options: parsedOptions.options,
          correctOptionIds: resolvedIds,
        },
      };
    }
    case "fill-blank": {
      const blankTemplate = nonEmptyString(rec.blankTemplate);
      if (!blankTemplate) {
        return failQuestion(
          "blankTemplate",
          'blankTemplate is required for type "fill-blank"',
        );
      }
      const acceptedRaw = asRecord(rec.acceptedAnswers);
      if (!acceptedRaw) {
        return failQuestion(
          "acceptedAnswers",
          'acceptedAnswers object is required for type "fill-blank"',
        );
      }
      const acceptedAnswers: Record<string, string[]> = {};
      for (const [key, list] of Object.entries(acceptedRaw)) {
        if (!Array.isArray(list)) {
          return failQuestion(
            `acceptedAnswers.${key}`,
            "must be an array of accepted strings",
          );
        }
        const clean = list.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
        if (clean.length === 0) {
          return failQuestion(
            `acceptedAnswers.${key}`,
            "must contain at least one accepted answer string",
          );
        }
        acceptedAnswers[key] = clean;
      }
      if (Object.keys(acceptedAnswers).length === 0) {
        return failQuestion("acceptedAnswers", "must contain at least one blank entry");
      }
      if (!blankTemplate.includes("___")) {
        return failQuestion(
          "blankTemplate",
          'blankTemplate must contain at least one "___" blank placeholder',
        );
      }
      return {
        success: true,
        data: {
          ...base,
          type: "fill-blank",
          blankTemplate,
          acceptedAnswers,
        },
      };
    }
    case "predict-output": {
      if (!Array.isArray(rec.expectedOutput) || rec.expectedOutput.length === 0) {
        return failQuestion(
          "expectedOutput",
          'expectedOutput must be a non-empty array of row objects for type "predict-output"',
        );
      }
      const expectedOutput: Record<string, string>[] = [];
      for (let rowIdx = 0; rowIdx < rec.expectedOutput.length; rowIdx++) {
        const rowRec = asRecord(rec.expectedOutput[rowIdx]);
        if (!rowRec || Object.keys(rowRec).length === 0) {
          return failQuestion(
            `expectedOutput[${rowIdx}]`,
            "each expectedOutput row must be a non-empty key/value object",
          );
        }
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(rowRec)) {
          mapped[k] = v === null || v === undefined ? "" : String(v);
        }
        expectedOutput.push(mapped);
      }
      const solutionSql = optionalString(rec.solutionSql);
      const dialects = parseDialectMap(rec.dialects);
      return {
        success: true,
        data: {
          ...base,
          type: "predict-output",
          expectedOutput,
          ...(solutionSql ? { solutionSql } : {}),
          ...(dialects ? { dialects } : {}),
        },
      };
    }
    default:
      return failQuestion("type", "unsupported question type");
  }
}

const QuestionPackSchema = {
  safeParse(value: unknown, index = 0): SafeParseResult<Question> {
    return parseQuestion(value, index);
  },
};

function fromZodSchema<T>(
  zodSchema: {
    safeParse: (value: unknown) =>
      | { success: true; data: T }
      | {
          success: false;
          error: { issues: Array<{ path: Array<string | number>; message: string }> };
        };
  },
  prepare?: (value: unknown, index: number) => unknown,
) {
  return {
    safeParse(value: unknown, index = 0): SafeParseResult<T> {
      const input = prepare ? prepare(value, index) : value;
      const res = zodSchema.safeParse(input);
      if (res.success) return { success: true, data: res.data };
      const issue = res.error.issues[0];
      return {
        success: false,
        errorPath: issue?.path?.length ? issue.path.join(".") : undefined,
        error: issue?.message ?? "does not match schema",
      };
    },
  };
}

const DatasetPackSchema = fromZodSchema<Dataset>(DatasetSchema);

const TopicPackSchema = fromZodSchema<Topic>(TopicSchema, (value, index) => {
  const rec = asRecord(value);
  return rec
    ? { ...rec, order: typeof rec.order === "number" ? rec.order : index + 1 }
    : value;
});

function inferArrayPackObject(items: unknown[]): Record<string, unknown> | null {
  if (items.length === 0) return null;
  const first = asRecord(items[0]);
  if (!first) return null;
  if (typeof first.setupSql === "string") {
    return { version: PACK_VERSION, datasets: items };
  }
  if (
    typeof first.type === "string" ||
    typeof first.topicId === "string" ||
    typeof first.topic === "string" ||
    typeof first.solutionSql === "string" ||
    typeof first.brokenQuery === "string" ||
    Array.isArray(first.options) ||
    typeof first.blankTemplate === "string"
  ) {
    return { version: PACK_VERSION, questions: items };
  }
  if (typeof first.title === "string" && typeof first.content === "string") {
    return { version: PACK_VERSION, notes: items };
  }
  return null;
}

function parseRootObject(
  rawText: string,
): { ok: true; value: Record<string, unknown> } | { ok: false; issues: PackIssue[] } {
  const trimmed = unwrapCodeFence(rawText);
  if (!trimmed) {
    return { ok: false, issues: [{ path: "$", message: "File is empty" }] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return {
      ok: false,
      issues: [{ path: "$", message: `Invalid JSON: ${errorMessage(error)}` }],
    };
  }
  if (Array.isArray(parsed)) {
    const inferred = inferArrayPackObject(parsed);
    if (!inferred) {
      return {
        ok: false,
        issues: [{ path: "$", message: "Could not infer whether JSON array contains databases, questions, or notes" }],
      };
    }
    return { ok: true, value: inferred };
  }
  const obj = asRecord(parsed);
  if (!obj) {
    return {
      ok: false,
      issues: [{ path: "$", message: "Expected a JSON object or pack array" }],
    };
  }
  const unwrappedObj = asRecord(obj.pack) ?? obj;
  if (!detectPackKind(unwrappedObj)) {
    const single = inferArrayPackObject([unwrappedObj]);
    if (single) {
      return { ok: true, value: single };
    }
  }
  if (unwrappedObj.version === undefined) {
    return { ok: true, value: { ...unwrappedObj, version: PACK_VERSION } };
  }
  if (typeof unwrappedObj.version !== "number" || !Number.isInteger(unwrappedObj.version)) {
    return { ok: false, issues: [{ path: "version", message: "version must be an integer" }] };
  }
  return { ok: true, value: unwrappedObj };
}

function validateArray<T>(
  items: unknown[],
  schema: { safeParse: (value: unknown, index: number) => SafeParseResult<T> },
  prefix: string,
  maxIssues = 25,
): { data: T[]; issues: PackIssue[] } {
  const data: T[] = [];
  const issues: PackIssue[] = [];
  for (let index = 0; index < items.length; index++) {
    const result = schema.safeParse(items[index], index);
    if (result.success && result.data !== undefined) {
      data.push(result.data);
      continue;
    }
    if (issues.length < maxIssues) {
      const path = result.errorPath ? `${prefix}[${index}].${result.errorPath}` : `${prefix}[${index}]`;
      issues.push({ path, message: result.error ?? "Item does not match the pack schema" });
    } else if (issues.length === maxIssues) {
      issues.push({ path: prefix, message: "Additional schema errors omitted" });
    }
  }
  return { data, issues };
}

function validateField<T>(
  value: Record<string, unknown>,
  key: string,
  schema: { safeParse: (value: unknown, index: number) => SafeParseResult<T> },
): { present: boolean; data: T[]; issues: PackIssue[] } {
  const raw = value[key];
  if (!Array.isArray(raw)) {
    return { present: false, data: [], issues: [] };
  }
  return { present: true, ...validateArray<T>(raw, schema, key) };
}

function noteSchema(strict: boolean) {
  return {
    safeParse(value: unknown, index = 0): SafeParseResult<Note> {
      const note = asRecord(value);
      if (!note) return { success: false, error: "note must be a JSON object" };
      const title = typeof note.title === "string" ? note.title.trim() : "";
      if (!title) return { success: false, errorPath: "title", error: "title is required" };
      const content = typeof note.content === "string" ? note.content : "";
      if (!content.trim()) {
        return { success: false, errorPath: "content", error: "content is required" };
      }
      const id =
        nonEmptyString(note.id) ?? `${slugify(title, "note")}-${index + 1}`;
      const category = typeof note.category === "string" ? note.category.trim() : "";
      if (strict && !category) {
        return { success: false, errorPath: "category", error: "category is required" };
      }
      return {
        success: true,
        data: {
          id,
          title,
          category: category || "General",
          content,
        },
      };
    },
  };
}

function parseSingleArray<P, T>(
  value: Record<string, unknown>,
  key: string,
  schema: { safeParse: (value: unknown, index: number) => SafeParseResult<T> },
  build: (items: T[]) => P,
): PackParseResult<P> {
  const res = validateField<T>(value, key, schema);
  if (!res.present) return failPack([{ path: key, message: `${key} array is required` }]);
  if (res.issues.length > 0) return failPack(res.issues);
  return { ok: true, data: build(res.data), issues: [] };
}

function parseQuestionsObject(value: Record<string, unknown>): PackParseResult<QuestionsPack> {
  const qRes = validateField<Question>(value, "questions", QuestionPackSchema);
  if (!qRes.present) return failPack([{ path: "questions", message: "questions array is required" }]);
  const tRes = validateField<Topic>(value, "topics", TopicPackSchema);
  const issues = [...qRes.issues, ...tRes.issues];
  if (issues.length > 0) return failPack(issues);
  return {
    ok: true,
    data: {
      version: value.version as number,
      questions: qRes.data,
      ...(tRes.present ? { topics: tRes.data } : {}),
    },
    issues: [],
  };
}

function parseBundleObject(value: Record<string, unknown>): PackParseResult<BundlePack> {
  const dRes = validateField<Dataset>(value, "datasets", DatasetPackSchema);
  const qRes = validateField<Question>(value, "questions", QuestionPackSchema);
  const tRes = validateField<Topic>(value, "topics", TopicPackSchema);
  const nRes = validateField<Note>(value, "notes", noteSchema(false));
  const issues = [...dRes.issues, ...qRes.issues, ...tRes.issues, ...nRes.issues];
  if (issues.length > 0) return failPack(issues);
  if (!dRes.present && !qRes.present && !nRes.present && !tRes.present) {
    return failPack([{ path: "$", message: "Bundle has no datasets, questions, topics or notes" }]);
  }
  return {
    ok: true,
    data: {
      version: value.version as number,
      ...(dRes.present ? { datasets: dRes.data } : {}),
      ...(qRes.present ? { questions: qRes.data } : {}),
      ...(tRes.present ? { topics: tRes.data } : {}),
      ...(nRes.present ? { notes: nRes.data } : {}),
    },
    issues: [],
  };
}

function detectPackKind(value: Record<string, unknown>): PackKind | null {
  const hasDatasets = Array.isArray(value.datasets);
  const hasQuestions = Array.isArray(value.questions);
  const hasNotes = Array.isArray(value.notes);
  const present = [hasDatasets, hasQuestions, hasNotes].filter(Boolean).length;
  if (present > 1) return "bundle";
  if (hasDatasets) return "databases";
  if (hasQuestions) return "questions";
  if (hasNotes) return "notes";
  return null;
}

export function parsePackFile(
  rawText: string,
): { kind: PackKind; result: PackParseResult<PackFile> } {
  const probe = parseRootObject(rawText);
  if (!probe.ok) return { kind: "questions", result: failPack(probe.issues) };

  const value = probe.value;
  const kind = detectPackKind(value);
  if (!kind) {
    return {
      kind: "questions",
      result: failPack([
        { path: "$", message: "File must contain datasets, questions, or notes" },
      ]),
    };
  }
  if (kind === "databases") {
    return {
      kind,
      result: parseSingleArray<DatabasePack, Dataset>(value, "datasets", DatasetPackSchema, (datasets) => ({
        version: value.version as number,
        datasets,
      })),
    };
  }
  if (kind === "questions") {
    return { kind, result: parseQuestionsObject(value) };
  }
  if (kind === "notes") {
    return {
      kind,
      result: parseSingleArray<NotesPack, Note>(value, "notes", noteSchema(true), (notes) => ({
        version: value.version as number,
        notes,
      })),
    };
  }
  return { kind, result: parseBundleObject(value) };
}

function compactValidation(
  v: Partial<ValidationConfig> | undefined,
): Partial<ValidationConfig> | undefined {
  if (!v) return undefined;
  const diff: Partial<ValidationConfig> = {};
  if (v.orderMatters) diff.orderMatters = true;
  if (v.columnNamesMatter) diff.columnNamesMatter = true;
  if (v.floatTolerance !== DEFAULT_VALIDATION.floatTolerance) diff.floatTolerance = v.floatTolerance;
  if (v.caseSensitiveStrings) diff.caseSensitiveStrings = true;
  return Object.keys(diff).length > 0 ? diff : undefined;
}

function compactQuestion(q: Question): Record<string, unknown> {
  const { validation, testCases, ...rest } = q;
  const compactVal = compactValidation(validation);
  const hasMeaningfulTestCases =
    Array.isArray(testCases) &&
    testCases.length > 0 &&
    !(testCases.length === 1 && testCases[0].expected.type === "fromSolution");
  return {
    ...rest,
    ...(compactVal ? { validation: compactVal } : {}),
    ...(hasMeaningfulTestCases ? { testCases } : {}),
  };
}

export function serializeQuestionsPack(topics: Topic[], questions: Question[]): string {
  return JSON.stringify(
    {
      version: PACK_VERSION,
      topics,
      questions: questions.map(compactQuestion),
    },
    null,
    2,
  );
}

export function serializeNotesPack(notes: Note[]): string {
  return JSON.stringify(
    {
      version: PACK_VERSION,
      notes: notes.map(({ id, title, category, content }) => ({
        id,
        title,
        category,
        content,
      })),
    },
    null,
    2,
  );
}

export function mergeById<T extends { id: string }>(current: T[], incoming: T[]): T[] {
  const indexById = new Map<string, number>();
  const result = [...current];
  for (let i = 0; i < current.length; i++) indexById.set(current[i].id, i);
  for (const item of incoming) {
    const existing = indexById.get(item.id);
    if (existing !== undefined) {
      result[existing] = item;
    } else {
      indexById.set(item.id, result.length);
      result.push(item);
    }
  }
  return result;
}
