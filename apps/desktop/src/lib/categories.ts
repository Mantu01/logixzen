import type { SubjectId } from "@/lib/subjects";
import { slugify } from "@/shared/format";

export interface Workspace {
  id: string;
  name: string;
  subjectId: SubjectId;
}

export interface QuestionCategory {
  id: string;
  name: string;
  order: number;
  workspaceId?: string;
}

export const DEFAULT_WORKSPACE_ID = "sql-default";

export const DEFAULT_WORKSPACE: Workspace = {
  id: DEFAULT_WORKSPACE_ID,
  name: "SQL Practice",
  subjectId: "sql",
};

export interface InstallCounts {
  databases: number;
  questions: number;
  notes: number;
}

export const ZERO_COUNTS: InstallCounts = {
  databases: 0,
  questions: 0,
  notes: 0,
};

export const categorySlug = (name: string): string =>
  slugify(name, "category");

export function sortedCategories(
  categories: QuestionCategory[],
): QuestionCategory[] {
  return [...categories].sort(
    (a, b) => a.order - b.order || a.name.localeCompare(b.name),
  );
}

export function workspaceCategories(
  categories: QuestionCategory[],
  workspaceId: string,
): QuestionCategory[] {
  return sortedCategories(
    categories.filter(
      (category) => (category.workspaceId ?? DEFAULT_WORKSPACE_ID) === workspaceId,
    ),
  );
}
