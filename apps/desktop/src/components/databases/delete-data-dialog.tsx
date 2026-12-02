"use client";

import { useState } from "react";
import { AlertOctagon } from "lucide-react";
import { Field, FieldLabel } from "@logixzen/ui/components/ui/field";
import { Input } from "@logixzen/ui/components/ui/input";
import { EngineConfirmDialog } from "./confirm-action-dialog";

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
    await onConfirm();
    setInputVal("");
  };

  return (
    <EngineConfirmDialog
      isOpen={isOpen}
      onConfirm={handleConfirm}
      onCancel={handleClose}
      isExecuting={isExecuting}
      confirmDisabled={!matches}
      tone="destructive"
      icon={<AlertOctagon className="size-4" />}
      title={`Permanently Delete ${engineName} Data?`}
      description="This will permanently delete all user-created databases and data files stored for this engine. This action cannot be undone."
      confirmLabel="Permanently Delete Data"
      executingLabel="Deleting..."
    >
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
    </EngineConfirmDialog>
  );
}
