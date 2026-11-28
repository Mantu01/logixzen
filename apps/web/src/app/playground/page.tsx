"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Dataset } from "@logixzen/shared/content";
import PlaygroundLayout from "@/components/playground/PlaygroundLayout";
import { loadDatasetsCached } from "@/lib/content/clientLoaders";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePlaygroundStore } from "@/stores/usePlaygroundStore";

function PlaygroundInner(): React.ReactElement {
  const searchParams = useSearchParams();
  const sqlParam = searchParams.get("sql");
  const initialSql = sqlParam ? decodeURIComponent(sqlParam) : "";

  const engine = useSqlStore((s) => s.engine);
  const initialize = useSqlStore((s) => s.initialize);
  const isInitialized = useSqlStore((s) => s.isInitialized);
  const isLoading = useSqlStore((s) => s.isLoading);
  const storeError = useSqlStore((s) => s.error);

  const activeDataset = usePlaygroundStore((s) => s.activeDataset);
  const setActiveDataset = usePlaygroundStore((s) => s.setActiveDataset);
  const reset = usePlaygroundStore((s) => s.reset);

  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<string>("");

  useEffect(() => {
    void (async () => {
      try {
        const list = await loadDatasetsCached();
        setDatasets(list);
        const match =
          list.find((d) => d.name === activeDataset) ?? list[0] ?? null;
        if (match) {
          setSelectedDatasetId(match.id);
        }
      } catch {
      }
    })();
  }, [activeDataset]);

  const handleInit = useCallback(async (): Promise<void> => {
    if (engine !== null && isInitialized) return;
    const list = datasets.length > 0 ? datasets : await loadDatasetsCached().catch(() => []);
    const first = list[0];
    if (first) {
      await initialize(first.setupSql);
      setActiveDataset(first.name);
      setSelectedDatasetId(first.id);
    } else {
      await initialize();
    }
  }, [engine, isInitialized, datasets, initialize, setActiveDataset]);

  const handleSelectDataset = useCallback(
    async (datasetId: string): Promise<void> => {
      const target = datasets.find((d) => d.id === datasetId);
      if (!target) return;
      setSelectedDatasetId(target.id);
      reset();
      await initialize(target.setupSql);
      setActiveDataset(target.name);
    },
    [datasets, initialize, setActiveDataset, reset],
  );

  return (
    <PlaygroundLayout
      initialSql={initialSql}
      onInit={handleInit}
      datasets={datasets}
      selectedDatasetId={selectedDatasetId}
      onSelectDataset={handleSelectDataset}
      isLoading={isLoading}
      error={storeError}
      isInitialized={isInitialized}
    />
  );
}

export default function PlaygroundPage(): React.ReactElement {
  return (
    <Suspense fallback={<div className="h-full bg-background" />}>
      <PlaygroundInner />
    </Suspense>
  );
}
