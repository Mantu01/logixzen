"use client";

import type { ReactNode } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

export function ContentErrorBoundary({ children }: Props): ReactNode {
  return children;
}

export function ContentErrorBoundaryFallback({
  error,
  onRetry,
}: {
  error: Error | null;
  onRetry: () => void;
}): ReactNode {
  return (
    <Alert variant="destructive" className="m-4">
      <AlertCircle />
      <AlertTitle>Content Loading Error</AlertTitle>
      <AlertDescription className="font-mono text-xs">
        {error?.message ?? "Unknown error"}
      </AlertDescription>
      <Button
        type="button"
        variant="outline"
        size="xs"
        onClick={onRetry}
        className="mt-3 font-mono"
      >
        <RefreshCw data-icon="inline-start" />
        Retry
      </Button>
    </Alert>
  );
}
