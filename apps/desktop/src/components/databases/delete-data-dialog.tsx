"use client";

import { useState } from "react";
import { AlertOctagon } from "lucide-react";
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
import { Field, FieldLabel } from "@logixzen/ui/components/ui/field";
import { Input } from "@logixzen/ui/components/ui/input";

interface DeleteDataDialogProps {
  engineName: string;
  isOpen: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
  isExecuting?: boolean;
}

const CONFIRMATION_PHRASE = "DELETE DATA";

export function DeleteDataDialog({
  engineName,
  isOpen,
  onConfirm,
  onCancel,
  isExecuting = false,
}: DeleteDataDialogProps): React.ReactElement {
  const [inputVal, setInputVal] = useState("");
  const matches = inputVal.trim() === CONFIRMATION_PHRASE;

  const handleClose = (): void => {
    setInputVal("");
    onCancel();
  };

  const handleConfirm = async (): Promise<void> => {
    if (!matches || isExecuting) return;
    await onConfirm();
    setInputVal("");
  };

  return (
    <AlertDialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <AlertDialogContent className="border-destructive/50">
        <AlertDialogHeader>
          <div className="flex items-start gap-3 text-left">
            <span className="flex size-8 shrink-0 items-center justify-center border border-destructive/30 bg-destructive/10 text-destructive">
              <AlertOctagon className="size-4" />
            </span>
            <div className="flex flex-col gap-1">
              <AlertDialogTitle>
                Permanently Delete {engineName} Data?
              </AlertDialogTitle>
              <AlertDialogDescription>
                This will permanently delete the practice database and any
                learner-created tables or records for this engine. This action
                cannot be undone.
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>

        <Field>
          <FieldLabel htmlFor="confirm-input" className="text-[11px] text-muted">
            Type{" "}
            <span className="font-mono font-semibold text-destructive">
              {CONFIRMATION_PHRASE}
            </span>{" "}
            to confirm data deletion:
          </FieldLabel>
          <Input
            id="confirm-input"
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder={CONFIRMATION_PHRASE}
            className="font-mono text-[12px]"
            autoFocus
          />
        </Field>

        <AlertDialogFooter>
          <AlertDialogCancel onClick={handleClose} disabled={isExecuting}>
            Cancel
          </AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => void handleConfirm()}
            disabled={!matches || isExecuting}
          >
            {isExecuting ? "Deleting..." : "Permanently Delete Data"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
