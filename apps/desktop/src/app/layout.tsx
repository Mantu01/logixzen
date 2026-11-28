import type { Metadata } from "next";
import { ThemeApplier } from "@/components/theme-applier";
import { TitleBar } from "@/components/title-bar";
import { StatusBar } from "@/components/app-shell/status-bar";
import { TooltipProvider } from "@logixzen/ui/components/ui/tooltip";
import { MenuNavigation } from "@/components/menu-navigation";
import { RoutePersistence } from "@/components/route-persistence";
import { AddonHost } from "@/components/addons/addon-host";
import { cn } from "@logixzen/ui/lib/utils";
import "./globals.css";

export const metadata: Metadata = {
  title: "LogixZen",
  description: "Local-first SQL workbench that runs entirely on your machine.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={cn("dark h-full font-sans antialiased")}
      data-theme="dark"
      suppressHydrationWarning
    >
      <body className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <ThemeApplier />
        <AddonHost />
        <MenuNavigation />
        <RoutePersistence />
        <TooltipProvider delayDuration={200}>
          <TitleBar />
          <div className="flex min-h-0 flex-1">{children}</div>
          <StatusBar />
        </TooltipProvider>
      </body>
    </html>
  );
}
