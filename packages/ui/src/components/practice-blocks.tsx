"use client";

import * as React from "react";
import { CheckCircle2, Eye, Lightbulb, XCircle } from "lucide-react";
import { cn } from "../lib/utils";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { RadioGroup, RadioGroupItem } from "./ui/radio-group";

export interface PracticeExplanationExample {
  title?: string;
  input?: string;
  output?: string;
  explanation?: string;
}

export interface PracticeExplanationComplexity {
  time?: string;
  space?: string;
  notes?: string;
}

export interface PracticeExplanation {
  summary: string;
  intuition?: string;
  approach?: string;
  steps?: string[];
  examples: PracticeExplanationExample[];
  complexity?: PracticeExplanationComplexity;
  commonMistakes?: string[];
  keyConcepts: string[];
}

export interface PracticeOptionItem {
  id: string;
  text: string;
}

export interface PracticeQuestionInput {
  type: string;
  options?: PracticeOptionItem[];
  acceptedAnswers?: Record<string, string[]>;
  blankTemplate?: string;
  solutionSql?: string;
  explanation?: PracticeExplanation;
}

export interface PracticeTestCaseItem {
  id: string;
  label: string;
  passed: boolean;
  hidden?: boolean;
  message?: string;
}

export interface PracticeGradeResult {
  passed: boolean;
  testCases: PracticeTestCaseItem[];
  totalTimeMs: number;
}

export function AnswerInputs({
  question,
  answer,
  onChange,
}: {
  question: PracticeQuestionInput;
  answer: string;
  onChange: (value: string) => void;
}): React.ReactElement {
  if (
    (question.type === "mcq-single" || question.type === "mcq-multi") &&
    question.options
  ) {
    const multiple = question.type === "mcq-multi";
    const selected = new Set(answer.split(",").filter(Boolean));
    return (
      <div className="flex flex-col gap-1.5">
        {multiple ? (
          question.options.map((option) => {
            const checked = selected.has(option.id);
            return (
              <Label
                key={option.id}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 border p-3 text-[12.5px] transition-colors",
                  checked
                    ? "border-primary bg-primary/8"
                    : "border-border hover:bg-surface-hover",
                )}
              >
                <Checkbox
                  checked={checked}
                  onCheckedChange={() => {
                    if (checked) selected.delete(option.id);
                    else selected.add(option.id);
                    onChange(Array.from(selected).join(","));
                  }}
                  className="mt-0.5"
                />
                <span className="font-mono">{option.text}</span>
              </Label>
            );
          })
        ) : (
          <RadioGroup value={answer} onValueChange={onChange}>
            {question.options.map((option) => (
              <Label
                key={option.id}
                className={cn(
                  "flex cursor-pointer items-start gap-2.5 border p-3 text-[12.5px] transition-colors",
                  answer === option.id
                    ? "border-primary bg-primary/8"
                    : "border-border hover:bg-surface-hover",
                )}
              >
                <RadioGroupItem value={option.id} className="mt-0.5" />
                <span className="font-mono">{option.text}</span>
              </Label>
            ))}
          </RadioGroup>
        )}
      </div>
    );
  }

  if (
    question.type === "fill-blank" &&
    question.acceptedAnswers &&
    question.blankTemplate !== undefined
  ) {
    const positions = Object.keys(question.acceptedAnswers)
      .map(Number)
      .sort((a, b) => a - b);
    const parts = question.blankTemplate.split(/_{3,}/);
    const values = answer === "" ? positions.map(() => "") : answer.split("|");
    return (
      <div className="flex flex-wrap items-center gap-2 border border-border bg-editor p-3 font-mono text-[12.5px]">
        {parts.map((part, partIndex) => (
          <span key={partIndex} className="contents">
            {partIndex > 0 ? (
              <Input
                value={values[partIndex - 1] ?? ""}
                onChange={(event) => {
                  const next = positions.map((_, position) =>
                    position === partIndex - 1
                      ? event.target.value
                      : (values[position] ?? ""),
                  );
                  onChange(next.join("|"));
                }}
                className="h-7 w-40 font-mono text-[12px]"
                aria-label={`Blank ${partIndex}`}
              />
            ) : null}
            <span className="whitespace-pre-wrap text-muted">{part}</span>
          </span>
        ))}
      </div>
    );
  }

  return <div />;
}

