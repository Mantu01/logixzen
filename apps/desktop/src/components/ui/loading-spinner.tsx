"use client";

import { Loader2 } from "lucide-react";

export function LoadingSpinner(): React.ReactElement {
  return (
    <div className="flex h-full w-full items-center justify-center text-muted-dim">
      <Loader2 className="size-4 animate-spin" />
    </div>
  );
}
