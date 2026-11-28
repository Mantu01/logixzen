"use client";

import { AppTopBar } from "@logixzen/ui/components/top-bar";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { useDesktopBridge } from "@/hooks/use-desktop-bridge";
import { getSubjectDefaultHref } from "@/lib/navigation";
import { useWorkspaceStore } from "@/stores/useWorkspaceStore";

function MinimizeIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M1.5 6h9"
        stroke="currentColor"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MaximizeIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <rect
        x="2"
        y="2"
        width="8"
        height="8"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
      />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path
        d="M2.5 2.5l7 7m0-7l-7 7"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinecap="round"
      />
    </svg>
  );
}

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
              <MinimizeIcon />
            </TitleButton>
            <TitleButton
              label="Toggle maximize"
              onClick={() => window.logixzen?.window.maximize()}
            >
              <MaximizeIcon />
            </TitleButton>
            <button
              type="button"
              aria-label="Close window"
              onClick={() => window.logixzen?.window.close()}
              className="flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-destructive hover:text-destructive-foreground"
            >
              <CloseIcon />
            </button>
          </>
        ) : undefined
      }
    />
  );
}

function TitleButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          onClick={onClick}
          className="flex h-full w-11 items-center justify-center text-muted transition-colors hover:bg-surface-hover hover:text-foreground"
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}
