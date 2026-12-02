import { useCallback, useState } from "react";
import { compareResults } from "@logixzen/shared/sql-engine";
import {
  adaptReferenceSqlForDialect,
  resolveAdaptedSetupSql,
} from "@/shared/dialect-sql";
import type { EngineDialect } from "@/shared/engines";
import type { SqlResult } from "@/shared/desktop-api";
import type { Question } from "@logixzen/shared/content";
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

function pickResult(results: SqlResult[]): SqlResult {
  const ok = results.filter((result) => result.error === undefined);
  const select = ok.filter(
    (result) => result.isSelect && result.columns.length > 0,
  );
  return select.at(-1) ?? ok.at(-1) ?? results[0] ?? EMPTY_RESULT;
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
      if (!dataset || window.logixzen === undefined) return [];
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
  return usePackStore.getState().databases.find((item) => item.id === question.datasetId) ?? null;
}

function resolvedRefSql(sql: string, activeDialect: EngineDialect): string {
  return activeDialect === "sqlite" ? sql : adaptReferenceSqlForDialect(sql, activeDialect);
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
          passed ? undefined : "Selected option is wrong.",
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
        passed ? undefined : `Blank ${index + 1} is wrong.`,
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

  const activeDialect = useSqlStore.getState().activeDialect;
  const setupSql = resolveAdaptedSetupSql(dataset.setupSql, dataset.dialect, activeDialect);

  if (question.type === "dml-check") {
    const trimmedAnswer = stripTrailingSemicolon(answer);
    if (trimmedAnswer.length === 0) {
      return failed("dml-empty", "Write a SQL statement before submitting.", started);
    }
    const verifySql = resolvedRefSql(question.verificationQuery, activeDialect).trim();
    const hasVerify = verifySql.length > 0;
    const runBatch = async (dml: string): Promise<SqlResult[]> =>
      bridge.database.isolatedRun(setupSql, hasVerify ? `${dml};\n${verifySql}` : dml);

    const userResults = await runBatch(trimmedAnswer);
    const failedStatement = userResults.find((result) => result.error !== undefined);
    const dmlPart = hasVerify ? userResults.slice(0, -1) : userResults;
    const affected = dmlPart.reduce((total, result) => total + result.rowsAffected, 0);

    let stateMatch = true;
    let stateMessage: string | undefined;
    if (failedStatement === undefined && affected === question.expectedChanges && hasVerify) {
      const refDml = stripTrailingSemicolon(resolvedRefSql(question.dmlStatement, activeDialect));
      const refResults = await runBatch(refDml);
      if (refResults.every((result) => result.error === undefined)) {
        const cmp = compareResults(pickResult(userResults), pickResult(refResults), {
          orderMatters: question.validation.orderMatters,
          columnNamesMatter: question.validation.columnNamesMatter,
          floatTolerance: question.validation.floatTolerance,
          caseSensitiveStrings: question.validation.caseSensitiveStrings,
        });
        stateMatch = cmp.match;
        stateMessage = cmp.message;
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
    const actualResults = await bridge.database.isolatedRun(setupSql, answer);
    const actualError = actualResults.find((result) => result.error !== undefined);
    if (actualError?.error !== undefined) {
      return {
        passed: false,
        testCases: [singleCase("output", "Predicted output", false, actualError.error)],
        pointsEarned: 0,
        totalTimeMs: performance.now() - started,
      };
    }
    const actual = pickResult(actualResults);
    const expectedColumns = Object.keys(question.expectedOutput[0] ?? {});
    const expected = buildLiteralResult(expectedColumns, question.expectedOutput);
    const comparison = compareResults(actual, expected, {
      orderMatters: question.validation.orderMatters,
      columnNamesMatter: false,
      floatTolerance: question.validation.floatTolerance,
      caseSensitiveStrings: question.validation.caseSensitiveStrings,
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

  const answerResults = await bridge.database.isolatedRun(setupSql, answer);
  const answerError = answerResults.find((result) => result.error !== undefined);
  const needsSolution = question.testCases.some(
    (testCase) => testCase.expected.type === "fromSolution",
  );
  const solutionResults =
    answerError === undefined && needsSolution
      ? await bridge.database.isolatedRun(
          setupSql,
          resolvedRefSql(question.solutionSql, activeDialect),
        )
      : null;
  const solutionError = solutionResults?.find((result) => result.error !== undefined);
  const actual = pickResult(answerResults);

  const cases: TestCaseResult[] = [];
  let anyFailed = false;
  for (const testCase of question.testCases) {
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
        comparison = compareResults(actual, pickResult(solutionResults!), {
          orderMatters: question.validation.orderMatters,
          columnNamesMatter: question.validation.columnNamesMatter,
          floatTolerance: question.validation.floatTolerance,
          caseSensitiveStrings: question.validation.caseSensitiveStrings,
        });
      }
    } else {
      const expected = buildLiteralResult(
        testCase.expected.columns,
        testCase.expected.rows,
      );
      comparison = compareResults(actual, expected, {
        orderMatters: question.validation.orderMatters,
        columnNamesMatter: question.validation.columnNamesMatter,
        floatTolerance: question.validation.floatTolerance,
        caseSensitiveStrings: question.validation.caseSensitiveStrings,
      });
    }

    if (!comparison.match) anyFailed = true;
    cases.push({
      id: testCase.id,
      label: testCase.hidden ? `${label} (hidden)` : label,
      passed: comparison.match,
      hidden: testCase.hidden,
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

function stripTrailingSemicolon(sql: string): string {
  return sql.trim().replace(/;+\s*$/, "");
}
