"use client";

import { AlertTriangle } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@logixzen/ui/components/ui/alert-dialog";

export type ConfirmActionType = "reset" | "uninstall";

interface ConfirmActionDialogProps {
  type: ConfirmActionType;
  engineName: string;
  isOpen: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isExecuting?: boolean;
}

export function ConfirmActionDialog({
  type,
  engineName,
  isOpen,
  onConfirm,
  onCancel,
  isExecuting = false,
}: ConfirmActionDialogProps): React.ReactElement {
  const isReset = type === "reset";
  const title = isReset
    ? `Reset ${engineName} Practice Database?`
    : `Uninstall ${engineName}?`;
  const description = isReset
    ? "Resetting will automatically create a timestamped backup snapshot in your app directory, restore all 14 canonical practice tables to their original 373 rows, and leave all your custom tables and data intact."
    : "Uninstalling will stop the running service or container and unregister this engine from LogixZen. Your practice database and learner data will be kept intact in the application directory.";

  const confirmLabel = isReset
    ? "Reset Practice Database"
    : "Uninstall Engine (Keep Data)";

  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-start gap-3 text-left">
            <span className="flex size-8 shrink-0 items-center justify-center border border-warning/30 bg-warning/10 text-warning">
              <AlertTriangle className="size-4" />
            </span>
            <div className="flex flex-col gap-1">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription>{description}</AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel} disabled={isExecuting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant={isReset ? "default" : "destructive"}
            onClick={() => void onConfirm()}
            disabled={isExecuting}
          >
            {isExecuting ? "Processing..." : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
