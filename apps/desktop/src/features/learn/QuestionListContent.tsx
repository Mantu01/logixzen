"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, ChevronLeft, Plus, Search, Trash2 } from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { WorkspaceSwitcher } from "@/components/learn/WorkspaceSwitcher";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@logixzen/ui/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useSqlStore } from "@/sql/useSqlStore";
import { dialectLabel } from "@/shared/dialect-sql";
import { cn } from "@logixzen/ui/lib/utils";
import {
  DEFAULT_WORKSPACE_ID,
  UNCATEGORIZED,
  questionsInCategory,
  workspaceCategories,
  type QuestionCategory,
} from "@/lib/categories";
import type { Question, Topic } from "@logixzen/shared/content";

type ListSource =
  | { kind: "topic"; id: string }
  | { kind: "category"; id: string };

const TYPE_LABELS: Record<Question["type"], string> = {
  query: "SQL",
  "debug-query": "DEBUG",
  "dml-check": "DML",
  "predict-output": "OUTPUT",
  "mcq-single": "MCQ",
  "mcq-multi": "MULTI",
  "fill-blank": "BLANK",
};

export function QuestionListContent({
  source,
}: {
  source: ListSource;
}): React.ReactElement {
  const allQuestions = usePackStore((state) => state.questions);
  const topics = usePackStore((state) => state.topics);
  const allCategories = usePackStore((state) => state.categories);
  const activeWorkspaceId =
    usePackStore((state) => state.activeWorkspaceId) || DEFAULT_WORKSPACE_ID;
  const questionWorkspace = usePackStore((state) => state.questionWorkspace);
  const assignments = usePackStore((state) => state.questionCategory);
  const setQuestionCategory = usePackStore(
    (state) => state.setQuestionCategory,
  );
  const databases = usePackStore((state) => state.databases);
  const hydrated = usePackStore((state) => state.hydrated);
  const addQuestion = usePackStore((state) => state.addQuestion);
  const removeQuestion = usePackStore((state) => state.removeQuestion);
  const activeDialect = useSqlStore((state) => state.activeDialect);

  const questions = useMemo(
    () =>
      allQuestions.filter(
        (q) =>
          (questionWorkspace[q.id] ?? DEFAULT_WORKSPACE_ID) ===
          activeWorkspaceId,
      ),
    [allQuestions, questionWorkspace, activeWorkspaceId],
  );
  const categories = useMemo(
    () => workspaceCategories(allCategories, activeWorkspaceId),
    [allCategories, activeWorkspaceId],
  );
  const solved = useProgressStore((state) => state.solvedQuestions);
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<
    "all" | "easy" | "medium" | "hard"
  >("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unsolved">("all");

  const sourceQuestions = useMemo(
    () =>
      source.kind === "topic"
        ? questions.filter((question) => question.topicId === source.id)
        : questionsInCategory(questions, assignments, source.id),
    [questions, source, assignments],
  );

  const difficultyCounts = useMemo(() => {
    const counts = { all: sourceQuestions.length, easy: 0, medium: 0, hard: 0 };
    for (const q of sourceQuestions) {
      counts[q.difficulty] += 1;
    }
    return counts;
  }, [sourceQuestions]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return sourceQuestions.filter((question) => {
      if (difficulty !== "all" && question.difficulty !== difficulty)
        return false;
      if (statusFilter === "unsolved" && solved.has(question.id))
        return false;
      if (term === "") return true;
      return (
        question.title.toLowerCase().includes(term) ||
        question.description.toLowerCase().includes(term) ||
        question.tags.some((tag) => tag.toLowerCase().includes(term))
      );
    });
  }, [sourceQuestions, search, difficulty, statusFilter, solved]);

  const solvedCount = sourceQuestions.filter((question) =>
    solved.has(question.id),
  ).length;
  const pct =
    sourceQuestions.length === 0
      ? 0
      : Math.round((solvedCount / sourceQuestions.length) * 100);

  const title =
    source.kind === "topic"
      ? topicTitle(topics, source.id)
      : categoryTitle(categories, source.id);

  return (
    <PageShell
      title={title}
      subtitle={
        hydrated
          ? `${solvedCount}/${sourceQuestions.length} solved (${pct}%) · ${dialectLabel(activeDialect)}`
          : undefined
      }
      backHref="/learn"
      breadcrumbs={[{ label: "Practice", href: "/learn" }, { label: title }]}
      actions={
        <div className="flex items-center gap-2">
          <WorkspaceSwitcher />
          <NewQuestionDialog
            source={source}
            databases={databases}
            onAdd={(newQ) =>
              addQuestion(
                newQ,
                source.kind === "category" && source.id !== UNCATEGORIZED
                  ? source.id
                  : null,
              )
            }
          />
          <Button asChild variant="outline" size="sm" className="h-7 border-border text-[11px]">
            <Link href="/learn">
              <ChevronLeft data-icon="inline-start" />
              {source.kind === "topic" ? "All topics" : "All categories"}
            </Link>
          </Button>
        </div>
      }
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-5 py-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-dim" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search questions or tags"
              aria-label="Search questions"
              className="h-8 w-64 pl-8"
            />
          </div>
          <div className="flex border border-border bg-surface">
            {(["all", "easy", "medium", "hard"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setDifficulty(value)}
                className={cn(
                  "flex h-8 items-center gap-1.5 px-2.5 text-[11px] capitalize transition-colors",
                  difficulty === value
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                <span>{value}</span>
                <span className="numeric font-mono text-[9.5px] opacity-70">
                  {difficultyCounts[value]}
                </span>
              </button>
            ))}
          </div>
          <div className="flex border border-border bg-surface">
            {(["all", "unsolved"] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={cn(
                  "h-8 px-2.5 text-[11px] capitalize transition-colors",
                  statusFilter === value
                    ? "bg-accent text-accent-foreground"
                    : "text-muted-dim hover:bg-surface-hover hover:text-foreground",
                )}
              >
                {value}
              </button>
            ))}
          </div>
        </div>

        {sourceQuestions.length === 0 && hydrated ? (
          <p className="border border-border bg-surface px-4 py-10 text-center text-[12.5px] text-muted-dim">
            No questions here yet.{" "}
            <Link
              href="/import/resources"
              className="text-primary hover:underline"
            >
              Browse resources
            </Link>{" "}
            or create a question with New Question above.
          </p>
        ) : visible.length === 0 && hydrated ? (
          <p className="border border-border bg-surface px-4 py-10 text-center text-[12.5px] text-muted-dim">
            No questions match the current filters.
          </p>
        ) : null}

        {visible.length > 0 ? (
          <div className="divide-y divide-border border border-border bg-surface">
            {visible.map((question, index) => (
              <QuestionRow
                key={question.id}
                question={question}
                index={index}
                source={source}
                solved={solved.has(question.id)}
                categories={categories}
                currentCategoryId={assignments[question.id] ?? UNCATEGORIZED}
                onMoveCategory={(categoryId) =>
                  setQuestionCategory(
                    question.id,
                    categoryId === UNCATEGORIZED ? null : categoryId,
                  )
                }
                onDelete={() => removeQuestion(question.id)}
              />
            ))}
          </div>
        ) : null}
      </div>
    </PageShell>
  );
}

