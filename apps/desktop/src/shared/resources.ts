export type OfficialResourceKind = "databases" | "questions" | "notes";

export const PACK_BASE_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/data";

export const OFFICIAL_RESOURCE_FILES: Record<OfficialResourceKind, string> = {
  databases: "sample-databases.sql",
  questions: "sample-questions.json",
  notes: "sample-notes.json",
};

export function isOfficialResourceKind(
  value: unknown,
): value is OfficialResourceKind {
  return (
    value === "databases" || value === "questions" || value === "notes"
  );
}
