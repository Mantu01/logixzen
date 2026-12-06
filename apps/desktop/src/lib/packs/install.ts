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
    const notesFile = resource.notesFile;
    if (!notesFile) {
      return failure([{ path: "notes", message: `No file mapped for ${resource.title}` }]);
    }
    let notesText: string;
    try {
      notesText = await fetchResourceFile(notesFile);
    } catch (error) {
      return failure([{ path: "$", message: errorMessage(error) }]);
    }
    const parsed = readPack<NotesPack>(notesText, "notes");
    if (parsed.pack === null) return failure(parsed.issues);
    if (parsed.pack.notes.length === 0) {
      return failure([{ path: "notes", message: `No notes found in ${resource.title}` }]);
    }
    const outcome = store.installContent({ notes: parsed.pack.notes });
    if (outcome.ok) store.markResourceInstalled(resource.id);
    return { ...outcome, tables: 0 };
  }

  const pairs = resource.tracks ?? [];
  if (pairs.length === 0) {
    return failure([{ path: "$", message: `No tracks defined for ${resource.title}` }]);
  }

  let fetched: Array<{ dbSql: string; questionsText: string; expectedDbId: string }>;
  try {
    fetched = await Promise.all(
      pairs.map(async (pair) => {
        const [dbSql, questionsText] = await Promise.all([
          fetchResourceFile(pair.databaseFile),
          fetchResourceFile(pair.questionsFile),
        ]);
        return {
          dbSql,
          questionsText,
          expectedDbId: pair.datasetId,
        };
      }),
    );
  } catch (error) {
    return failure([{ path: "$", message: errorMessage(error) }]);
  }

  const sqlState = useSqlStore.getState();
  const datasets: Dataset[] = [];
  const allQuestions: Question[] = [];
  const allTopics: Topic[] = [];

  for (const item of fetched) {
    const questionFile = readPack<QuestionsPack>(item.questionsText, "questions");
    if (questionFile.pack === null) return failure(questionFile.issues);

    let dataset: Dataset;
    try {
      dataset = await buildDatasetFromSql(
        dbNameFromSql(item.dbSql, item.expectedDbId),
        item.dbSql,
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

    const questions = questionFile.pack.questions.map((question) => ({
      ...question,
      datasetId: question.datasetId || dataset.id,
    }));
    const missingDb = questions.find((q) => q.datasetId !== dataset.id);
    if (missingDb) {
      return failure([
        {
          path: "questions",
          message: `Question "${missingDb.id}" requires database "${missingDb.datasetId}" which does not match "${dataset.id}"`,
        },
      ]);
    }

    datasets.push(dataset);
    allQuestions.push(...questions);
    if (questionFile.pack.topics) {
      allTopics.push(...questionFile.pack.topics);
    }
  }

  if (allQuestions.length === 0) {
    return failure([
      { path: "questions", message: `No questions found in ${resource.title}` },
    ]);
  }

  const outcome = store.installContent({
    databases: datasets,
    questions: allQuestions,
    topics: allTopics,
  });
  if (!outcome.ok) return { ...outcome, tables: 0 };

  if (datasets.length > 0 && sqlState.engineInstalled) {
    await sqlState.activateDataset(datasets[0]!.id, { reset: false });
  }
  store.markResourceInstalled(resource.id);
  const totalTables = datasets.reduce((sum, ds) => sum + ds.tables.length, 0);
  return { ...outcome, tables: totalTables };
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
