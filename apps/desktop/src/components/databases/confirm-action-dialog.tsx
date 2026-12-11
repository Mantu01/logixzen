"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { Spinner } from "@logixzen/ui/components/ui/spinner";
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

interface EngineConfirmDialogProps {
  isOpen: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isExecuting?: boolean;
  confirmDisabled?: boolean;
  tone?: "warning" | "destructive";
  icon?: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  executingLabel: string;
  children?: ReactNode;
}

export function EngineConfirmDialog({
  isOpen,
  onConfirm,
  onCancel,
  isExecuting = false,
  confirmDisabled = false,
  tone = "warning",
  icon,
  title,
  description,
  confirmLabel,
  executingLabel,
  children,
}: EngineConfirmDialogProps): React.ReactElement {
  const isDestructive = tone === "destructive";
  return (
    <AlertDialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !isExecuting) onCancel();
      }}
    >
      <AlertDialogContent className={isDestructive ? "border-destructive/50" : undefined}>
        <AlertDialogHeader>
          <div className="flex items-start gap-3 text-left">
            <span
              className={
                isDestructive
                  ? "flex size-8 shrink-0 items-center justify-center border border-destructive/30 bg-destructive/10 text-destructive"
                  : "flex size-8 shrink-0 items-center justify-center border border-warning/30 bg-warning/10 text-warning"
              }
            >
              {icon ?? <AlertTriangle className="size-4" />}
            </span>
            <div className="flex flex-col gap-1">
              <AlertDialogTitle>{title}</AlertDialogTitle>
              <AlertDialogDescription>{description}</AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        {children}
        <AlertDialogFooter>
          <AlertDialogCancel onClick={onCancel} disabled={isExecuting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={(event) => {
              event.preventDefault();
              if (!isExecuting && !confirmDisabled) {
                void onConfirm();
              }
            }}
            disabled={confirmDisabled || isExecuting}
          >
            {isExecuting ? (
              <>
                <Spinner data-icon="inline-start" />
                {executingLabel}
              </>
            ) : (
              confirmLabel
            )}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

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
    <EngineConfirmDialog
      isOpen={isOpen}
      onConfirm={onConfirm}
      onCancel={onCancel}
      isExecuting={isExecuting}
      title={`Uninstall ${engineName}?`}
      description="Uninstalling will stop the engine and unregister it from LogixZen. Any databases and files you created remain intact in the app data directory."
      confirmLabel="Uninstall Engine"
      executingLabel="Processing..."
    />
  );
}
