import type { ReactNode } from "react";
import { AppSidebar } from "@/components/app-shell/app-sidebar";

export function WorkspaceShellLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AppSidebar />
      <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
    </>
  );
}
