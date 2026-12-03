import type { PackKind } from "./types";

type ResourceLevel = "Beginner" | "Advanced" | "Complete";
export type ResourceTrackKind = "practice" | "notes";

export interface OfficialResource {
  id: string;
  title: string;
  kind: ResourceTrackKind;
  level: ResourceLevel;
  summary: string;
  includesDatabase: boolean;
  topics: string[] | null;
  noteCategories: string[] | null;
}

const PACK_BASE_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/data";

const OFFLINE_ERROR_MESSAGE =
  "Could not download resource pack. Check internet connection or import a local .sql/.json file below.";

const RESOURCE_FILES: Record<Exclude<PackKind, "bundle">, string> = {
  databases: "sample-databases.sql",
  questions: "sample-questions.json",
  notes: "sample-notes.json",
};

const BASICS_TOPICS = [
  "select-basics",
  "where-filters",
  "order-by",
  "aggregate-functions",
  "group-by",
  "joins",
  "string-functions",
  "date-functions",
  "null-handling",
  "dml",
  "ddl",
];

const INTERVIEW_TOPICS = [
  "subqueries",
  "set-operations",
  "window-functions",
  "cte",
  "index-constraints",
  "transactions",
  "advanced-select",
  "performance",
  "database-design",
  "real-world",
  "challenge",
];

export const OFFICIAL_RESOURCES: OfficialResource[] = [
  {
    id: "sql-basics",
    title: "Basic SQL",
    kind: "practice",
    level: "Beginner",
    summary:
      "School database + beginner practice tracks from SELECT basics and filtering through joins, dates, DML, and DDL.",
    includesDatabase: true,
    topics: BASICS_TOPICS,
    noteCategories: null,
  },
  {
    id: "sql-interview",
    title: "Interview SQL",
    kind: "practice",
    level: "Advanced",
    summary:
      "School database + advanced subqueries, window functions, CTEs, performance optimization, and interview challenges.",
    includesDatabase: true,
    topics: INTERVIEW_TOPICS,
    noteCategories: null,
  },
  {
    id: "sql-complete",
    title: "SQL Practice Complete",
    kind: "practice",
    level: "Complete",
    summary:
      "Full School database paired with every SQL topic and all 171 graded practice exercises.",
    includesDatabase: true,
    topics: null,
    noteCategories: null,
  },
  {
    id: "sql-notes",
    title: "SQL Study Notes",
    kind: "notes",
    level: "Complete",
    summary:
      "Standalone reference notes organized into categories covering syntax, joins, window functions, schema design, and query tuning.",
    includesDatabase: false,
    topics: null,
    noteCategories: null,
  },
];

export async function fetchResourceFile(
  kind: Exclude<PackKind, "bundle">,
): Promise<string> {
  const fileName = RESOURCE_FILES[kind];
  let response: Response;
  try {
    response = await fetch(`${PACK_BASE_URL}/${fileName}`, {
      cache: "no-store",
    });
  } catch {
    throw new Error(OFFLINE_ERROR_MESSAGE);
  }
  if (!response.ok) {
    throw new Error(`${OFFLINE_ERROR_MESSAGE} (HTTP ${response.status})`);
  }
  return response.text();
}
