"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, Eye, Plus, Search, Trash2, XCircle } from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { LoadingState } from "@logixzen/ui/components/ui/spinner";
import { Button } from "@logixzen/ui/components/ui/button";
import { Input } from "@logixzen/ui/components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@logixzen/ui/components/ui/input-group";
import { Label } from "@logixzen/ui/components/ui/label";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import { DEFAULT_WORKSPACE_ID } from "@/lib/categories";
import { formatQuestionDescription } from "@logixzen/shared/content";
import type { Question, Topic } from "@/lib/packs/types";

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
  topicId,
}: {
  topicId: string;
}): React.ReactElement {
  const allQuestions = usePackStore((state) => state.questions);
  const topics = usePackStore((state) => state.topics);
  const activeWorkspaceId =
    usePackStore((state) => state.activeWorkspaceId) || DEFAULT_WORKSPACE_ID;
  const questionWorkspace = usePackStore((state) => state.questionWorkspace);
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
  const solved = useProgressStore((state) => state.solvedQuestions);
  const revealedSolutions = useProgressStore((state) => state.revealedSolutions);
  const attemptedQuestions = useProgressStore(
    (state) => state.attemptedQuestions,
  );
  const [search, setSearch] = useState("");
  const [difficulty, setDifficulty] = useState<
    "all" | "easy" | "medium" | "hard"
  >("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "unsolved">("all");

  const topicQuestions = useMemo(
    () => questions.filter((question) => question.topicId === topicId),
    [questions, topicId],
  );

  const difficultyCounts = useMemo(() => {
    const counts = { all: topicQuestions.length, easy: 0, medium: 0, hard: 0 };
    for (const q of topicQuestions) {
      counts[q.difficulty] += 1;
    }
    return counts;
  }, [topicQuestions]);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    return topicQuestions.filter((question) => {
      if (difficulty !== "all" && question.difficulty !== difficulty)
        return false;
      if (statusFilter === "unsolved" && solved.has(question.id))
        return false;
      if (term === "") return true;
      return (
        question.title.toLowerCase().includes(term) ||
        formatQuestionDescription(question.description)
          .toLowerCase()
          .includes(term)
      );
    });
  }, [topicQuestions, search, difficulty, statusFilter, solved]);

  const solvedCount = topicQuestions.filter((question) =>
    solved.has(question.id),
  ).length;
  const pct =
    topicQuestions.length === 0
      ? 0
      : Math.round((solvedCount / topicQuestions.length) * 100);

  const title = topicTitle(topics, topicId);

  if (!hydrated) {
    return <LoadingState />;
  }

  return (
    <PageShell
      title={title}
      subtitle={`${solvedCount}/${topicQuestions.length} solved (${pct}%) · ${dialectLabel(activeDialect)}`}
      backHref="/learn"
      breadcrumbs={[{ label: "Practice", href: "/learn" }, { label: title }]}
      actions={
        <NewQuestionDialog
          topicId={topicId}
          databases={databases}
          onAdd={(newQ) => addQuestion(newQ)}
        />
      }
    >
      <div className="mx-auto flex max-w-5xl flex-col gap-4 px-5 py-5">
        <div className="flex flex-wrap items-center gap-2">
          <InputGroup className="w-full sm:w-64">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search questions"
              aria-label="Search questions"
            />
          </InputGroup>
          <ToggleGroup
            type="single"
            value={difficulty}
            onValueChange={(next) => {
              if (next) setDifficulty(next as "all" | "easy" | "medium" | "hard");
            }}
            className="bg-surface"
          >
            {(["all", "easy", "medium", "hard"] as const).map((value) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="flex h-8 items-center gap-1.5 px-2.5 text-[11px] capitalize"
              >
                <span>{value}</span>
                <span className="numeric font-mono text-[9.5px] opacity-70">
                  {difficultyCounts[value]}
                </span>
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <ToggleGroup
            type="single"
            value={statusFilter}
            onValueChange={(next) => {
              if (next) setStatusFilter(next as "all" | "unsolved");
            }}
            className="bg-surface"
          >
            {(["all", "unsolved"] as const).map((value) => (
              <ToggleGroupItem
                key={value}
                value={value}
                className="h-8 px-2.5 text-[11px] capitalize"
              >
                {value}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        {topicQuestions.length === 0 && hydrated ? (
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
                solved={solved.has(question.id)}
                assisted={Boolean(solved.get(question.id)?.assisted)}
                penaltyPoints={revealedSolutions.get(question.id)?.penaltyPoints}
                failedAttempts={attemptedQuestions.get(question.id)?.attempts}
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

function QuestionRow({
  question,
  index,
  solved,
  assisted,
  penaltyPoints,
  failedAttempts,
  onDelete,
}: {
  question: Question;
  index: number;
  solved: boolean;
  assisted?: boolean;
  penaltyPoints?: number;
  failedAttempts?: number;
  onDelete: () => void;
}): React.ReactElement {
  const practiceHref = `/learn/practice?topic=${question.topicId}&q=${question.id}`;
  const revealedUnsolved = !solved && typeof penaltyPoints === "number";
  const failedUnsolved =
    !solved && !revealedUnsolved && typeof failedAttempts === "number" && failedAttempts > 0;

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
              : revealedUnsolved
                ? "border-error/40 bg-error/10 text-error"
                : failedUnsolved
                  ? "border-warning/40 bg-warning/10 text-warning"
                  : "border-border text-muted-dim",
          )}
        >
          {solved ? (
            <Check className="size-3.5" />
          ) : revealedUnsolved ? (
            <Eye className="size-3" />
          ) : failedUnsolved ? (
            <XCircle className="size-3" />
          ) : (
            index + 1
          )}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium text-foreground">
            {question.title}
          </span>
        </span>
        {revealedUnsolved ? (
          <span className="numeric hidden shrink-0 border border-error/40 bg-error/10 px-1.5 py-px font-mono text-[9.5px] font-medium text-error sm:inline">
            −{penaltyPoints} pts · solution viewed
          </span>
        ) : failedUnsolved ? (
          <span className="numeric hidden shrink-0 border border-warning/40 bg-warning/10 px-1.5 py-px font-mono text-[9.5px] text-warning sm:inline">
            {failedAttempts} failed
          </span>
        ) : assisted ? (
          <span className="hidden shrink-0 border border-border bg-surface-alt px-1.5 py-px font-mono text-[9px] uppercase tracking-wider text-muted-dim sm:inline">
            assisted
          </span>
        ) : null}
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
  topicId,
  databases,
  onAdd,
}: {
  topicId: string;
  databases: Array<{ id: string; name: string }>;
  onAdd: (q: Question) => void;
}): React.ReactElement {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [requirementsText, setRequirementsText] = useState("");
  const [outputFormat, setOutputFormat] = useState("");
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">(
    "easy",
  );
  const [pointsText, setPointsText] = useState("10");
  const [datasetId, setDatasetId] = useState("");
  const [solutionSql, setSolutionSql] = useState("");
  const [summary, setSummary] = useState("");
  const [exampleOutput, setExampleOutput] = useState("");
  const [keyConceptsText, setKeyConceptsText] = useState("SQL, SELECT");

  const resolvedDatasetId =
    datasetId && databases.some((db) => db.id === datasetId)
      ? datasetId
      : (databases[0]?.id ?? "school");

  const save = (): void => {
    if (title.trim().length === 0) return;
    const id = `user-q-${crypto.randomUUID()}`;
    const resolvedTopicId = topicId || "custom";
    const parsedPoints = Number(pointsText);
    const points =
      Number.isFinite(parsedPoints) && parsedPoints > 0
        ? Math.round(parsedPoints)
        : 10;

    const keyConcepts = keyConceptsText
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const trimmedPrompt =
      description.trim() || `Write a SQL query against ${resolvedDatasetId} for "${title.trim()}".`;
    const parsedRequirements = requirementsText
      .split(/\r?\n/)
      .map((line) => line.replace(/^[-*]\s*/, "").trim())
      .filter(Boolean);
    const trimmedSummary =
      summary.trim() ||
      `Run the reference query against ${resolvedDatasetId} to inspect matching rows.`;

    const question: Question = {
      id,
      topicId: resolvedTopicId,
      type: "query",
      difficulty,
      title: title.trim(),
      description: {
        summary: trimmedPrompt,
        requirements:
          parsedRequirements.length > 0 ? parsedRequirements : [trimmedPrompt],
        ...(outputFormat.trim().length > 0
          ? { outputFormat: outputFormat.trim() }
          : {}),
      },
      datasetId: resolvedDatasetId,
      points,
      hints: ["Inspect the table structure in Schema to plan your query."],
      explanation: {
        summary: trimmedSummary,
        examples: [
          {
            title: "Sample execution",
            input: solutionSql.trim() || "SELECT * FROM table_name;",
            output: exampleOutput.trim() || "Expected result set",
            explanation: trimmedSummary,
          },
        ],
        keyConcepts: keyConcepts.length > 0 ? keyConcepts : ["SQL"],
      },
      solutionSql: solutionSql.trim(),
      validation: {
        columnNamesMatter: false,
        orderMatters: false,
        floatTolerance: 0.001,
        caseSensitiveStrings: false,
      },
    };

    onAdd(question);
    setOpen(false);
    setTitle("");
    setDescription("");
    setRequirementsText("");
    setOutputFormat("");
    setSolutionSql("");
    setSummary("");
    setExampleOutput("");
    setKeyConceptsText("SQL, SELECT");
    setPointsText("10");
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" size="sm" className="h-7 text-[11px]">
          <Plus data-icon="inline-start" />
          New question
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] max-w-lg flex-col gap-0 p-0">
        <DialogHeader className="shrink-0 border-b border-border bg-surface-alt px-4 py-3">
          <DialogTitle className="text-[13px]">Create Question</DialogTitle>
          <DialogDescription className="text-[11px]">
            Add a custom SQL practice challenge to this topic.
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
          <div className="flex flex-col gap-1">
            <Label htmlFor="nq-title" className="section-label">
              Title
            </Label>
            <Input
              id="nq-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Find Active Students"
              className="h-8"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-difficulty" className="section-label">
                Difficulty
              </Label>
              <Select
                value={difficulty}
                onValueChange={(v) =>
                  setDifficulty(v as "easy" | "medium" | "hard")
                }
              >
                <SelectTrigger id="nq-difficulty" size="sm">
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
              <Label htmlFor="nq-points" className="section-label">
                Points
              </Label>
              <Input
                id="nq-points"
                type="number"
                min={1}
                value={pointsText}
                onChange={(e) => setPointsText(e.target.value)}
                className="h-8"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-db" className="section-label">
                Database
              </Label>
              <Select value={resolvedDatasetId} onValueChange={setDatasetId}>
                <SelectTrigger id="nq-db" size="sm">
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
            <Label htmlFor="nq-description" className="section-label">
              Problem Statement
            </Label>
            <Textarea
              id="nq-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Summarize what the query or question must solve..."
              rows={2}
              className="text-[12px]"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-requirements" className="section-label">
                Requirements (one per line)
              </Label>
              <Textarea
                id="nq-requirements"
                value={requirementsText}
                onChange={(e) => setRequirementsText(e.target.value)}
                placeholder={"Filter students with status = 'Active'\nOrder by name ASC"}
                rows={2}
                className="text-[12px]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-output-format" className="section-label">
                Output Format (optional)
              </Label>
              <Textarea
                id="nq-output-format"
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                placeholder="Columns: id, name, gpa"
                rows={2}
                className="text-[12px]"
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="nq-solution" className="section-label">
              Reference Solution SQL
            </Label>
            <Textarea
              id="nq-solution"
              value={solutionSql}
              onChange={(e) => setSolutionSql(e.target.value)}
              placeholder="SELECT * FROM students WHERE status = 'Active';"
              rows={3}
              className="font-mono text-[11.5px]"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="nq-summary" className="section-label">
              Explanation Summary
            </Label>
            <Textarea
              id="nq-summary"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Concise explanation of why and how the solution works..."
              rows={2}
              className="text-[12px]"
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-example-output" className="section-label">
                Example Output
              </Label>
              <Input
                id="nq-example-output"
                value={exampleOutput}
                onChange={(e) => setExampleOutput(e.target.value)}
                placeholder="e.g. Matching student rows"
                className="h-8 text-[12px]"
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="nq-concepts" className="section-label">
                Key Concepts (comma separated)
              </Label>
              <Input
                id="nq-concepts"
                value={keyConceptsText}
                onChange={(e) => setKeyConceptsText(e.target.value)}
                placeholder="SELECT, WHERE, ORDER BY"
                className="h-8 text-[12px]"
              />
            </div>
          </div>
        </div>
        <DialogFooter className="mx-0 mb-0 shrink-0 border-t border-border px-4 py-2.5">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpen(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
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
