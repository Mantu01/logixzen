import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { z } = require(resolve("packages/shared/node_modules/zod"));

const ExampleSchema = z
  .object({
    title: z.string().min(1).max(200).optional(),
    input: z.string().max(4000).optional(),
    output: z.string().max(4000).optional(),
    explanation: z.string().max(4000).optional(),
  })
  .strict()
  .refine(
    (v) =>
      Boolean(v.title?.trim()) ||
      Boolean(v.input?.trim()) ||
      Boolean(v.output?.trim()) ||
      Boolean(v.explanation?.trim()),
    { message: "Each example must include at least one non-empty field" },
  );

const QuestionDescriptionSchema = z
  .object({
    summary: z.string().trim().min(1).max(4000),
    context: z.string().trim().min(1).max(4000).optional(),
    tables: z.array(z.string().trim().min(1).max(120)).min(1).max(20).optional(),
    inputFormat: z.string().trim().min(1).max(2000).optional(),
    outputFormat: z.string().trim().min(1).max(2000).optional(),
    requirements: z.array(z.string().trim().min(1).max(1000)).min(1).max(15),
    constraints: z.array(z.string().trim().min(1).max(1000)).min(1).max(15).optional(),
    examples: z.array(ExampleSchema).min(1).max(10).optional(),
    notes: z.array(z.string().trim().min(1).max(1000)).min(1).max(10).optional(),
  })
  .strict();

const QuestionExplanationSchema = z
  .object({
    summary: z.string().trim().min(1).max(4000),
    intuition: z.string().trim().min(1).max(4000).optional(),
    approach: z.string().trim().min(1).max(6000).optional(),
    steps: z.array(z.string().trim().min(1).max(1000)).min(1).max(20).optional(),
    examples: z.array(ExampleSchema).min(1).max(10),
    complexity: z
      .object({
        time: z.string().min(1).max(200).optional(),
        space: z.string().min(1).max(200).optional(),
        notes: z.string().min(1).max(1000).optional(),
      })
      .strict()
      .optional(),
    commonMistakes: z.array(z.string().trim().min(1).max(1000)).min(1).max(15).optional(),
    keyConcepts: z.array(z.string().trim().min(1).max(200)).min(1).max(20),
  })
  .strict();

const SharedQuestionBase = z.object({
  id: z.string().min(1),
  topicId: z.string().min(1),
  type: z.enum(["query", "debug-query", "dml-check", "mcq-single", "mcq-multi", "fill-blank", "predict-output"]),
  difficulty: z.enum(["easy", "medium", "hard"]),
  title: z.string().min(1),
  description: QuestionDescriptionSchema,
  datasetId: z.string().min(1),
  hints: z.array(z.string()).min(1),
  explanation: QuestionExplanationSchema,
  points: z.number().positive(),
});

const PackQuestionFileSchema = z.object({
  version: z.number().int().positive(),
  datasetId: z.string().min(1).optional(),
  topics: z.array(z.object({ id: z.string().min(1), title: z.string().min(1), order: z.number().int() })).optional(),
  questions: z.array(SharedQuestionBase).min(1),
});

let errorCount = 0;

function validateFile(filePath, schema, unwrapQuestions = false) {
  const data = JSON.parse(readFileSync(filePath, "utf8"));
  if (unwrapQuestions) {
    if (!Array.isArray(data)) {
      console.error(`FAIL ${filePath}: expected array`);
      errorCount += 1;
      return;
    }
    for (const [idx, item] of data.entries()) {
      const res = schema.safeParse(item);
      if (!res.success) {
        console.error(`FAIL ${filePath}[${idx}]:`, res.error.issues[0]);
        errorCount += 1;
      }
    }
    return;
  }
  const res = schema.safeParse(data);
  if (!res.success) {
    console.error(`FAIL ${filePath}:`, res.error.issues[0]);
    errorCount += 1;
  }
}

const sharedQuestionsDir = resolve("packages/shared/content/questions");
for (const file of readdirSync(sharedQuestionsDir).sort()) {
  if (file.endsWith(".json")) {
    validateFile(resolve(sharedQuestionsDir, file), SharedQuestionBase, true);
  }
}

for (const docsFile of ["docs/data/sql/sql-basics.json", "docs/data/sql/sql-advanced.json"]) {
  validateFile(resolve(docsFile), PackQuestionFileSchema, false);
}

const notesPack = JSON.parse(readFileSync(resolve("docs/data/sql/sql-notes.json"), "utf8"));
const NotesSchema = z.object({
  version: z.number().int().positive(),
  notes: z.array(z.object({ id: z.string().min(1), title: z.string().min(1), category: z.string().min(1), content: z.string().min(1) })).min(1),
});
const notesRes = NotesSchema.safeParse(notesPack);
if (!notesRes.success) {
  console.error("FAIL docs/data/sql/sql-notes.json:", notesRes.error.issues[0]);
  errorCount += 1;
}

if (errorCount > 0) {
  process.exit(1);
}
console.log("All shared question files and docs content packs validated successfully.");
