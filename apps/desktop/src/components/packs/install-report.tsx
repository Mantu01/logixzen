import { AlertTriangle, Check } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@logixzen/ui/components/ui/alert";
import type { PackIssue } from "@/lib/packs/types";

export interface InstallStatus {
  ok: boolean;
  issues: PackIssue[];
}

export function InstallReport({
  status,
  message,
}: {
  status: InstallStatus | null;
  message: string | null;
}): React.ReactElement | null {
  if (status === null) return null;
  if (!status.ok) {
    return (
      <Alert variant="destructive" className="mt-3 px-3 py-2.5">
        <AlertTriangle className="size-3.5" />
        <AlertTitle className="text-[12px] font-semibold">
          Validation failed
        </AlertTitle>
        <AlertDescription>
          {status.issues.length === 0 ? (
            <p className="mt-1 font-mono text-[11px]">
              Unknown error
            </p>
          ) : (
            <ul className="mt-1.5 flex flex-col gap-0.5">
              {status.issues.slice(0, 12).map((issue, index) => (
                <li key={index} className="font-mono text-[10.5px]">
                  {issue.path}: {issue.message}
                </li>
              ))}
            </ul>
          )}
          {status.issues.length > 12 ? (
            <p className="mt-1 text-[10.5px] text-muted-dim">
              and {status.issues.length - 12} more issues
            </p>
          ) : null}
        </AlertDescription>
      </Alert>
    );
  }
  if (message === null) return null;
  return (
    <Alert className="mt-3 flex items-center gap-2 border-success/40 bg-success/5 px-3 py-2.5 text-[12px] text-success">
      <Check className="size-3.5 shrink-0" />
      <AlertTitle className="font-medium text-success">{message}</AlertTitle>
    </Alert>
  );
}
