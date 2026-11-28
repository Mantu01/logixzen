import { AlertCircle, CheckCircle2 } from "lucide-react";
import type {
  ValidationError,
  ValidationResult,
  ValidationWarning,
} from "@logixzen/shared/content";
import { Alert, AlertDescription } from "@logixzen/ui/components/ui/alert";

export function ValidationReport({
  result,
}: {
  result: ValidationResult;
}): React.ReactElement {
  if (result.valid && result.errors.length === 0) {
    return (
      <Alert className="border-success/40 bg-success/10 text-success">
        <CheckCircle2 />
        <AlertDescription className="font-mono text-xs text-success">
          Valid — no errors found
        </AlertDescription>
      </Alert>
    );
  }

  const warnings = (result as { warnings?: ValidationWarning[] }).warnings ?? [];

  return (
    <div className="flex flex-col gap-2">
      {result.errors.map((err: ValidationError, idx: number) => (
        <Alert key={`e-${idx}`} variant="destructive">
          <AlertCircle />
          <AlertDescription className="font-mono text-xs">
            <span className="font-semibold">{err.type}:</span> {err.message}
            {err.suggestion ? (
              <span className="mt-0.5 block text-muted">{err.suggestion}</span>
            ) : null}
          </AlertDescription>
        </Alert>
      ))}
      {warnings.map((warn, idx) => (
        <Alert key={`w-${idx}`} className="border-warning/40 bg-warning/10 text-warning">
          <AlertCircle />
          <AlertDescription className="font-mono text-xs text-warning">
            {warn.message}
          </AlertDescription>
        </Alert>
      ))}
    </div>
  );
}
