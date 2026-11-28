import * as React from "react";
import { Badge } from "./badge";
import { cn } from "../../lib/utils";

export type SemanticBadgeVariant =
  | "default"
  | "success"
  | "warning"
  | "error"
  | "info";

const SEMANTIC_STYLES: Record<SemanticBadgeVariant, string> = {
  default: "border-border text-foreground",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
  info: "border-info/30 bg-info/10 text-info",
};

export function SemanticBadge({
  children,
  variant = "default",
  className,
}: {
  children: React.ReactNode;
  variant?: SemanticBadgeVariant;
  className?: string;
}): React.ReactElement {
  return (
    <Badge
      variant="outline"
      className={cn("font-mono", SEMANTIC_STYLES[variant], className)}
    >
      {children}
    </Badge>
  );
}