export function GradeReport({
  result,
  points,
}: {
  result: PracticeGradeResult;
  points: number;
}): React.ReactElement {
  const visible = result.testCases.filter(
    (testCase) => !testCase.hidden || testCase.passed,
  );
  return (
    <section
      className={cn(
        "border",
        result.passed
          ? "border-success/50 bg-success/5"
          : "border-error/50 bg-error/5",
      )}
    >
      <div className="flex items-center gap-2 border-b border-inherit px-3 py-2">
        {result.passed ? (
          <CheckCircle2 className="size-4 text-success" />
        ) : (
          <XCircle className="size-4 text-error" />
        )}
        <span
          className={cn(
            "text-[12.5px] font-semibold",
            result.passed ? "text-success" : "text-error",
          )}
        >
          {result.passed
            ? `All ${visible.length} test cases passed`
            : "Test cases failed"}
        </span>
        <span className="numeric ml-auto text-[10.5px] text-muted-dim">
          {result.totalTimeMs.toFixed(0)}ms · {points} pts
        </span>
      </div>
      <div className="divide-y divide-border">
        {visible.map((testCase) => (
          <div key={testCase.id} className="flex items-start gap-2.5 px-3 py-2">
            {testCase.passed ? (
              <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" />
            ) : (
              <XCircle className="mt-0.5 size-3.5 shrink-0 text-error" />
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium">{testCase.label}</div>
              {testCase.message ? (
                <div className="mt-0.5 font-mono text-[11px] text-error/90">
                  {testCase.message}
                </div>
              ) : null}
            </div>
            <span className="numeric shrink-0 text-[10px] text-muted-dim">
              {testCase.passed ? "pass" : "fail"}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function HintPanel({
  hints,
  revealed,
  onReveal,
}: {
  hints: string[];
  revealed: number;
  onReveal: () => void;
}): React.ReactElement | null {
  if (hints.length === 0) return null;
  return (
    <section className="border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Lightbulb className="size-3.5 text-warning" />
        <span className="section-label">Hints</span>
        <span className="numeric text-[10px] text-muted-dim">
          {revealed}/{hints.length}
        </span>
        {revealed < hints.length ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={onReveal}
          >
            Reveal hint {revealed + 1}
          </Button>
        ) : null}
      </div>
      {revealed > 0 ? (
        <div className="divide-y divide-border">
          {hints.slice(0, revealed).map((hint, hintIndex) => (
            <p
              key={hintIndex}
              className="border-l-2 border-warning bg-surface-alt/50 px-3 py-2 text-[12px] text-muted"
            >
              {hint}
            </p>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function SolutionPanel({
  question,
  open,
  onOpen,
  renderMarkdown,
}: {
  question: { solutionSql?: string; explanation: PracticeExplanation };
  open: boolean;
  onOpen: () => void;
  renderMarkdown?: (markdown: string) => React.ReactNode;
}): React.ReactElement {
  const solution = question.solutionSql ?? "";
  const exp = question.explanation;
  const renderRich = (text: string): React.ReactNode =>
    renderMarkdown ? (
      renderMarkdown(text)
    ) : (
      <p className="text-[12px] leading-relaxed text-muted">{text}</p>
    );

  return (
    <section className="border border-border bg-surface">
      <div className="flex items-center gap-2 border-b border-border px-3 py-2">
        <Eye className="size-3.5 text-info" />
        <span className="section-label">Solution & Editorial</span>
        {!open ? (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={onOpen}
          >
            Show solution
          </Button>
        ) : null}
      </div>
      {open ? (
        <div className="flex flex-col gap-3.5 p-3">
          {solution !== "" ? (
            <pre className="overflow-x-auto border border-border bg-editor p-3 font-mono text-[12px] text-foreground">
              {solution}
            </pre>
          ) : null}

          <div className="flex flex-col gap-1 border border-border bg-surface-alt p-2.5">
            <span className="section-label">Summary</span>
            <div>{renderRich(exp.summary)}</div>
          </div>

          {exp.intuition ? (
            <div className="flex flex-col gap-1 border-l-2 border-info bg-surface-alt/60 px-3 py-2">
              <span className="section-label text-info">Intuition</span>
              <div>{renderRich(exp.intuition)}</div>
            </div>
          ) : null}

          {exp.approach ? (
            <div className="flex flex-col gap-1">
              <span className="section-label">Approach</span>
              <div>{renderRich(exp.approach)}</div>
            </div>
          ) : null}

          {exp.steps && exp.steps.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span className="section-label">Algorithm & Walkthrough</span>
              <ol className="flex flex-col gap-1.5">
                {exp.steps.map((step, index) => (
                  <li
                    key={index}
                    className="flex items-start gap-2 border border-border bg-surface-alt/50 px-2.5 py-2 text-[12px]"
                  >
                    <span className="numeric mt-0.5 shrink-0 font-mono text-[10.5px] font-semibold text-primary">
                      {index + 1}.
                    </span>
                    <div className="min-w-0 flex-1">{renderRich(step)}</div>
                  </li>
                ))}
              </ol>
            </div>
          ) : null}

          <div className="flex flex-col gap-2">
            <span className="section-label">Examples</span>
            {exp.examples.map((example, index) => (
              <div
                key={index}
                className="flex flex-col gap-2 border border-border bg-editor p-2.5"
              >
                <div className="text-[11.5px] font-semibold text-foreground">
                  {example.title ?? `Example ${index + 1}`}
                </div>
                {example.input || example.output ? (
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {example.input ? (
                      <div className="border border-border bg-surface p-2">
                        <div className="mb-1 font-mono text-[9.5px] uppercase tracking-wider text-muted-dim">
                          Input
                        </div>
                        <pre className="whitespace-pre-wrap font-mono text-[11px] text-foreground">
                          {example.input}
                        </pre>
                      </div>
                    ) : null}
                    {example.output ? (
                      <div className="border border-border bg-surface p-2">
                        <div className="mb-1 font-mono text-[9.5px] uppercase tracking-wider text-muted-dim">
                          Output
                        </div>
                        <pre className="whitespace-pre-wrap font-mono text-[11px] text-foreground">
                          {example.output}
                        </pre>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {example.explanation ? (
                  <div className="text-[11.5px] text-muted">
                    {renderRich(example.explanation)}
                  </div>
                ) : null}
              </div>
            ))}
          </div>

          {exp.complexity ? (
            <div className="flex flex-col gap-1.5 border border-border bg-surface-alt p-2.5">
              <span className="section-label">Complexity & Tradeoffs</span>
              <div className="flex flex-wrap gap-2">
                {exp.complexity.time ? (
                  <span className="border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-foreground">
                    Time: {exp.complexity.time}
                  </span>
                ) : null}
                {exp.complexity.space ? (
                  <span className="border border-border bg-surface px-2 py-0.5 font-mono text-[11px] text-foreground">
                    Space: {exp.complexity.space}
                  </span>
                ) : null}
              </div>
              {exp.complexity.notes ? (
                <div className="text-[11.5px] text-muted">
                  {renderRich(exp.complexity.notes)}
                </div>
              ) : null}
            </div>
          ) : null}

          {exp.commonMistakes && exp.commonMistakes.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <span className="section-label">Common Mistakes</span>
              <ul className="flex flex-col gap-1">
                {exp.commonMistakes.map((mistake, index) => (
                  <li
                    key={index}
                    className="border-l-2 border-warning bg-surface-alt/50 px-2.5 py-1.5 text-[12px] text-muted"
                  >
                    {renderRich(mistake)}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <span className="section-label">Key Concepts</span>
            <div className="flex flex-wrap gap-1.5">
              {exp.keyConcepts.map((concept) => (
                <span
                  key={concept}
                  className="border border-border bg-surface-alt px-2 py-0.5 font-mono text-[11px] text-foreground"
                >
                  {concept}
                </span>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
