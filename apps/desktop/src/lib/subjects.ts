export type SubjectId = "sql";

interface SubjectDefinition {
  id: SubjectId;
  label: string;
  shortLabel: string;
  summary: string;
  routePrefix: string;
  href: string;
  scriptExtension: string;
}

const SQL_SUBJECT: SubjectDefinition = {
  id: "sql",
  label: "SQL Workbench",
  shortLabel: "SQL",
  summary:
    "Query, aggregate and shape real datasets across SQLite, PostgreSQL, MySQL, and SQL Server.",
  routePrefix: "/playground",
  href: "/playground",
  scriptExtension: ".sql",
};

export const activeSubject = {
  id: SQL_SUBJECT.id,
  label: SQL_SUBJECT.label,
  shortLabel: SQL_SUBJECT.shortLabel,
  scriptExtension: SQL_SUBJECT.scriptExtension,
  href: SQL_SUBJECT.href,
};
