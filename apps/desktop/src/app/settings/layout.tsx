import { WorkspaceShellLayout } from "@/components/app-shell/workspace-shell-layout";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <WorkspaceShellLayout>{children}</WorkspaceShellLayout>;
}
