import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { DatasetSchema, TopicSchema, QuestionSchema, QuestionDescriptionSchema } from "../src/content/schemas";
import type { Dataset, Question, Topic, QuestionDescription, QuestionExplanation } from "../src/content/schemas";
import { checkSafety, validateConsistency } from "../src/content/validators";

const validDescription: QuestionDescription = {
  summary: "Retrieve every column and row from the `students` table.",
  tables: ["students"],
  outputFormat: "All columns from `students` in default row order.",
  requirements: ["Select all columns from `students` using `SELECT *`."],
};

const validExplanation: QuestionExplanation = {
  summary: "SELECT * retrieves all columns from students.",
  examples: [
    {
      title: "Full table read",
      input: "SELECT * FROM students;",
      output: "All student rows",
      explanation: "Reads every column defined on the table.",
    },
  ],
  keyConcepts: ["SELECT", "Projection"],
};

describe("DatasetSchema", () => {
  it("validates a correct dataset", () => {
    const dataset = {
      id: "school",
      name: "School Management",
      description: "A school database",
      setupSql: "CREATE TABLE students (id INTEGER PRIMARY KEY, name TEXT);",
      tables: [
        {
          name: "students",
          columns: [
            { name: "id", type: "INTEGER", primaryKey: true },
            { name: "name", type: "TEXT" },
          ],
        },
      ],
    };
    const result = DatasetSchema.safeParse(dataset);
    expect(result.success).toBe(true);
  });

  it("rejects missing id", () => {
    const dataset = { name: "School", description: "desc", setupSql: "SELECT 1", tables: [] };
    expect(DatasetSchema.safeParse(dataset).success).toBe(false);
  });

  it("rejects empty tables", () => {
    const dataset = { id: "x", name: "x", description: "x", setupSql: "SELECT 1", tables: [] };
    expect(DatasetSchema.safeParse(dataset).success).toBe(false);
  });
});

describe("TopicSchema", () => {
  it("validates a correct topic", () => {
    const topic = { id: "select-basics", title: "SELECT Basics", order: 0 };
    expect(TopicSchema.safeParse(topic).success).toBe(true);
  });

  it("rejects missing order", () => {
    const topic = { id: "x", title: "X" };
    expect(TopicSchema.safeParse(topic).success).toBe(false);
  });
});

describe("QuestionDescriptionSchema", () => {
  it("rejects plain string description", () => {
    expect(QuestionDescriptionSchema.safeParse("Write a query").success).toBe(false);
  });

  it("rejects description without requirements", () => {
    expect(QuestionDescriptionSchema.safeParse({ summary: "Select students" }).success).toBe(false);
  });
});

