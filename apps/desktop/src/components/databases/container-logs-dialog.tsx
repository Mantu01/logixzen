"use client";

import { useEffect, useState } from "react";
import { Check, Copy, RefreshCw, Terminal } from "lucide-react";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@logixzen/ui/components/ui/dialog";
import { ScrollArea } from "@logixzen/ui/components/ui/scroll-area";
import type { EngineOptionId } from "@/shared/engines";

interface ContainerLogsDialogProps {
  optionId: EngineOptionId | null;
  isOpen: boolean;
  onClose: () => void;
}

export function ContainerLogsDialog({
  optionId,
  isOpen,
  onClose,
}: ContainerLogsDialogProps): React.ReactElement | null {
  const [logs, setLogs] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!isOpen || !optionId) return;
    let active = true;
    const run = async (): Promise<void> => {
      if (
        typeof window === "undefined" ||
        !window.logixzen?.setup?.containerLogs
      ) {
        return;
      }
      try {
        const res = await window.logixzen.setup.containerLogs(optionId, 100);
        if (active && res.ok) {
          setLogs(res.data);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    return () => {
      active = false;
    };
  }, [isOpen, optionId]);

  const fetchLogs = async (): Promise<void> => {
    if (
      !optionId ||
      typeof window === "undefined" ||
      !window.logixzen?.setup?.containerLogs
    ) {
      return;
    }
    setLoading(true);
    try {
      const res = await window.logixzen.setup.containerLogs(optionId, 100);
      if (res.ok) {
        setLogs(res.data);
      }
    } finally {
      setLoading(false);
    }
  };

  if (!optionId) return null;

  const handleCopy = async (): Promise<void> => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      await navigator.clipboard.writeText(logs.join("\n"));
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-2xl gap-3">
        <DialogHeader className="flex-row items-center justify-between border-b border-border pb-3 pr-8">
          <div className="flex items-center gap-2">
            <Terminal className="size-4 shrink-0 text-primary" />
            <DialogTitle className="text-[13.5px]">
              Container Logs — {optionId}
            </DialogTitle>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <Check className="text-success" data-icon="inline-start" />
              ) : (
                <Copy data-icon="inline-start" />
              )}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void fetchLogs()}
              disabled={loading}
            >
              <RefreshCw
                className={loading ? "animate-spin" : undefined}
                data-icon="inline-start"
              />
              Refresh
            </Button>
          </div>
        </DialogHeader>

        <ScrollArea className="h-[300px] border border-border bg-black/80 p-3 font-mono text-[11px] leading-tight text-green-400">
          {logs.length === 0 ? (
            <span className="text-muted">No log entries captured yet.</span>
          ) : (
            <pre className="whitespace-pre-wrap select-text">
              {logs.join("\n")}
            </pre>
          )}
        </ScrollArea>

        <DialogFooter className="items-center justify-between font-mono text-[11px] text-muted sm:justify-between">
          <span>
            Showing latest {logs.length} lines (passwords and tokens redacted)
          </span>
          <Button type="button" variant="outline" size="xs" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
