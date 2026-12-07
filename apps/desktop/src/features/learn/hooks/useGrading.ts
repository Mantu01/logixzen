import { useCallback, useState } from "react";
import { findDatasetByReference } from "@/lib/dataset-from-sql";
import { compareSqlResults } from "@logixzen/shared/sql-engine";
import type { Question, TestCase } from "@/lib/packs/types";
import { resolveAdaptedSetupSql, resolveQuestionSql } from "@/shared/dialect-sql";
import type { SqlResult } from "@/shared/desktop-api";
import { BRIDGE_ERROR, NO_ENGINE_ERROR } from "@/shared/format";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePackStore } from "@/stores/usePackStore";

interface TestCaseResult {
  id: string;
  label: string;
  passed: boolean;
  hidden: boolean;
  message?: string;
}

export interface GradeResult {
  passed: boolean;
  testCases: TestCaseResult[];
  pointsEarned: number;
  totalTimeMs: number;
}

const EMPTY_RESULT: SqlResult = {
  columns: [],
  rows: [],
  rowsAffected: 0,
  statementIndex: 0,
  isSelect: false,
  executionTimeMs: 0,
};

function pickSelectResult(results: SqlResult[]): SqlResult | null {
  const ok = results.filter((result) => result.error === undefined);
  return ok.filter((result) => result.isSelect && result.columns.length > 0).at(-1) ?? null;
}

function buildLiteralResult(
  columns: string[],
  rows: Record<string, unknown>[] | unknown[][],
): SqlResult {
  return {
    ...EMPTY_RESULT,
    columns,
    rows: rows.map((row) => {
      const record: Record<string, unknown> = {};
      if (Array.isArray(row)) {
        columns.forEach((column, index) => {
          record[column] = row[index];
        });
      } else {
        for (const column of columns) record[column] = row[column];
      }
      return record;
    }),
    isSelect: true,
  };
}

function stripTrailingSemicolon(sql: string): string {
  return sql.trim().replace(/;+\s*$/, "");
}

function countStatements(sql: string): number {
  let count = 0;
  let inSingle = false;
  let currentHasToken = false;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i]!;
    if (inSingle) {
      if (ch === "'" && sql[i + 1] === "'") {
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      currentHasToken = true;
      continue;
    }
    if (ch === "-" && sql[i + 1] === "-") {
      const nl = sql.indexOf("\n", i + 2);
      i = nl === -1 ? sql.length : nl;
      continue;
    }
    if (ch === ";") {
      if (currentHasToken) count += 1;
      currentHasToken = false;
      continue;
    }
    if (!/\s/.test(ch)) currentHasToken = true;
  }
  if (currentHasToken) count += 1;
  return count;
}

export function useGrading(question: Question | null): {
  grade: (answer: string) => Promise<GradeResult>;
  isGrading: boolean;
  runAnswer: (answer: string) => Promise<SqlResult[]>;
} {
  const [isGrading, setIsGrading] = useState(false);

  const runAnswer = useCallback(
    async (answer: string): Promise<SqlResult[]> => {
      if (!useSqlStore.getState().engineInstalled) {
        return [{ ...EMPTY_RESULT, error: NO_ENGINE_ERROR }];
      }
      const dataset = findDataset(question);
      if (!dataset) {
        return [
          {
            ...EMPTY_RESULT,
            error: `Database "${question?.datasetId ?? ""}" is not installed.`,
          },
        ];
      }
      if (window.logixzen === undefined) return [];
      const activeDialect = useSqlStore.getState().activeDialect;
      const setupSql = resolveAdaptedSetupSql(dataset.setupSql, dataset.dialect, activeDialect);
      return window.logixzen.database.isolatedRun(setupSql, answer);
    },
    [question],
  );

  const grade = useCallback(
    async (answer: string): Promise<GradeResult> => {
      setIsGrading(true);
      const started = performance.now();
      try {
        return await gradeQuestion(question, answer, started);
      } finally {
        setIsGrading(false);
      }
    },
    [question],
  );

  return { grade, isGrading, runAnswer };
}

function findDataset(question: Question | null) {
  if (!question) return null;
  const preferredEngine = useSqlStore.getState().activeOptionId;
  return (
    findDatasetByReference(
      usePackStore.getState().databases,
      question.datasetId,
      preferredEngine,
    ) ?? null
  );
}

