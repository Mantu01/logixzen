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

interface ConfirmActionDialogProps {
  engineName: string;
  isOpen: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isExecuting?: boolean;
}

export function ConfirmActionDialog({
  engineName,
  isOpen,
  onConfirm,
  onCancel,
  isExecuting = false,
}: ConfirmActionDialogProps): React.ReactElement {
  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && onCancel()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="flex items-start gap-3 text-left">
            <span className="flex size-8 shrink-0 items-center justify-center border border-warning/30 bg-warning/10 text-warning">
              <AlertTriangle className="size-4" />
            </span>
            <div className="flex flex-col gap-1">
              <AlertDialogTitle>Uninstall {engineName}?</AlertDialogTitle>
              <AlertDialogDescription>
                Uninstalling will stop the engine and unregister it from
                LogixZen. Any databases and files you created remain intact in
                the app data directory.
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel} disabled={isExecuting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void onConfirm()}
            disabled={isExecuting}
          >
            {isExecuting ? "Processing..." : "Uninstall Engine"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
