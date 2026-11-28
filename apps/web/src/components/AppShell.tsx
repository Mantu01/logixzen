"use client";

import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  GraduationCap,
  Home,
  Layers,
  Network,
  Settings,
  Terminal,
} from "lucide-react";
import { AppTopBar } from "@logixzen/ui/components/top-bar";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
import {
  WorkspaceSidebar,
  WorkspaceStatusBar,
} from "@logixzen/ui/components/workspace-shell";
import { loadDatasetsCached } from "@/lib/content/clientLoaders";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePlaygroundStore } from "@/stores/usePlaygroundStore";

const STORAGE_KEY = "logixzen.web.sidebar.collapsed";
const COMPACT_BREAKPOINT = 960;
const APP_VERSION = "0.1.0";
const SIDEBAR_EVENT = "logixzen:web-sidebar";

function readCollapsedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  const saved = window.localStorage.getItem(STORAGE_KEY);
  if (saved !== null) return saved === "true";
  return window.innerWidth < COMPACT_BREAKPOINT;
}

function subscribeCollapsed(callback: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  const onResize = (): void => {
    if (
      window.localStorage.getItem(STORAGE_KEY) === null &&
      window.innerWidth < COMPACT_BREAKPOINT
    ) {
      callback();
    }
  };
  window.addEventListener("resize", onResize);
  window.addEventListener("storage", callback);
  window.addEventListener(SIDEBAR_EVENT, callback);
  return () => {
    window.removeEventListener("resize", onResize);
    window.removeEventListener("storage", callback);
    window.removeEventListener(SIDEBAR_EVENT, callback);
  };
}

export default function AppShell({
  children,
}: {
  children: React.ReactNode;
}): React.ReactElement {
  const pathname = usePathname();
  const collapsed = useSyncExternalStore(
    subscribeCollapsed,
    readCollapsedSnapshot,
    () => false,
  );
  const autoSeededRef = useRef(false);

  const engine = useSqlStore((s) => s.engine);
  const isInitialized = useSqlStore((s) => s.isInitialized);
  const isLoading = useSqlStore((s) => s.isLoading);
  const initialize = useSqlStore((s) => s.initialize);
  const schema = useSqlStore((s) => s.schema);
  const error = useSqlStore((s) => s.error);
  const activeDataset = usePlaygroundStore((s) => s.activeDataset);
  const setActiveDataset = usePlaygroundStore((s) => s.setActiveDataset);

  useEffect(() => {
    if (autoSeededRef.current || engine !== null || isLoading) return;
    autoSeededRef.current = true;
    void (async () => {
      try {
        const datasets = await loadDatasetsCached();
        const first = datasets[0];
        if (first) {
          await initialize(first.setupSql);
          setActiveDataset(first.name);
        } else {
          await initialize();
        }
      } catch {
        await initialize();
      }
    })();
  }, [engine, isLoading, initialize, setActiveDataset]);

  const toggle = useCallback((): void => {
    if (typeof window === "undefined") return;
    const current = readCollapsedSnapshot();
    window.localStorage.setItem(STORAGE_KEY, String(!current));
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key === "\\") {
        event.preventDefault();
        toggle();
        return;
      }
      if (mod && event.shiftKey && event.key.toLowerCase() === "b") {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggle]);

  const tableCount = schema?.length ?? 0;

  const isActive = (href: string): boolean => {
    if (href === "/home") return pathname === "/" || pathname === "/home";
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  const groups = useMemo(
    () => [
      {
        label: "SQL",
        items: [
          { href: "/home", label: "Overview", icon: Home },
          { href: "/playground", label: "Editor", icon: Terminal },
          {
            href: "/schema",
            label: "Schema",
            icon: Network,
            count: tableCount > 0 ? tableCount : undefined,
          },
        ],
      },
      {
        label: "Learn",
        items: [
          { href: "/learn", label: "Practice", icon: GraduationCap },
          { href: "/dialect-notes", label: "Notes", icon: BookOpen },
          { href: "/progress", label: "Progress", icon: BarChart3 },
        ],
      },
    ],
    [tableCount],
  );

  const isSettingsRoute = pathname === "/settings";

  const statusDotClass = error
    ? "bg-destructive"
    : isInitialized
      ? "bg-success"
      : "bg-muted-dim";

  return (
    <>
      <AppTopBar
        homeHref="/playground"
        environmentLabel="Browser"
        environmentTone={isInitialized ? "success" : "warning"}
      />

      <div className="flex min-h-0 flex-1">
        {isSettingsRoute ? null : (
          <WorkspaceSidebar
            ariaLabel="SQL workspace sidebar"
            navAriaLabel="SQL Workspace"
            collapsed={collapsed}
            onToggle={toggle}
            shortLabel="SQL"
            headerSlot={
              <Select value="sql">
                <SelectTrigger
                  size="sm"
                  aria-label="Workspace selector"
                  className="h-7 min-w-0 flex-1 border-sidebar-border bg-surface-alt px-2 text-[11px] font-medium"
                >
                  <Layers className="size-3 shrink-0 text-primary" />
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    <SelectItem value="sql" className="text-[11.5px]">
                      SQL
                    </SelectItem>
                  </SelectGroup>
                </SelectContent>
              </Select>
            }
            groups={groups}
            settingsHref="/settings"
            settingsLabel="Settings"
            settingsIcon={Settings}
            isActive={isActive}
          />
        )}

        <main className="min-w-0 flex-1 overflow-hidden">{children}</main>
      </div>

      <WorkspaceStatusBar
        statusDotClass={statusDotClass}
        engineName="SQLite WASM"
        dialectLabel="SQLITE"
        engineTooltip={
          isInitialized
            ? "Connected to in-browser SQLite WASM"
            : error
              ? error
              : "Initializing SQLite WebAssembly engine..."
        }
        datasetLabel={activeDataset ?? "Default"}
        datasetTooltip={
          activeDataset
            ? `Active database: ${activeDataset}`
            : "Local in-memory SQLite session"
        }
        tableCount={tableCount}
        versionLabel={`v${APP_VERSION}`}
        versionTooltip={`LogixZen Web v${APP_VERSION}`}
      />
    </>
  );
}
