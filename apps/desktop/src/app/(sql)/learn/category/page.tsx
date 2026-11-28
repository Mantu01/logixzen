"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { QuestionListContent } from "@/features/learn/QuestionListContent";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function CategoryPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <CategoryInner />
    </Suspense>
  );
}

function CategoryInner(): React.ReactElement {
  const params = useSearchParams();
  return (
    <QuestionListContent
      source={{ kind: "category", id: params.get("id") ?? "" }}
    />
  );
}
