"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { QuestionListContent } from "@/features/learn/QuestionListContent";
import { LoadingSpinner } from "@/components/ui/loading-spinner";

export default function TopicPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <TopicInner />
    </Suspense>
  );
}

function TopicInner(): React.ReactElement {
  const params = useSearchParams();
  return (
    <QuestionListContent
      source={{ kind: "topic", id: params.get("id") ?? "" }}
    />
  );
}
