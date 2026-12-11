import type { Metadata, Viewport } from "next";
import { Providers } from "@/components/providers/Providers";
import AppShell from "@/components/AppShell";
import { cn } from "@logixzen/ui/lib/utils";
import "./globals.css";

export const metadata: Metadata = {
  title: "LogixZen — SQL Practice Platform",
  description: "Learn SQL interactively with offline-first practice",
  manifest: "/manifest.json",
};

export const viewport: Viewport = {
  themeColor: "#0D1117",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={cn("dark h-full font-sans antialiased")}
      data-theme="dark"
      suppressHydrationWarning
    >
      <body className="flex h-screen flex-col overflow-hidden bg-background text-foreground">
        <Providers>
          <AppShell>{children}</AppShell>
        </Providers>
      </body>
    </html>
  );
}
