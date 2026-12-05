import {
  OFFICIAL_RESOURCE_FILES,
  PACK_BASE_URL,
  type OfficialResourceKind,
} from "@/shared/resources";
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

export async function fetchResourceFile(
  kind: Exclude<PackKind, "bundle">,
): Promise<string> {
  const resourceKind = kind as OfficialResourceKind;
  if (typeof window !== "undefined" && window.logixzen?.resources?.fetch) {
    try {
      return await window.logixzen.resources.fetch(resourceKind);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      throw new Error(
        raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, ""),
      );
    }
  }
  const fileName = OFFICIAL_RESOURCE_FILES[resourceKind];
  let response: Response;
  try {
    response = await fetch(`${PACK_BASE_URL}/${fileName}`, {
      cache: "no-store",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not download ${fileName}: ${detail}. Check your internet connection or import a local file.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `Could not download ${fileName} (HTTP ${response.status}). Check your connection or import a local file.`,
    );
  }
  return response.text();
}

export const BASICS_TOPICS = [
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

export const INTERVIEW_TOPICS = [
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
