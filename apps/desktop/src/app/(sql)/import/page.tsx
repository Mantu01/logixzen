"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  FilePlus2,
  Package,
  Trash2,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { PageShell } from "@logixzen/ui/components/page-header";
import { Button } from "@logixzen/ui/components/ui/button";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@logixzen/ui/components/ui/dialog";
import { Input } from "@logixzen/ui/components/ui/input";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@logixzen/ui/components/ui/toggle-group";
import { InstallReport } from "@/components/packs/install-report";
import type { InstallStatus } from "@/components/packs/install-report";
import { OptionalAddonsSection } from "@/components/addons/optional-addons-section";
import { summarizePacks, usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import {
  parsePackFile,
  serializeNotesPack,
  serializeQuestionsPack,
} from "@/lib/packs/packs";
import type {
  BundlePack,
  DatabasePack,
  Dataset,
  Note,
  NotesPack,
  PackIssue,
  Question,
  QuestionsPack,
  Topic,
} from "@/lib/packs/types";
import { PACK_PROMPTS } from "@/lib/packs/prompts";
import { OFFICIAL_RESOURCES } from "@/lib/packs/official";
import {
  buildDatasetFromSql,
  dbNameFromSql,
  findDatasetByReference,
  looksDialectSpecificSql,
  prepareSqlScript,
} from "@/lib/dataset-from-sql";
import { saveTextFile } from "@/lib/save-file";
import { activeSubject } from "@/lib/subjects";
import { unwrapCodeFence } from "@/shared/format";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";
import type { InstallCounts } from "@/lib/categories";

const ACCEPT = ".sql,.txt,.json,application/json";

export default function ImportPage(): React.ReactElement {
  const packState = usePackStore();
  const [actionError, setActionError] = useState<string | null>(null);
  const summary = summarizePacks(packState);
  const missingDatasets = useMemo(
    () => findMissingDatasets(packState.databases, packState.questions),
    [packState.databases, packState.questions],
  );

  const runSave = (fileName: string, content: string, filters: Array<{ name: string; extensions: string[] }>) => {
    setActionError(null);
    void saveTextFile(fileName, content, filters).catch((err) =>
      setActionError(`Failed to save ${fileName}: ${errorMessage(err)}`),
    );
  };

  return (
    <PageShell
      title="Data Hub"
      subtitle="Install curated resources, bring your own content, and keep every reference consistent"
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-4 py-4">
        {actionError ? (
          <div className="border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-[11.5px] text-destructive">
            {actionError}
          </div>
        ) : null}
        <ResourceCta installed={packState.installedResources.length} />
        <OptionalAddonsSection />
        <ImportSection />
        <InstalledPanel
          summary={summary}
          missing={missingDatasets}
          onExportSql={() =>
            exportDatabasesSql((err) => setActionError(err))
          }
          onExportQuestions={() =>
            runSave(
              "logixzen-questions.json",
              serializeQuestionsPack(packState.topics, packState.questions),
              [{ name: "JSON", extensions: ["json"] }],
            )
          }
          onExportNotes={() =>
            runSave(
              "logixzen-notes.json",
              serializeNotesPack(packState.notes),
              [{ name: "JSON", extensions: ["json"] }],
            )
          }
          onClear={() => {
            setActionError(null);
            void useSqlStore
              .getState()
              .clearAllDatabases()
              .catch((err) => setActionError(`Failed to clear content: ${errorMessage(err)}`));
          }}
          canClear={
            packState.databases.length > 0 ||
            packState.questions.length > 0 ||
            packState.notes.length > 0
          }
        />
        <PromptSection />
      </div>
    </PageShell>
  );
}

function Section({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <section>
      <div className="mb-2">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <p className="mt-0.5 max-w-2xl text-[11.5px] text-muted-dim">
          {description}
        </p>
      </div>
      {children}
    </section>
  );
}

function ResourceCta({ installed }: { installed: number }): React.ReactElement {
  return (
    <div className="flex flex-col items-start justify-between gap-4 border border-primary/40 bg-primary/5 px-4 py-3.5 sm:flex-row sm:items-center">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <Package className="size-4 shrink-0 text-primary" />
          <h2 className="text-[13.5px] font-semibold">Install curated resources</h2>
        </div>
        <p className="mt-1 max-w-xl text-[11.5px] leading-relaxed text-muted">
          Download official study packs from GitHub. Practice tracks pair
          databases with graded SQL exercises, while Study Notes install
          independently.
        </p>
        <p className="numeric mt-1 text-[10.5px] text-muted-dim">
          {installed} of {OFFICIAL_RESOURCES.length} resources installed
        </p>
      </div>
      <Button asChild size="sm" className="shrink-0 gap-1.5">
        <Link href="/import/resources">
          Browse Resource Library <ArrowRight className="size-3.5" />
        </Link>
      </Button>
    </div>
  );
}

function InstalledPanel({
  summary,
  missing,
  onExportSql,
  onExportQuestions,
  onExportNotes,
  onClear,
  canClear,
}: {
  summary: ReturnType<typeof summarizePacks>;
  missing: Array<{ datasetId: string; count: number }>;
  onExportSql: () => void;
  onExportQuestions: () => void;
  onExportNotes: () => void;
  onClear: () => void;
  canClear: boolean;
}): React.ReactElement {
  const stats: Array<[string, number]> = [
    ["databases", summary.databases],
    ["questions", summary.questions],
    ["topics", summary.topics],
    ["notes", summary.notes],
  ];
  return (
    <Section
      title="Installed"
      description="Everything stored on this machine, with a reference check across all of it."
    >
      <div className="border border-border bg-surface">
        <div className="grid grid-cols-2 divide-x divide-y divide-border sm:grid-cols-4 sm:divide-y-0">
          {stats.map(([label, value]) => (
            <div key={label} className="px-3 py-2.5">
              <div className="numeric text-[17px] font-semibold leading-none">
                {value}
              </div>
              <div className="section-label mt-1">{label}</div>
            </div>
          ))}
        </div>
        <div className="border-t border-border px-3 py-2.5">
          {missing.length === 0 ? (
            <p className="flex items-center gap-1.5 text-[11.5px] text-success">
              <Check className="size-3.5" /> Every question resolves to an
              installed database.
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {missing.map((entry) => (
                <li
                  key={entry.datasetId}
                  className="flex items-center gap-1.5 text-[11.5px] text-warning"
                >
                  <AlertTriangle className="size-3.5 shrink-0" />
                  <span className="numeric">
                    {entry.count} question{entry.count === 1 ? "" : "s"}
                  </span>
                  reference dataset
                  <code className="border border-border bg-surface-alt px-1 font-mono text-[11px]">
                    {entry.datasetId}
                  </code>
                  which is not installed.
                </li>
              ))}
              <li className="pl-5 text-[11px] text-muted-dim">
                Install a resource that provides it, or drop in the matching
                {` ${activeSubject.scriptExtension} `}file below.
              </li>
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2.5">
          <span className="text-[10.5px] text-muted-dim">
            Content only — progress, points and streaks are never written into
            exported files.
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={summary.databases === 0}
              onClick={onExportSql}
            >
              <Download className="size-3.5" /> .sql
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={summary.questions === 0}
              onClick={onExportQuestions}
            >
              <Download className="size-3.5" /> Questions
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="gap-1.5"
              disabled={summary.notes === 0}
              onClick={onExportNotes}
            >
              <Download className="size-3.5" /> Notes
            </Button>
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-destructive hover:text-destructive"
                  disabled={!canClear}
                >
                  <Trash2 className="size-3.5" /> Clear all
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Remove all installed content?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This removes every database, question, topic and note
                    from this machine. Your progress is not affected.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    onClick={onClear}
                  >
                    Remove everything
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </div>
    </Section>
  );
}

function ImportSection(): React.ReactElement {
  const [status, setStatus] = useState<InstallStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const runEntries = useCallback(
    async (
      entries: Array<{
        name: string;
        text: string;
        expectedMode?: PasteMode;
        databaseName?: string;
      }>,
    ): Promise<boolean> => {
      if (entries.length === 0) return false;
      setBusy(true);
      setStatus(null);
      setMessage(null);
      try {
        const databases: Dataset[] = [];
        const questions: Question[] = [];
        const topics: Topic[] = [];
        const notes: Note[] = [];
        const issues: PackIssue[] = [];
        const sqlState = useSqlStore.getState();

        for (const entry of entries) {
          const cleanText = unwrapCodeFence(entry.text);
          const expected = entry.expectedMode ?? "auto";
          const asJson =
            expected === "questions" ||
            expected === "notes" ||
            (expected === "auto" && looksLikeJson(cleanText, entry.name));

          if (asJson) {
            const parsed = parsePackFile(cleanText);
            if (!parsed.result.ok || !parsed.result.data) {
              for (const issue of parsed.result.issues) {
                issues.push({
                  path: entries.length > 1 ? `${entry.name}: ${issue.path}` : issue.path,
                  message: issue.message,
                });
              }
              continue;
            }
            if (
              (expected === "questions" || expected === "notes") &&
              parsed.kind !== expected &&
              parsed.kind !== "bundle"
            ) {
              issues.push({
                path: expected,
                message: `Expected a ${expected} JSON pack, got ${parsed.kind}.`,
              });
              continue;
            }
            const data = parsed.result.data;
            if (parsed.kind === "databases") {
              databases.push(...(data as DatabasePack).datasets);
            } else if (parsed.kind === "questions") {
              const qp = data as QuestionsPack;
              questions.push(...qp.questions);
              if (qp.topics) topics.push(...qp.topics);
            } else if (parsed.kind === "notes") {
              notes.push(...(data as NotesPack).notes);
            } else {
              const bp = data as BundlePack;
              if (bp.datasets) databases.push(...bp.datasets);
              if (bp.questions) questions.push(...bp.questions);
              if (bp.topics) topics.push(...bp.topics);
              if (bp.notes) notes.push(...bp.notes);
            }
            continue;
          }

          try {
            const prepared = prepareSqlScript(cleanText);
            const fallbackName = entry.name.replace(/\.(sql|txt)$/i, "");
            const targetName =
              entry.databaseName?.trim() ||
              dbNameFromSql(cleanText, fallbackName);
            const dialectSpecific = looksDialectSpecificSql(
              prepared.cleanSql,
              sqlState.activeDialect,
            );
            const dataset = await buildDatasetFromSql(
              targetName,
              prepared.cleanSql,
              dialectSpecific
                ? {
                    engineId: sqlState.activeOptionId,
                    dialect: sqlState.activeDialect,
                    sourceDialect: sqlState.activeDialect,
                    sharedAcrossEngines: false,
                    syncEngine: sqlState.engineInstalled,
                  }
                : {
                    dialect: sqlState.activeDialect,
                    sourceDialect: "sqlite",
                    sharedAcrossEngines: true,
                    syncEngine: sqlState.engineInstalled,
                  },
            );
            databases.push(dataset);
          } catch (error) {
            issues.push({
              path: entries.length > 1 ? entry.name : "sql",
              message: errorMessage(error),
            });
          }
        }

        if (issues.length > 0) {
          setStatus({ ok: false, issues });
          return false;
        }

        const outcome = usePackStore.getState().installContent({
          ...(databases.length > 0 ? { databases } : {}),
          ...(topics.length > 0 ? { topics } : {}),
          ...(questions.length > 0 ? { questions } : {}),
          ...(notes.length > 0 ? { notes } : {}),
        });
        setStatus({ ok: outcome.ok, issues: outcome.issues });
        if (!outcome.ok) {
          return false;
        }
        if (databases.length > 0 && useSqlStore.getState().engineInstalled) {
          await useSqlStore.getState().activateDataset(databases[0]!.id);
          setMessage(`${describeCounts(outcome.counts)} — activated in the editor`);
        } else if (databases.length > 0) {
          setMessage(`${describeCounts(outcome.counts)} — connect an engine in Engines to query`);
        } else {
          setMessage(describeCounts(outcome.counts));
        }
        return true;
      } catch (error) {
        setStatus({ ok: false, issues: [{ path: "import", message: errorMessage(error) }] });
        return false;
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  const readFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;
      try {
        const entries = await Promise.all(
          files.map(async (file) => ({
            name: file.name,
            text: await file.text(),
          })),
        );
        await runEntries(entries);
      } catch {
        setStatus({
          ok: false,
          issues: [{ path: "file", message: "Failed to read one or more selected files." }],
        });
      }
    },
    [runEntries],
  );

  return (
    <Section
      title="Bring your own content"
      description={`Drop or browse one or multiple files together — e.g. a ${activeSubject.scriptExtension} database, a questions .json pack, or standalone notes .json. SQL scripts run against the live engine before storing.`}
    >
      <div
        role="button"
        tabIndex={0}
        aria-label="Import content files"
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          if (event.dataTransfer.files.length > 0) {
            void readFiles(event.dataTransfer.files);
          }
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            inputRef.current?.click();
          }
        }}
        className={cn(
          "flex h-28 cursor-pointer flex-col items-center justify-center gap-1.5 border border-dashed transition-colors",
          dragging
            ? "border-primary bg-primary/5"
            : "border-border bg-surface-alt/60 hover:border-primary/40",
          busy && "opacity-60",
        )}
      >
        {busy ? (
          <Spinner className="text-primary" />
        ) : (
          <Upload className="size-4 text-muted-dim" />
        )}
        <span className="text-[12px] font-medium">
          {busy
            ? "Validating content…"
            : "Drop one or more files here (.sql, .json)"}
        </span>
        <span className="text-[10.5px] text-muted-dim">
          or click to browse · {ACCEPT} · DB + questions or standalone packs
        </span>
      </div>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT}
        className="hidden"
        onChange={(event) => {
          if (event.target.files && event.target.files.length > 0) {
            void readFiles(event.target.files);
          }
          event.target.value = "";
        }}
      />
      <PasteImport
        busy={busy}
        status={status}
        onClearStatus={() => setStatus(null)}
        onSubmit={(entries) => runEntries(entries)}
      />
      <InstallReport status={status} message={message} />
    </Section>
  );
}

