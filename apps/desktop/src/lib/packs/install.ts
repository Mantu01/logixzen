import { ZERO_COUNTS } from "@/lib/categories";
import { buildDatasetFromSql, dbNameFromSql } from "@/lib/dataset-from-sql";
import { errorMessage } from "@logixzen/ui/lib/utils";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePackStore, type InstallOutcome } from "@/stores/usePackStore";
import { fetchResourceFile, type OfficialResource } from "./official";
import { parsePackFile } from "./packs";
import type {
  Dataset,
  NotesPack,
  PackFile,
  PackIssue,
  PackKind,
  Question,
  QuestionsPack,
  Topic,
} from "./types";

export interface ResourceInstallResult extends InstallOutcome {
  tables: number;
}

export async function installResource(
  resource: OfficialResource,
): Promise<ResourceInstallResult> {
  const store = usePackStore.getState();

  if (resource.kind === "notes") {
    let notesText: string;
    try {
      notesText = await fetchResourceFile("notes");
    } catch (error) {
      return failure([{ path: "$", message: errorMessage(error) }]);
    }
    const noteFile = readPack<NotesPack>(notesText, "notes");
    if (noteFile.pack === null) return failure(noteFile.issues);
    const categoryFilter = toFilter(resource.noteCategories);
    const notes = noteFile.pack.notes.filter(
      (note) => categoryFilter === null || categoryFilter.has(note.category),
    );
    if (notes.length === 0) {
      return failure([{ path: "notes", message: `No notes matched ${resource.title}` }]);
    }
    const outcome = store.installContent({ notes });
    if (outcome.ok) store.markResourceInstalled(resource.id);
    return { ...outcome, tables: 0 };
  }

  let dbSql = "";
  let questionsText = "";
  try {
    [dbSql, questionsText] = await Promise.all([
      resource.includesDatabase ? fetchResourceFile("databases") : Promise.resolve(""),
      fetchResourceFile("questions"),
    ]);
  } catch (error) {
    return failure([{ path: "$", message: errorMessage(error) }]);
  }

  const questionFile = readPack<QuestionsPack>(questionsText, "questions");
  if (questionFile.pack === null) return failure(questionFile.issues);

  const topicFilter = toFilter(resource.topics);
  const questions: Question[] = questionFile.pack.questions.filter(
    (question) => topicFilter === null || topicFilter.has(question.topicId),
  );
  if (questions.length === 0) {
    return failure([
      { path: "questions", message: `No questions matched ${resource.title}` },
    ]);
  }
  const topics: Topic[] = (questionFile.pack.topics ?? []).filter(
    (topic) => topicFilter === null || topicFilter.has(topic.id),
  );

  const sqlState = useSqlStore.getState();
  let dataset: Dataset | null = null;
  if (resource.includesDatabase && dbSql.trim().length > 0) {
    try {
      dataset = await buildDatasetFromSql(
        dbNameFromSql(dbSql, "school"),
        dbSql,
        {
          dialect: sqlState.activeDialect,
          sourceDialect: "sqlite",
          sharedAcrossEngines: true,
          reset: false,
          syncEngine: sqlState.engineInstalled,
        },
      );
    } catch (error) {
      return failure([{ path: "databases", message: errorMessage(error) }]);
    }
  }

  const outcome = store.installContent({
    ...(dataset ? { databases: [dataset] } : {}),
    questions,
    topics,
  });
  if (!outcome.ok) return { ...outcome, tables: 0 };

  if (dataset && sqlState.engineInstalled) {
    await sqlState.activateDataset(dataset.id, { reset: false });
  }
  store.markResourceInstalled(resource.id);
  return { ...outcome, tables: dataset ? dataset.tables.length : 0 };
}

function failure(issues: PackIssue[]): ResourceInstallResult {
  return { ok: false, issues, counts: ZERO_COUNTS, tables: 0 };
}

function readPack<T extends PackFile>(
  text: string,
  kind: PackKind,
): { pack: T | null; issues: PackIssue[] } {
  const detected = parsePackFile(text);
  if (detected.kind !== kind) {
    return {
      pack: null,
      issues: [{ path: kind, message: `Expected a ${kind} file` }],
    };
  }
  if (!detected.result.ok || detected.result.data === null) {
    return { pack: null, issues: detected.result.issues };
  }
  return { pack: detected.result.data as T, issues: [] };
}

function toFilter(values: string[] | null): Set<string> | null {
  return values === null ? null : new Set(values);
}
