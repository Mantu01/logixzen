import { useCallback, useState } from "react";
import type { Dataset, Question } from "@logixzen/shared/content";
import { gradeQuestion } from "@logixzen/shared/practice";
import type { SqlResult } from "@logixzen/shared/sql-engine";
import { loadDatasetsCached } from "@/lib/content/clientLoaders";
import { WebSqlEngine } from "@/sql/WebSqlEngine";

export interface GradedTestCase {
  id: string;
  label: string;
  passed: boolean;
  hidden?: boolean;
  message?: string;
}

export interface GradeResult {
  passed: boolean;
  testCases: GradedTestCase[];
  pointsEarned: number;
  totalTimeMs: number;
}

async function resolveDataset(datasetId: string): Promise<Dataset> {
  try {
    const datasets = await loadDatasetsCached();
    const match = datasets.find((d) => d.id === datasetId);
    if (match) return match;
  } catch {
  }
  return {
    id: datasetId,
    name: datasetId,
    description: "",
    setupSql: "",
    tables: [],
  };
}

async function createEngineForDataset(setupSql: string): Promise<WebSqlEngine> {
  const engine = new WebSqlEngine();
  await engine.initialize(setupSql);
  return engine;
}

export function useGrading(question: Question): {
  grade: (answer: string, hintsUsed: number) => Promise<GradeResult>;
  runAnswer: (sql: string) => Promise<SqlResult[]>;
  isGrading: boolean;
} {
  const [isGrading, setIsGrading] = useState<boolean>(false);

  const runAnswer = useCallback(
    async (sql: string): Promise<SqlResult[]> => {
      setIsGrading(true);
      try {
        const dataset = await resolveDataset(question.datasetId);
        const engine = await createEngineForDataset(dataset.setupSql);
        try {
          return await engine.execute(sql);
        } finally {
          await engine.close();
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return [
          {
            columns: [],
            rows: [],
            rowsAffected: 0,
            error: message,
            statementIndex: 0,
            isSelect: false,
            executionTimeMs: 0,
          },
        ];
      } finally {
        setIsGrading(false);
      }
    },
    [question.datasetId],
  );

  const grade = useCallback(
    async (answer: string): Promise<GradeResult> => {
      const startTime = performance.now();
      setIsGrading(true);
      try {
        if (question.type === "mcq-single") {
          const passed = answer.trim() === question.correctOptionId;
          return {
            passed,
            testCases: [
              {
                id: "mcq-single",
                label: "Selected option matches answer",
                passed,
                message: passed ? undefined : "Selected option is incorrect",
              },
            ],
            pointsEarned: passed ? question.points : 0,
            totalTimeMs: performance.now() - startTime,
          };
        }

        if (question.type === "mcq-multi") {
          const chosen = new Set(answer.split(",").filter(Boolean));
          const expected = new Set(question.correctOptionIds);
          const passed =
            chosen.size === expected.size &&
            Array.from(expected).every((id) => chosen.has(id));
          return {
            passed,
            testCases: [
              {
                id: "mcq-multi",
                label: "Selected options match expected set",
                passed,
                message: passed
                  ? undefined
                  : `Expected ${question.correctOptionIds.length} correct option(s)`,
              },
            ],
            pointsEarned: passed ? question.points : 0,
            totalTimeMs: performance.now() - startTime,
          };
        }

        if (question.type === "fill-blank") {
          const positions = Object.keys(question.acceptedAnswers)
            .map(Number)
            .sort((a, b) => a - b);
          const parts = answer.split("|");
          const caseSensitive = question.validation.caseSensitiveStrings ?? false;
          const cases: GradedTestCase[] = positions.map((pos, idx) => {
            const raw = (parts[idx] ?? "").trim();
            const accepted = question.acceptedAnswers[String(pos)] ?? [];
            const ok = accepted.some((candidate) =>
              caseSensitive
                ? raw === candidate.trim()
                : raw.toLowerCase() === candidate.trim().toLowerCase(),
            );
            return {
              id: `blank-${idx + 1}`,
              label: `Blank ${idx + 1}`,
              passed: ok,
              message: ok ? undefined : "Filled value did not match expected answer",
            };
          });
          const passed = cases.every((c) => c.passed);
          return {
            passed,
            testCases: cases,
            pointsEarned: passed ? question.points : 0,
            totalTimeMs: performance.now() - startTime,
          };
        }

        const dataset = await resolveDataset(question.datasetId);
        const engine = await createEngineForDataset(dataset.setupSql);

        try {
          if (question.type === "dml-check") {
            const results = await engine.execute(answer);
            const firstErr = results.find((r) => r.error)?.error;
            if (firstErr) {
              return {
                passed: false,
                testCases: [
                  {
                    id: "dml-exec",
                    label: "Execute DML statement",
                    passed: false,
                    message: firstErr,
                  },
                ],
                pointsEarned: 0,
                totalTimeMs: performance.now() - startTime,
              };
            }
            const totalAffected = results.reduce(
              (sum, r) => sum + (r.rowsAffected ?? 0),
              0,
            );
            const passed = totalAffected === question.expectedChanges;
            return {
              passed,
              testCases: [
                {
                  id: "dml-changes",
                  label: `Affected rows (${question.expectedChanges} expected)`,
                  passed,
                  message: passed
                    ? undefined
                    : `Expected ${question.expectedChanges} row(s) changed, got ${totalAffected}`,
                },
              ],
              pointsEarned: passed ? question.points : 0,
              totalTimeMs: performance.now() - startTime,
            };
          }

          const graded = await gradeQuestion(answer, question, dataset, engine);
          const metaCases =
            "testCases" in question ? (question.testCases ?? []) : [];
          return {
            passed: graded.passed,
            testCases: graded.testResults.map((tr, idx) => {
              const meta = metaCases.find((m) => m.id === tr.id);
              return {
                id: tr.id,
                label: tr.description ?? meta?.description ?? `Test case ${idx + 1}`,
                passed: tr.passed,
                hidden: meta?.hidden ?? false,
                message: tr.message,
              };
            }),
            pointsEarned: graded.passed ? question.points : 0,
            totalTimeMs: performance.now() - startTime,
          };
        } finally {
          await engine.close();
        }
      } finally {
        setIsGrading(false);
      }
    },
    [question],
  );

  return { grade, runAnswer, isGrading };
}
