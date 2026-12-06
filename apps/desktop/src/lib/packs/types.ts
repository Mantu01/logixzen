import type {
  Dataset,
  ExplanationComplexity,
  ExplanationExample,
  QuestionExplanation,
  Topic,
} from "@logixzen/shared/content";
import type { EngineDialect } from "@/shared/engines";

export type {
  Dataset,
  ExplanationComplexity,
  ExplanationExample,
  QuestionExplanation,
  Topic,
};

export type PackKind = "databases" | "questions" | "notes" | "bundle";

export type DialectSqlMap = Partial<Record<EngineDialect, string>>;

export type QuestionDifficulty = "easy" | "medium" | "hard";

export type QuestionType =
  | "query"
  | "debug-query"
  | "dml-check"
  | "mcq-single"
  | "mcq-multi"
  | "fill-blank"
  | "predict-output";

export interface ValidationConfig {
  orderMatters: boolean;
  columnNamesMatter: boolean;
  floatTolerance: number;
  caseSensitiveStrings: boolean;
}

export type TestCaseExpected =
  | { type: "fromSolution" }
  | { type: "literal"; columns: string[]; rows: unknown[][] };

export interface TestCase {
  id: string;
  description?: string;
  expected: TestCaseExpected;
  hidden?: boolean;
}

export interface McqOption {
  id: string;
  text: string;
}

export interface BaseQuestion {
  id: string;
  type: QuestionType;
  topicId: string;
  difficulty: QuestionDifficulty;
  title: string;
  description: string;
  datasetId: string;
  hints: string[];
  explanation: QuestionExplanation;
  points: number;
  validation: ValidationConfig;
  testCases?: TestCase[];
}

export interface QueryQuestion extends BaseQuestion {
  type: "query";
  solutionSql: string;
  dialects?: DialectSqlMap;
  verifySql?: string;
  verifyDialects?: DialectSqlMap;
  starterCode?: string;
}

export interface DebugQueryQuestion extends BaseQuestion {
  type: "debug-query";
  brokenQuery: string;
  solutionSql: string;
  dialects?: DialectSqlMap;
  verifySql?: string;
  verifyDialects?: DialectSqlMap;
}

export interface DmlCheckQuestion extends BaseQuestion {
  type: "dml-check";
  dmlStatement: string;
  dialects?: DialectSqlMap;
  verificationQuery: string;
  verifyDialects?: DialectSqlMap;
  expectedChanges: number;
}

export interface McqSingleQuestion extends BaseQuestion {
  type: "mcq-single";
  options: McqOption[];
  correctOptionId: string;
}

export interface McqMultiQuestion extends BaseQuestion {
  type: "mcq-multi";
  options: McqOption[];
  correctOptionIds: string[];
}

export interface FillBlankQuestion extends BaseQuestion {
  type: "fill-blank";
  blankTemplate: string;
  acceptedAnswers: Record<string, string[]>;
}

export interface PredictOutputQuestion extends BaseQuestion {
  type: "predict-output";
  expectedOutput: Record<string, string>[];
  solutionSql?: string;
  dialects?: DialectSqlMap;
}

export type Question =
  | QueryQuestion
  | DebugQueryQuestion
  | DmlCheckQuestion
  | McqSingleQuestion
  | McqMultiQuestion
  | FillBlankQuestion
  | PredictOutputQuestion;

export interface DatabasePack {
  version: number;
  datasets: Dataset[];
}

export interface QuestionsPack {
  version: number;
  datasetId?: string;
  topics?: Topic[];
  questions: Question[];
}

export interface Note {
  id: string;
  title: string;
  category: string;
  content: string;
}

export interface NotesPack {
  version: number;
  notes: Note[];
}

export interface BundlePack {
  version: number;
  datasets?: Dataset[];
  questions?: Question[];
  topics?: Topic[];
  notes?: Note[];
}

export type PackFile = DatabasePack | QuestionsPack | NotesPack | BundlePack;

export interface PackIssue {
  path: string;
  message: string;
}

export interface PackParseResult<T> {
  ok: boolean;
  data: T | null;
  issues: PackIssue[];
}

export interface PackSummary {
  databases: number;
  questions: number;
  topics: number;
  notes: number;
}