describe("QuestionSchema", () => {
  it("validates a query question with structured description and explanation", () => {
    const q = {
      id: "select-001",
      topicId: "select-basics",
      type: "query",
      difficulty: "easy",
      title: "Select All",
      description: validDescription,
      datasetId: "school",
      hints: ["Use SELECT"],
      solutionSql: "SELECT * FROM students;",
      explanation: validExplanation,
      tags: ["select"],
      points: 10,
      validation: { mode: "result-match" },
      testCases: [{ id: "tc-1", expected: { type: "fromSolution" } }],
    };
    expect(QuestionSchema.safeParse(q).success).toBe(true);
  });

  it("validates an mcq-single question", () => {
    const q = {
      id: "mcq-001",
      topicId: "select-basics",
      type: "mcq-single",
      difficulty: "easy",
      title: "What is SELECT?",
      description: validDescription,
      datasetId: "school",
      hints: ["Think about SQL"],
      explanation: {
        summary: "SELECT retrieves data.",
        examples: [{ input: "SELECT id FROM students;", output: "Lists ids" }],
        keyConcepts: ["SELECT"],
      },
      tags: ["select"],
      points: 10,
      options: [{ id: "a", text: "Retrieves data" }, { id: "b", text: "Deletes data" }],
      correctOptionId: "a",
      validation: { mode: "mcq" },
      testCases: [{ id: "tc-1", expected: { type: "literal", columns: ["r"], rows: [["c"]] } }],
    };
    expect(QuestionSchema.safeParse(q).success).toBe(true);
  });

  it("rejects removed explanation fields (code, edgeCases, references)", () => {
    const q = {
      id: "select-002",
      topicId: "select-basics",
      type: "query",
      difficulty: "easy",
      title: "Select All",
      description: validDescription,
      datasetId: "school",
      hints: ["Use SELECT"],
      solutionSql: "SELECT * FROM students;",
      explanation: {
        ...validExplanation,
        code: "SELECT 1;",
      },
      tags: [],
      points: 10,
      validation: { mode: "result-match" },
      testCases: [{ id: "tc-1", expected: { type: "fromSolution" } }],
    };
    expect(QuestionSchema.safeParse(q).success).toBe(false);
  });

  it("rejects invalid question type", () => {
    const q = {
      id: "x",
      topicId: "t",
      type: "invalid-type",
      difficulty: "easy",
      title: "T",
      description: validDescription,
      datasetId: "d",
      hints: ["h"],
      explanation: validExplanation,
      tags: [],
      points: 10,
      validation: { mode: "result-match" },
      testCases: [{ id: "tc-1", expected: { type: "fromSolution" } }],
    };
    expect(QuestionSchema.safeParse(q).success).toBe(false);
  });

  it("validates all bundled shared question files", () => {
    const questionsDir = join(__dirname, "../content/questions");
    const files = readdirSync(questionsDir).filter((f) => f.endsWith(".json"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const items = JSON.parse(readFileSync(join(questionsDir, file), "utf-8")) as unknown[];
      for (const item of items) {
        const parsed = QuestionSchema.safeParse(item);
        if (!parsed.success) {
          throw new Error(`Invalid question in ${file}: ${parsed.error.message}`);
        }
      }
    }
  });
});

describe("checkSafety", () => {
  it("allows safe SQL", () => {
    const result = checkSafety("SELECT * FROM students;");
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual([]);
  });

  it("blocks ATTACH", () => {
    const result = checkSafety("ATTACH DATABASE 'evil.db' AS evil;");
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
  });

  it("blocks LOAD_EXTENSION", () => {
    const result = checkSafety("LOAD_EXTENSION evil;");
    expect(result.valid).toBe(false);
  });
});

function makeQueryQuestion(overrides: Partial<Extract<Question, { type: "query" }>>): Question {
  return {
    id: "q1",
    topicId: "select-basics",
    type: "query",
    difficulty: "easy",
    title: "T",
    description: validDescription,
    datasetId: "school",
    hints: ["h"],
    explanation: validExplanation,
    tags: [],
    points: 10,
    solutionSql: "SELECT 1;",
    validation: {
      mode: "result-match",
      columnNamesMatter: false,
      columnOrderMatters: false,
      orderMatters: true,
      floatTolerance: 0.001,
      caseSensitiveStrings: false,
    },
    testCases: [{ id: "tc-1", expected: { type: "fromSolution" }, hidden: false }],
    ...overrides,
  };
}

describe("validateConsistency", () => {
  it("passes when all references are valid", () => {
    const datasets: Dataset[] = [{ id: "school", name: "School", description: "desc", setupSql: "SELECT 1", tables: [] }];
    const topics: Topic[] = [{ id: "select-basics", title: "Select Basics", order: 0 }];
    const questions: Question[] = [makeQueryQuestion({})];
    const result = validateConsistency(questions, datasets, topics);
    expect(result.valid).toBe(true);
  });

  it("flags invalid dataset reference", () => {
    const datasets: Dataset[] = [];
    const topics: Topic[] = [{ id: "t1", title: "T", order: 0 }];
    const questions: Question[] = [makeQueryQuestion({ topicId: "t1", datasetId: "nonexistent" })];
    const result = validateConsistency(questions, datasets, topics);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.type === "invalid-dataset-reference")).toBe(true);
  });

  it("flags duplicate question IDs", () => {
    const datasets: Dataset[] = [{ id: "d", name: "D", description: "d", setupSql: "S", tables: [] }];
    const topics: Topic[] = [{ id: "t1", title: "T", order: 0 }];
    const questions: Question[] = [
      makeQueryQuestion({ id: "dup", topicId: "t1", datasetId: "d" }),
      makeQueryQuestion({ id: "dup", topicId: "t1", datasetId: "d" }),
    ];
    const result = validateConsistency(questions, datasets, topics);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.type === "duplicate-id")).toBe(true);
  });
});
