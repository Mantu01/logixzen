"use client";

import { Minus, Square, X } from "lucide-react";
import { AppTopBar } from "@logixzen/ui/components/top-bar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { useDesktopBridge } from "@/hooks/use-desktop-bridge";
import { getSubjectDefaultHref } from "@/lib/navigation";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

export function TitleBar() {
  const connected = useDesktopBridge();
  const activeSubjectId = useWorkspaceStore((state) => state.activeSubjectId);
  const homeHref = getSubjectDefaultHref(activeSubjectId);

  const toggleMaximize = (): void => {
    if (connected) window.logixzen?.window.maximize();
  };

  return (
    <AppTopBar
      homeHref={homeHref}
      showSettings={false}
      environmentLabel={connected ? "Desktop" : "Browser"}
      environmentTone={connected ? "success" : "warning"}
      draggable
      onDoubleClick={toggleMaximize}
      windowSlot={
        connected ? (
          <>
            <TitleButton
              label="Minimize window"
              onClick={() => window.logixzen?.window.minimize()}
            >
              <Minus className="size-3.5" strokeWidth={1.5} />
            </TitleButton>
            <TitleButton
              label="Toggle maximize"
              onClick={() => window.logixzen?.window.maximize()}
            >
              <Square className="size-3" strokeWidth={1.5} />
            </TitleButton>
            <TitleButton
              label="Close window"
              destructive
              onClick={() => window.logixzen?.window.close()}
            >
              <X className="size-3.5" strokeWidth={1.5} />
            </TitleButton>
          </>
        ) : undefined
      }
    />
  );
}

function TitleButton({
  label,
  onClick,
  destructive = false,
  children,
}: {
  label: string;
  onClick: () => void;
  destructive?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className={
            destructive
              ? "flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-destructive hover:text-destructive-foreground"
              : "flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
          }
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
