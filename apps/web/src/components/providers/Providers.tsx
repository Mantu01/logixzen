"use client";

import { TooltipProvider } from "@logixzen/ui/components/ui/tooltip";
import { StoreProvider } from "./StoreProvider";
import { ThemeWatcher } from "./ThemeWatcher";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <StoreProvider>
      <ThemeWatcher />
      <TooltipProvider delayDuration={200}>{children}</TooltipProvider>
    </StoreProvider>
  );
}