type PasteMode = "sql" | "questions" | "notes" | "auto";

const PASTE_PLACEHOLDERS: Record<PasteMode, string> = {
  sql: "CREATE TABLE departments (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL\n);\n\nCREATE TABLE students (\n  id INTEGER PRIMARY KEY,\n  name TEXT NOT NULL,\n  department_id INTEGER REFERENCES departments(id)\n);\n\nINSERT INTO departments (id, name) VALUES (1, 'Computer Science');\nINSERT INTO students (id, name, department_id) VALUES (1, 'Alice', 1);",
  questions: '{\n  "version": 3,\n  "datasetId": "school",\n  "topics": [\n    { "id": "select-basics", "title": "SELECT Basics", "order": 1 }\n  ],\n  "questions": [\n    {\n      "id": "q-1",\n      "type": "query",\n      "topicId": "select-basics",\n      "difficulty": "easy",\n      "title": "All students",\n      "description": {\n        "summary": "Return every column from `students` ordered by `id` ascending.",\n        "tables": ["students"],\n        "outputFormat": "All columns from `students`, ordered by `id ASC`.",\n        "requirements": [\n          "Select all columns from the `students` table.",\n          "Order result rows by `id` ascending."\n        ]\n      },\n      "datasetId": "school",\n      "hints": ["Use ORDER BY id."],\n      "explanation": {\n        "summary": "SELECT * reads every column in students, and ORDER BY id produces deterministic sorting.",\n        "examples": [\n          {\n            "title": "Ordered scan",\n            "input": "SELECT * FROM students ORDER BY id;",\n            "output": "Student rows ordered ascending by id"\n          }\n        ],\n        "keyConcepts": ["SELECT *", "ORDER BY"]\n      },\n      "points": 10,\n      "solutionSql": "SELECT * FROM students ORDER BY id;",\n      "validation": { "orderMatters": true }\n    }\n  ]\n}',
  notes: '{\n  "version": 3,\n  "notes": [\n    {\n      "id": "select-overview",\n      "title": "SELECT & Filtering",\n      "category": "Fundamentals",\n      "content": "# SELECT & Filtering\\n\\nUse `SELECT` with `WHERE` to filter matching rows."\n    }\n  ]\n}',
  auto: "Paste any pure SQL database script (.sql), Questions JSON, Notes JSON, or combined Bundle JSON...",
};

