"use client";

import type { ReactNode } from "react";
import { SidebarInset, SidebarProvider } from "@logixzen/ui/components/ui/sidebar";
import {
  AppSidebar,
  useDesktopSidebarCollapsed,
} from "@/components/app-shell/app-sidebar";

export function WorkspaceShellLayout({ children }: { children: ReactNode }) {
  const [collapsed, setCollapsed] = useDesktopSidebarCollapsed();
  return (
    <SidebarProvider
      open={!collapsed}
      onOpenChange={(open) => setCollapsed(!open)}
    >
      <AppSidebar />
      <SidebarInset>{children}</SidebarInset>
    </SidebarProvider>
  );
}