async function gradeQuestion(
  question: Question | null,
  answer: string,
  started: number,
): Promise<GradeResult> {
  if (!question) {
    return failed("no-question", "No question is loaded", started);
  }

  if (question.type === "mcq-single") {
    const passed = answer === question.correctOptionId;
    return {
      passed,
      testCases: [
        singleCase(
          "answer",
          "Correct option",
          passed,
          passed ? undefined : "The selected option is incorrect.",
        ),
      ],
      pointsEarned: passed ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  if (question.type === "mcq-multi") {
    const selected = new Set(answer.split(",").filter(Boolean));
    const correct = new Set(question.correctOptionIds);
    const passed =
      selected.size === correct.size &&
      Array.from(correct).every((id) => selected.has(id));
    return {
      passed,
      testCases: [
        singleCase(
          "answer",
          "Correct selection",
          passed,
          passed ? undefined : "Select every correct option, and only those.",
        ),
      ],
      pointsEarned: passed ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  if (question.type === "fill-blank") {
    const submitted = answer.split("|").map((part) => part.trim());
    const caseSensitive = question.validation.caseSensitiveStrings ?? false;
    const entries = Object.entries(question.acceptedAnswers).sort(
      ([left], [right]) => Number(left) - Number(right),
    );
    const cases = entries.map(([position, accepted], index) => {
      const value = submitted[index] ?? "";
      const passed = accepted.some((option) =>
        caseSensitive
          ? option.trim() === value
          : option.trim().toLowerCase() === value.toLowerCase(),
      );
      return singleCase(
        `blank-${position}`,
        `Blank ${index + 1}`,
        passed,
        passed ? undefined : `Blank ${index + 1} does not match an accepted answer.`,
      );
    });
    const passed = cases.every((testCase) => testCase.passed);
    return {
      passed,
      testCases: cases,
      pointsEarned: passed ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  if (!useSqlStore.getState().engineInstalled) {
    return failed("engine", NO_ENGINE_ERROR, started);
  }
  const dataset = findDataset(question);
  if (!dataset) {
    return failed(
      "dataset",
      `Dataset "${question.datasetId}" not found. Import the databases pack first.`,
      started,
    );
  }
  const bridge = window.logixzen;
  if (bridge === undefined) {
    return failed("bridge", BRIDGE_ERROR, started);
  }

  const trimmedAnswer = stripTrailingSemicolon(answer);
  if (trimmedAnswer.length === 0) {
    return failed("empty", "Write a SQL query before submitting.", started);
  }

  const activeDialect = useSqlStore.getState().activeDialect;
  const setupSql = resolveAdaptedSetupSql(dataset.setupSql, dataset.dialect, activeDialect);

  if (question.type === "dml-check") {
    const verifySql = stripTrailingSemicolon(
      resolveQuestionSql(question.verificationQuery, question.verifyDialects, activeDialect),
    );
    const verifyCount = verifySql.length > 0 ? countStatements(verifySql) : 0;
    const runBatch = async (dml: string): Promise<SqlResult[]> =>
      bridge.database.isolatedRun(setupSql, verifyCount > 0 ? `${dml};\n${verifySql}` : dml);

    const userResults = await runBatch(trimmedAnswer);
    const failedStatement = userResults.find((result) => result.error !== undefined);
    const dmlPart = verifyCount > 0 ? userResults.slice(0, -verifyCount) : userResults;
    const affected = dmlPart.reduce((total, result) => total + result.rowsAffected, 0);

    let stateMatch = true;
    let stateMessage: string | undefined;
    if (failedStatement === undefined && affected === question.expectedChanges && verifyCount > 0) {
      const refDml = stripTrailingSemicolon(
        resolveQuestionSql(question.dmlStatement, question.dialects, activeDialect),
      );
      const refResults = await runBatch(refDml);
      const refFailed = refResults.find((result) => result.error !== undefined);
      if (refFailed) {
        stateMatch = false;
        stateMessage = `Reference check failed: ${refFailed.error}`;
      } else {
        const actualVerify = pickSelectResult(userResults.slice(-verifyCount));
        const expectedVerify = pickSelectResult(refResults.slice(-verifyCount));
        if (!actualVerify || !expectedVerify) {
          stateMatch = false;
          stateMessage = "Verification query did not return a tabular result.";
        } else {
          const cmp = compareSqlResults(actualVerify, expectedVerify, question.validation);
          stateMatch = cmp.match;
          stateMessage = cmp.message;
        }
      }
    }

    const passed =
      failedStatement === undefined &&
      affected === question.expectedChanges &&
      stateMatch;
    return {
      passed,
      testCases: [
        singleCase(
          "rows-affected",
          `Affects ${question.expectedChanges} rows`,
          passed,
          failedStatement?.error ??
            stateMessage ??
            (passed
              ? undefined
              : `Expected ${question.expectedChanges} affected rows, got ${affected}.`),
        ),
      ],
      pointsEarned: passed ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  if (question.type === "predict-output") {
    const actualResults = await bridge.database.isolatedRun(setupSql, trimmedAnswer);
    const actualError = actualResults.find((result) => result.error !== undefined);
    if (actualError?.error !== undefined) {
      return {
        passed: false,
        testCases: [singleCase("output", "Predicted output", false, actualError.error)],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const actual = pickSelectResult(actualResults);
    if (!actual) {
      return {
        passed: false,
        testCases: [
          singleCase(
            "output",
            "Predicted output",
            false,
            "Write a SELECT query that outputs the predicted result.",
          ),
        ],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const expectedColumns = Object.keys(question.expectedOutput[0] ?? {});
    const expected = buildLiteralResult(expectedColumns, question.expectedOutput);
    const comparison = compareSqlResults(actual, expected, {
      ...question.validation,
      columnNamesMatter: false,
    });
    return {
      passed: comparison.match,
      testCases: [
        singleCase("output", "Predicted output", comparison.match, comparison.message),
      ],
      pointsEarned: comparison.match ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  const refSql = stripTrailingSemicolon(
    resolveQuestionSql(question.solutionSql, question.dialects, activeDialect),
  );
  const verifySql = question.verifySql
    ? stripTrailingSemicolon(
        resolveQuestionSql(question.verifySql, question.verifyDialects, activeDialect),
      )
    : "";

  if (verifySql.length > 0) {
    const verifyCount = countStatements(verifySql);
    const userBatch = await bridge.database.isolatedRun(setupSql, `${trimmedAnswer};\n${verifySql}`);
    const userError = userBatch.find((result) => result.error !== undefined);
    if (userError?.error !== undefined) {
      return {
        passed: false,
        testCases: [singleCase("verify", "Verifies resulting database state", false, userError.error)],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const refBatch = await bridge.database.isolatedRun(setupSql, `${refSql};\n${verifySql}`);
    const refError = refBatch.find((result) => result.error !== undefined);
    if (refError?.error !== undefined) {
      return {
        passed: false,
        testCases: [
          singleCase("verify", "Verifies resulting database state", false, `Reference solution failed: ${refError.error}`),
        ],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const actualVerify = pickSelectResult(userBatch.slice(-verifyCount));
    const expectedVerify = pickSelectResult(refBatch.slice(-verifyCount));
    if (!actualVerify || !expectedVerify) {
      return {
        passed: false,
        testCases: [
          singleCase("verify", "Verifies resulting database state", false, "State verification produced no query result."),
        ],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const comparison = compareSqlResults(actualVerify, expectedVerify, question.validation);
    return {
      passed: comparison.match,
      testCases: [
        singleCase(
          "verify",
          "Verifies resulting database state",
          comparison.match,
          comparison.message,
        ),
      ],
      pointsEarned: comparison.match ? question.points : 0,
      totalTimeMs: performance.now() - started,
    };
  }

  const testCases: TestCase[] =
    question.testCases && question.testCases.length > 0
      ? question.testCases
      : [{ id: "tc-1", description: "Matches reference result", expected: { type: "fromSolution" } }];

  const answerResults = await bridge.database.isolatedRun(setupSql, trimmedAnswer);
  const answerError = answerResults.find((result) => result.error !== undefined);
  const needsSolution = testCases.some((testCase) => testCase.expected.type === "fromSolution");
  const solutionResults =
    answerError === undefined && needsSolution
      ? await bridge.database.isolatedRun(setupSql, refSql)
      : null;
  const solutionError = solutionResults?.find((result) => result.error !== undefined);
  const actualSelect = pickSelectResult(answerResults);

  const cases: TestCaseResult[] = [];
  let anyFailed = false;
  for (const testCase of testCases) {
    const label = testCase.description ?? `Case ${testCase.id}`;
    let comparison: { match: boolean; message?: string };

    if (answerError !== undefined) {
      comparison = { match: false, message: answerError.error };
    } else if (testCase.expected.type === "fromSolution") {
      if (solutionError !== undefined) {
        comparison = {
          match: false,
          message: `Reference solution failed: ${solutionError.error}`,
        };
      } else {
        const expectedSelect = pickSelectResult(solutionResults!);
        if (!expectedSelect) {
          comparison = { match: false, message: "Reference solution produced no SELECT result." };
        } else if (!actualSelect) {
          comparison = { match: false, message: "Expected a SELECT query returning rows." };
        } else {
          comparison = compareSqlResults(actualSelect, expectedSelect, question.validation);
        }
      }
    } else if (!actualSelect) {
      comparison = { match: false, message: "Expected a SELECT query returning rows." };
    } else {
      const expected = buildLiteralResult(
        testCase.expected.columns,
        testCase.expected.rows,
      );
      comparison = compareSqlResults(actualSelect, expected, question.validation);
    }

    if (!comparison.match) anyFailed = true;
    cases.push({
      id: testCase.id,
      label: testCase.hidden ? `${label} (hidden)` : label,
      passed: comparison.match,
      hidden: Boolean(testCase.hidden),
      message: comparison.match ? undefined : comparison.message,
    });
  }

  const passed = !anyFailed;
  return {
    passed,
    testCases: cases,
    pointsEarned: passed ? question.points : 0,
    totalTimeMs: performance.now() - started,
  };
}

function singleCase(
  id: string,
  label: string,
  passed: boolean,
  message?: string,
): TestCaseResult {
  return {
    id,
    label,
    passed,
    hidden: false,
    message: passed ? undefined : message,
  };
}

function failed(id: string, message: string, started: number): GradeResult {
  return {
    passed: false,
    testCases: [singleCase(id, "Setup", false, message)],
    pointsEarned: 0,
    totalTimeMs: performance.now() - started,
  };
}