const PASTE_MODE_NOTES: Record<PasteMode, string> = {
  sql: "Paste pure SQL DDL & INSERT statements. Standard CREATE DATABASE / USE statements are extracted automatically.",
  questions: 'Accepts { "topics", "questions" }, { "questions" }, a JSON array [ ... ], or a single question object.',
  notes: 'Accepts { "notes" }, a JSON array [ ... ], or a single note object organized by "category".',
  auto: "Automatically detects SQL scripts, Questions JSON, Notes JSON, or combined bundle JSON.",
};

function PasteImport({
  busy,
  status,
  onClearStatus,
  onSubmit,
}: {
  busy: boolean;
  status: InstallStatus | null;
  onClearStatus: () => void;
  onSubmit: (
    entries: Array<{
      name: string;
      text: string;
      expectedMode: PasteMode;
      databaseName?: string;
    }>,
  ) => Promise<boolean>;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<PasteMode>("auto");
  const [databaseName, setDatabaseName] = useState("");
  const [text, setText] = useState("");

  const showsSqlDbInput =
    mode === "sql" ||
    (mode === "auto" &&
      text.trim().length > 0 &&
      !looksLikeJson(unwrapCodeFence(text), ""));

  const previewSummary = useMemo(() => {
    const clean = unwrapCodeFence(text);
    if (!clean) return null;
    const treatAsJson =
      mode === "questions" ||
      mode === "notes" ||
      (mode === "auto" && looksLikeJson(clean, ""));
    if (!treatAsJson) {
      const prepared = prepareSqlScript(clean);
      const dbLabel = databaseName.trim() || prepared.detectedName;
      return {
        ok: prepared.statementCount > 0,
        label:
          prepared.statementCount > 0
            ? `${prepared.statementCount} SQL statement${prepared.statementCount === 1 ? "" : "s"}${dbLabel ? ` · database "${dbLabel}"` : ""}`
            : "No SQL statements detected yet",
      };
    }
    const parsed = parsePackFile(clean);
    if (!parsed.result.ok || !parsed.result.data) {
      return {
        ok: false,
        label: parsed.result.issues[0]?.message ?? "Invalid JSON",
      };
    }
    if (
      (mode === "questions" || mode === "notes") &&
      parsed.kind !== mode &&
      parsed.kind !== "bundle"
    ) {
      return {
        ok: false,
        label: `Detected ${parsed.kind} pack instead of ${mode}`,
      };
    }
    if (parsed.kind === "questions") {
      const qp = parsed.result.data as QuestionsPack;
      return {
        ok: true,
        label: `Valid · ${qp.questions.length} question${qp.questions.length === 1 ? "" : "s"}${qp.topics?.length ? `, ${qp.topics.length} topic${qp.topics.length === 1 ? "" : "s"}` : ""}`,
      };
    }
    if (parsed.kind === "notes") {
      const np = parsed.result.data as NotesPack;
      return {
        ok: true,
        label: `Valid · ${np.notes.length} note${np.notes.length === 1 ? "" : "s"}`,
      };
    }
    if (parsed.kind === "databases") {
      const dp = parsed.result.data as DatabasePack;
      return {
        ok: true,
        label: `Valid · ${dp.datasets.length} database${dp.datasets.length === 1 ? "" : "s"}`,
      };
    }
    const bp = parsed.result.data as BundlePack;
    return {
      ok: true,
      label: `Valid bundle · ${bp.datasets?.length ?? 0} db · ${bp.questions?.length ?? 0} q · ${bp.notes?.length ?? 0} notes`,
    };
  }, [text, mode, databaseName]);

  const submit = async (): Promise<void> => {
    const ext =
      mode === "sql"
        ? "pasted.sql"
        : mode === "questions" || mode === "notes"
          ? "pasted.json"
          : "pasted.txt";
    const ok = await onSubmit([
      {
        name: ext,
        text,
        expectedMode: mode,
        ...(showsSqlDbInput && databaseName.trim()
          ? { databaseName: databaseName.trim() }
          : {}),
      },
    ]);
    if (ok) {
      setOpen(false);
      setText("");
      setDatabaseName("");
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setOpen(next);
        if (!next) onClearStatus();
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={() => onClearStatus()}
          className="mt-2 gap-1.5"
        >
          <ClipboardPaste className="size-3.5" /> Paste content instead
        </Button>
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[88vh] max-w-2xl flex-col gap-0 p-0"
        showCloseButton={false}
      >
        <div className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <DialogTitle className="text-[13px]">Paste SQL or JSON content</DialogTitle>
              <DialogDescription className="mt-0.5 text-[11px]">
                {PASTE_MODE_NOTES[mode]}
              </DialogDescription>
            </div>
            <ToggleGroup
              type="single"
              value={mode}
              onValueChange={(next) => {
                if (next) {
                  setMode(next as PasteMode);
                  onClearStatus();
                }
              }}
              className="border border-border bg-surface"
            >
              <ToggleGroupItem value="auto" className="h-6 px-2 text-[10.5px]">
                Auto
              </ToggleGroupItem>
              <ToggleGroupItem value="sql" className="h-6 px-2 text-[10.5px]">
                SQL
              </ToggleGroupItem>
              <ToggleGroupItem value="questions" className="h-6 px-2 text-[10.5px]">
                Questions
              </ToggleGroupItem>
              <ToggleGroupItem value="notes" className="h-6 px-2 text-[10.5px]">
                Notes
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          {showsSqlDbInput ? (
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-muted">
                Database name <span className="font-normal text-muted-dim">(optional — auto-detected from SQL if blank)</span>
              </label>
              <Input
                value={databaseName}
                onChange={(event) => setDatabaseName(event.target.value)}
                placeholder="e.g. university_db"
                className="h-8 text-[12px]"
              />
            </div>
          ) : null}
          <Textarea
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              if (status && !status.ok) onClearStatus();
            }}
            placeholder={PASTE_PLACEHOLDERS[mode]}
            className="min-h-[300px] flex-1 resize-none font-mono text-[12px]"
          />
          {previewSummary ? (
            <p
              className={cn(
                "text-[11px]",
                previewSummary.ok ? "text-muted" : "text-warning",
              )}
            >
              {previewSummary.label}
            </p>
          ) : null}
          {status && !status.ok ? (
            <InstallReport status={status} message={null} />
          ) : null}
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t border-border px-4 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={busy}
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={busy || text.trim().length === 0}
            onClick={() => void submit()}
          >
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {busy ? "Importing…" : "Validate & import"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PromptSection(): React.ReactElement {
  return (
    <Section
      title="Generate with AI"
      description="Copy an interactive prompt into ChatGPT, Claude, or Gemini — it will ask your topic, count, and preferences first before generating an import-ready pack."
    >
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        {(Object.keys(PACK_PROMPTS) as Array<keyof typeof PACK_PROMPTS>).map(
          (kind) => (
            <PromptCard key={kind} kind={kind} />
          ),
        )}
      </div>
    </Section>
  );
}

function PromptCard({
  kind,
}: {
  kind: keyof typeof PACK_PROMPTS;
}): React.ReactElement {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    },
    [],
  );

  const copy = useCallback(async () => {
    await navigator.clipboard.writeText(PACK_PROMPTS[kind]);
    setCopied(true);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setCopied(false);
    }, 1600);
  }, [kind]);

  return (
    <div className="flex flex-col border border-border bg-surface p-3 transition-colors hover:border-foreground/30">
      <div className="flex items-center gap-2">
        <FilePlus2 className="size-3.5 text-primary" />
        <span className="text-[12.5px] font-semibold capitalize">
          {kind} prompt
        </span>
      </div>
      <p className="mt-1 flex-1 text-[11px] leading-relaxed text-muted">
        {kind === "questions"
          ? "Asks for your topic, count, difficulty, types, and schema before generating Questions JSON."
          : kind === "databases"
            ? "Asks for your domain, database name, tables, and seed rows before generating pure .sql."
            : "Asks for your category, note count, depth, and examples before generating Notes JSON."}
      </p>
      <Button
        size="xs"
        variant="outline"
        className="mt-2.5 gap-1.5"
        onClick={() => void copy()}
      >
        {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
        {copied ? "Prompt copied" : "Copy prompt"}
      </Button>
    </div>
  );
}

