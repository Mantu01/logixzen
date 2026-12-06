import {
  PACK_BASE_URL,
  type OfficialResourceFile,
} from "@/shared/resources";

type ResourceLevel = "Beginner" | "Advanced" | "Complete";
export type ResourceTrackKind = "practice" | "notes";

export interface PracticeResourcePair {
  databaseFile: OfficialResourceFile;
  datasetId: string;
  questionsFile: OfficialResourceFile;
}

export interface OfficialResource {
  id: string;
  title: string;
  kind: ResourceTrackKind;
  level: ResourceLevel;
  summary: string;
  databaseCount: number;
  questionCount: number;
  tracks: PracticeResourcePair[] | null;
  notesFile?: OfficialResourceFile;
  requiredDatasetIds: string[];
  topics: string[] | null;
}

export async function fetchResourceFile(
  file: OfficialResourceFile,
): Promise<string> {
  if (typeof window !== "undefined" && window.logixzen?.resources?.fetch) {
    try {
      return await window.logixzen.resources.fetch(file);
    } catch (error) {
      const raw = error instanceof Error ? error.message : String(error);
      throw new Error(
        raw.replace(/^Error invoking remote method '[^']+':\s*(?:Error:\s*)?/i, ""),
      );
    }
  }
  let response: Response;
  try {
    response = await fetch(`${PACK_BASE_URL}/${file}`, {
      cache: "no-store",
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Could not download ${file} from GitHub: ${detail}. Check your internet connection or import a local file.`,
    );
  }
  if (!response.ok) {
    throw new Error(
      `Could not download ${file} from GitHub (HTTP ${response.status}). Check your connection or import a local file.`,
    );
  }
  return response.text();
}

export const BASICS_TOPICS = [
  "select-filtering",
  "joins-aggregates",
  "null-semantics",
  "data-modification",
];

export const ADVANCED_TOPICS = [
  "window-functions",
  "subqueries-ctes",
  "self-joins",
  "set-operations",
];

export const OFFICIAL_RESOURCES: OfficialResource[] = [
  {
    id: "sql-basics",
    title: "Basic SQL",
    kind: "practice",
    level: "Beginner",
    summary:
      "Installs the single School SQL database (`school-db.sql`) and 6 beginner exercises built specifically on its schema.",
    databaseCount: 1,
    questionCount: 6,
    tracks: [
      {
        databaseFile: "school-db.sql",
        datasetId: "school",
        questionsFile: "sql-basics.json",
      },
    ],
    requiredDatasetIds: ["school"],
    topics: BASICS_TOPICS,
  },
  {
    id: "sql-advanced",
    title: "Advanced & Interview SQL",
    kind: "practice",
    level: "Advanced",
    summary:
      "Installs the single Company SQL database (`company-db.sql`) and 6 window, CTE, self-join, and set-operation challenges.",
    databaseCount: 1,
    questionCount: 6,
    tracks: [
      {
        databaseFile: "company-db.sql",
        datasetId: "company",
        questionsFile: "sql-advanced.json",
      },
    ],
    requiredDatasetIds: ["company"],
    topics: ADVANCED_TOPICS,
  },
  {
    id: "sql-complete",
    title: "SQL Practice Complete",
    kind: "practice",
    level: "Complete",
    summary:
      "Installs both School and Company databases (one `.sql` per DB) together with all 12 curated SQL practice questions.",
    databaseCount: 2,
    questionCount: 12,
    tracks: [
      {
        databaseFile: "school-db.sql",
        datasetId: "school",
        questionsFile: "sql-basics.json",
      },
      {
        databaseFile: "company-db.sql",
        datasetId: "company",
        questionsFile: "sql-advanced.json",
      },
    ],
    requiredDatasetIds: ["school", "company"],
    topics: null,
  },
  {
    id: "sql-notes",
    title: "SQL Study Notes",
    kind: "notes",
    level: "Complete",
    summary:
      "6 concise reference guides covering query execution order, NULL logic, joins, CTEs, window ranking, and constraints.",
    databaseCount: 0,
    questionCount: 0,
    tracks: null,
    notesFile: "sql-notes.json",
    requiredDatasetIds: [],
    topics: null,
  },
];
