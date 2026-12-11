"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { QuestionListContent } from "@/features/learn/QuestionListContent";
import { LoadingState } from "@logixzen/ui/components/ui/spinner";

export default function TopicPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingState />}>
      <TopicInner />
    </Suspense>
  );
}

function TopicInner(): React.ReactElement {
  const params = useSearchParams();
  return <QuestionListContent topicId={params.get("id") ?? ""} />;
}