function exportDatabasesSql(onError?: (message: string) => void): void {
  const store = usePackStore.getState();
  const header = (name: string, description: string): string =>
    `-- ============================== ${name} ==============================\n-- ${description}\n`;
  const body = store.databases
    .map(
      (dataset) =>
        `${header(dataset.name, dataset.description)}${dataset.setupSql.trim()}`,
    )
    .join("\n\n");
  void saveTextFile("logixzen-databases.sql", `${body}\n`, [
    { name: "SQL", extensions: ["sql"] },
  ]).catch((err) => onError?.(`Failed to export .sql: ${errorMessage(err)}`));
}

function looksLikeJson(text: string, fileName: string): boolean {
  if (fileName.toLowerCase().endsWith(".json")) return true;
  const trimmed = unwrapCodeFence(text).trimStart();
  return trimmed.startsWith("{") || trimmed.startsWith("[");
}

function describeCounts(counts: InstallCounts): string {
  const parts: string[] = [];
  if (counts.databases > 0) {
    parts.push(`${counts.databases} database${counts.databases === 1 ? "" : "s"}`);
  }
  if (counts.questions > 0) {
    parts.push(`${counts.questions} question${counts.questions === 1 ? "" : "s"}`);
  }
  if (counts.notes > 0) {
    parts.push(`${counts.notes} note${counts.notes === 1 ? "" : "s"}`);
  }
  return `${parts.join(" · ") || "Content"} installed`;
}

function findMissingDatasets(
  databases: Dataset[],
  questions: Question[],
): Array<{ datasetId: string; count: number }> {
  const counts = new Map<string, number>();
  for (const question of questions) {
    const isNonSqlQuiz =
      (question.type === "mcq-single" ||
        question.type === "mcq-multi" ||
        question.type === "fill-blank") &&
      question.datasetId === "general";
    if (isNonSqlQuiz) continue;
    if (findDatasetByReference(databases, question.datasetId)) continue;
    counts.set(question.datasetId, (counts.get(question.datasetId) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([datasetId, count]) => ({ datasetId, count }))
    .sort((a, b) => b.count - a.count);
}