function topicTitle(topics: Topic[], id: string): string {
  return (
    topics.find((topic) => topic.id === id)?.title ?? id.replace(/[-_]+/g, " ")
  );
}

function categoryTitle(
  categories: Array<{ id: string; name: string }>,
  id: string,
): string {
  if (id === UNCATEGORIZED) return "Uncategorised";
  return categories.find((category) => category.id === id)?.name ?? "Category";
}

function QuestionRow({
  question,
  index,
  source,
  solved,
  categories,
  currentCategoryId,
  onMoveCategory,
  onDelete,
}: {
  question: Question;
  index: number;
  source: ListSource;
  solved: boolean;
  categories: QuestionCategory[];
  currentCategoryId: string;
  onMoveCategory: (categoryId: string) => void;
  onDelete: () => void;
}): React.ReactElement {
  const practiceHref = `/learn/practice?${
    source.kind === "category" ? `category=${source.id}&` : ""
  }topic=${question.topicId}&q=${question.id}`;

  return (
    <div className="group flex min-h-13 items-center gap-3 px-4 py-2 transition-colors hover:bg-surface-hover">
      <Link
        href={practiceHref}
        className="flex min-w-0 flex-1 items-center gap-3"
      >
        <span
          className={cn(
            "numeric flex size-6 shrink-0 items-center justify-center border font-mono text-[10px]",
            solved
              ? "border-success/40 bg-success/10 text-success"
              : "border-border text-muted-dim",
          )}
        >
          {solved ? <Check className="size-3.5" /> : index + 1}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-foreground">
            {question.title}
          </span>
          <span className="block truncate text-[10.5px] text-muted-dim">
            {question.tags.join(" · ")}
          </span>
        </span>
        <span className="hidden shrink-0 border border-border bg-surface-alt px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-muted-dim sm:inline">
          {TYPE_LABELS[question.type]}
        </span>
        <span
          className={cn(
            "shrink-0 border px-1.5 py-px text-[9.5px] font-medium uppercase tracking-wider",
            question.difficulty === "easy" && "border-success/40 text-success",
            question.difficulty === "medium" && "border-warning/40 text-warning",
            question.difficulty === "hard" && "border-error/40 text-error",
          )}
        >
          {question.difficulty}
        </span>
        <span className="numeric w-11 shrink-0 text-right font-mono text-[10.5px] text-muted-dim">
          {question.points} pts
        </span>
      </Link>
      {categories.length > 0 ? (
        <Select value={currentCategoryId} onValueChange={onMoveCategory}>
          <SelectTrigger
            aria-label={`Category for ${question.title}`}
            className="h-6 w-28 border-border bg-surface-alt px-1.5 text-[10.5px] opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value={UNCATEGORIZED}>Uncategorised</SelectItem>
              {categories.map((cat) => (
                <SelectItem key={cat.id} value={cat.id}>
                  {cat.name}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      ) : null}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Delete question ${question.title}`}
            onClick={(event) => {
              event.stopPropagation();
              onDelete();
            }}
            className="flex size-6 shrink-0 items-center justify-center text-muted-dim opacity-0 transition-opacity hover:text-error group-hover:opacity-100"
          >
            <Trash2 className="size-3" />
          </button>
        </TooltipTrigger>
        <TooltipContent>Delete question</TooltipContent>
      </Tooltip>
    </div>
  );
}

function NewQuestionDialog({
  source,
  databases,
  onAdd,
}: {
  source: ListSource;
  databases: Array<{ id: string; name: string }>;
  onAdd: (q: Question) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">(
    "easy",
  );
  const [points, setPoints] = useState(10);
  const [datasetId, setDatasetId] = useState(databases[0]?.id ?? "school");
  const [solutionSql, setSolutionSql] = useState("");
  const [tagsInput, setTagsInput] = useState("sql");

  const save = (): void => {
    if (title.trim().length === 0) return;
    const id = `user-q-${Date.now()}`;
    const topicId = source.kind === "topic" ? source.id : "custom";
    const tags = tagsInput
      .split(/[,·]+/)
      .map((item) => item.trim())
      .filter((item) => item.length > 0);

    const question: Question = {
      id,
      topicId,
      type: "query",
      difficulty,
      title: title.trim(),
      description: description.trim(),
      datasetId: datasetId || databases[0]?.id || "school",
      points,
      tags: tags.length > 0 ? tags : ["sql"],
      hints: ["Inspect the table structure in Schema to plan your query."],
      explanation: "",
      solutionSql: solutionSql.trim(),
      validation: {
        mode: "result-match",
        columnNamesMatter: false,
        columnOrderMatters: false,
        orderMatters: true,
        floatTolerance: 0.001,
        caseSensitiveStrings: false,
      },
      testCases: [
        {
          id: `${id}-tc-1`,
          expected: { type: "fromSolution" },
          hidden: false,
        },
      ],
    };

    onAdd(question);
    setOpen(false);
    setTitle("");
    setDescription("");
    setSolutionSql("");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="h-7 text-[11px]">
          <Plus data-icon="inline-start" />
          New question
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg p-0">
        <DialogHeader className="border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="text-[13px]">Create Question</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 p-4">
          <div className="flex flex-col gap-1">
            <label className="section-label">Title</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Find Active Students"
              className="h-8"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <label className="section-label">Difficulty</label>
              <Select
                value={difficulty}
                onValueChange={(v) =>
                  setDifficulty(v as "easy" | "medium" | "hard")
                }
              >
                <SelectTrigger size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value="easy">Easy</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="hard">Hard</SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <label className="section-label">Points</label>
              <Input
                type="number"
                value={points}
                onChange={(e) => setPoints(Number(e.target.value) || 10)}
                className="h-8"
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="section-label">Database</label>
              <Select value={datasetId} onValueChange={setDatasetId}>
                <SelectTrigger size="sm">
                  <SelectValue placeholder="Database" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {databases.map((db) => (
                      <SelectItem key={db.id} value={db.id}>
                        {db.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="section-label">Description</label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Question statement or prompt..."
              rows={3}
              className="text-[12px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="section-label">Reference Solution SQL</label>
            <Textarea
              value={solutionSql}
              onChange={(e) => setSolutionSql(e.target.value)}
              placeholder="SELECT * FROM students WHERE status = 'Active';"
              rows={3}
              className="font-mono text-[11.5px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <label className="section-label">Tags (comma-separated)</label>
            <Input
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="sql, select, filter"
              className="h-8"
            />
          </div>
        </div>
        <DialogFooter className="border-t border-border px-4 py-2.5">
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={title.trim().length === 0}
            onClick={save}
          >
            Save question
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
