"use client";

import { useState } from "react";
import { Check, Download } from "lucide-react";
import { PageShell } from "@logixzen/ui/components/page-header";
import { Button } from "@logixzen/ui/components/ui/button";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
import { InstallReport } from "@/components/packs/install-report";
import { usePackStore } from "@/stores/usePackStore";
import { useSqlStore } from "@/sql/useSqlStore";
import {
  OFFICIAL_RESOURCES,
  type OfficialResource,
} from "@/lib/packs/official";
import {
  installResource,
  type ResourceInstallResult,
} from "@/lib/packs/install";
import { cn, errorMessage } from "@logixzen/ui/lib/utils";

const LEVEL_TONE = {
  Beginner: "border-success/40 bg-success/10 text-success",
  Advanced: "border-warning/40 bg-warning/10 text-warning",
  Complete: "border-primary/40 bg-primary/10 text-primary",
} as const;

const ZERO_COUNTS = { databases: 0, questions: 0, notes: 0 };

export default function ResourcesPage(): React.ReactElement {
  const installed = usePackStore((state) => state.installedResources.length);
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const practiceTracks = OFFICIAL_RESOURCES.filter((r) => r.kind === "practice");
  const noteTracks = OFFICIAL_RESOURCES.filter((r) => r.kind === "notes");

  return (
    <PageShell
      title="Resource Library"
      subtitle={`${installed}/${OFFICIAL_RESOURCES.length} installed · practice databases and study notes install independently`}
      backHref="/import"
      breadcrumbs={[
        { label: "Data Hub", href: "/import" },
        { label: "Resource Library" },
      ]}
    >
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-4">
        <section className="flex flex-col gap-3">
          <div>
            <h2 className="text-[13.5px] font-semibold">Practice &amp; Databases</h2>
            <p className="mt-0.5 max-w-2xl text-[12px] text-muted">
              {engineInstalled
                ? "Seeded database scripts initialize on the active SQL engine and pair with validated practice topics."
                : "Database schemas and practice questions save immediately and initialize automatically once you connect a SQL engine."}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {practiceTracks.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-3 border-t border-border pt-5">
          <div>
            <h2 className="text-[13.5px] font-semibold">Study Notes</h2>
            <p className="mt-0.5 max-w-2xl text-[12px] text-muted">
              Standalone markdown study guides organized by category. Install or reset notes without touching your databases or exercises.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
            {noteTracks.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </div>
        </section>

        <p className="border-t border-border pt-3 text-[11px] text-muted-dim">
          Resources install into local storage only. Progress is tracked by the app, never by external packs.
        </p>
      </div>
    </PageShell>
  );
}

function formatSuccessMessage(
  resource: OfficialResource,
  result: ResourceInstallResult | null,
): string | null {
  if (result?.ok !== true) return null;
  if (resource.kind === "notes") {
    return `${result.counts.notes} ${result.counts.notes === 1 ? "note" : "notes"} installed`;
  }
  const parts = [
    `${result.counts.questions} ${result.counts.questions === 1 ? "question" : "questions"}`,
  ];
  if (result.tables > 0) {
    parts.push(`${result.tables} ${result.tables === 1 ? "table" : "tables"}`);
  }
  return `${parts.join(" · ")} installed`;
}

function ResourceCard({
  resource,
}: {
  resource: OfficialResource;
}): React.ReactElement {
  const installed = usePackStore((state) =>
    state.installedResources.includes(resource.id),
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ResourceInstallResult | null>(null);

  const run = async (): Promise<void> => {
    setBusy(true);
    try {
      setResult(await installResource(resource));
    } catch (error) {
      setResult({
        ok: false,
        counts: ZERO_COUNTS,
        issues: [{ path: "install", message: errorMessage(error) }],
        tables: 0,
      });
    } finally {
      setBusy(false);
    }
  };

  const topics = resource.topics?.length ?? null;
  const message = formatSuccessMessage(resource, result);

  return (
    <div className="flex flex-col border border-border bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-surface-alt px-3 py-2">
        <span
          className={cn(
            "border px-1.5 py-0.5 text-[9.5px] font-medium uppercase tracking-wider",
            LEVEL_TONE[resource.level],
          )}
        >
          {resource.level}
        </span>
        {installed ? (
          <span className="flex items-center gap-1 text-[10.5px] text-success">
            <Check className="size-3" /> Installed
          </span>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-2 px-3 py-3.5">
        <h3 className="text-[14px] font-semibold">{resource.title}</h3>
        <p className="text-[11.5px] leading-relaxed text-muted">
          {resource.summary}
        </p>
        <div className="numeric mt-1 flex flex-col gap-0.5 text-[10.5px] text-muted-dim">
          {resource.kind === "notes" ? (
            <span>Standalone category-based study notes</span>
          ) : (
            <>
              <span>
                {resource.databaseCount}{" "}
                {resource.databaseCount === 1 ? "database" : "databases"} ·{" "}
                {resource.questionCount}{" "}
                {resource.questionCount === 1 ? "question" : "questions"}
              </span>
              <span>
                {topics === null
                  ? "All practice topics"
                  : `${topics} ${topics === 1 ? "topic" : "topics"}`}
              </span>
            </>
          )}
        </div>
      </div>
      <div className="border-t border-border px-3 py-2.5">
        <Button
          size="sm"
          variant={installed ? "outline" : "default"}
          className="w-full gap-1.5"
          disabled={busy}
          onClick={() => void run()}
        >
          {busy ? (
            <Spinner data-icon="inline-start" className="size-3.5" />
          ) : (
            <Download data-icon="inline-start" className="size-3.5" />
          )}
          {busy
            ? "Installing…"
            : installed
              ? "Reinstall"
              : "Download & install"}
        </Button>
        <InstallReport status={result} message={message} />
      </div>
    </div>
  );
}
