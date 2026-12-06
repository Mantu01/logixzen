export const PACK_BASE_URL =
  "https://raw.githubusercontent.com/Mantu01/logixzen/main/docs/data/sql";

export const OFFICIAL_RESOURCE_FILES = [
  "school-db.sql",
  "company-db.sql",
  "sql-basics.json",
  "sql-advanced.json",
  "sql-notes.json",
] as const;

export type OfficialResourceFile = (typeof OFFICIAL_RESOURCE_FILES)[number];

export function isOfficialResourceFile(
  value: unknown,
): value is OfficialResourceFile {
  return (
    typeof value === "string" &&
    (OFFICIAL_RESOURCE_FILES as readonly string[]).includes(value)
  );
}
