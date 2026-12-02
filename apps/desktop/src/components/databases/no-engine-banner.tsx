"use client";

import Link from "next/link";
import { AlertTriangle } from "lucide-react";
import { Alert } from "@logixzen/ui/components/ui/alert";
import { Button } from "@logixzen/ui/components/ui/button";
import { useSqlStore } from "@/sql/useSqlStore";

export function NoEngineBanner(): React.ReactElement | null {
  const engineInstalled = useSqlStore((state) => state.engineInstalled);
  const connectionStatus = useSqlStore((state) => state.connectionStatus);

  if (engineInstalled || connectionStatus === "connecting") {
    return null;
  }

  return (
    <Alert
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 border-x-0 border-t-0 border-warning/40 bg-warning/10 px-3 py-2 text-[11.5px]"
    >
      <div className="flex min-w-0 items-center gap-2 text-foreground">
        <AlertTriangle className="size-3.5 shrink-0 text-warning" />
        <span>
          No SQL engine installed — open Engines or Engine Setup to install
          SQLite, PostgreSQL, MySQL, or SQL Server.
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-6 border-border px-2 text-[11px]"
        >
          <Link href="/engines">Engines</Link>
        </Button>
        <Button asChild size="sm" className="h-6 px-2 text-[11px]">
          <Link href="/setup">Engine Setup</Link>
        </Button>
      </div>
    </Alert>
  );
}
