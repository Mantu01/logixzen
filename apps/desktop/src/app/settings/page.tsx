"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Database,
  ExternalLink,
  Info,
  Monitor,
  Moon,
  Package,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Sun,
} from "lucide-react";
import { AboutSection } from "@logixzen/ui/components/about-section";
import { PageShell } from "@logixzen/ui/components/page-header";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { Badge } from "@logixzen/ui/components/ui/badge";
import { Button } from "@logixzen/ui/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@logixzen/ui/components/ui/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@logixzen/ui/components/ui/field";
import { Separator } from "@logixzen/ui/components/ui/separator";
import { Slider } from "@logixzen/ui/components/ui/slider";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@logixzen/ui/components/ui/tabs";
import {
  ToggleGroup,
  ToggleGroupItem,
} from "@logixzen/ui/components/ui/toggle-group";
import { AddonSlot } from "@/components/addons/addon-slot";
import { useAddonSlot } from "@/lib/addons/use-addon-slot";
import { AddonsTab } from "@/app/settings/addons-tab";
import { useDesktopBridge } from "@/hooks/use-desktop-bridge";
import { useSqlStore } from "@/sql/useSqlStore";
import { usePackStore } from "@/stores/usePackStore";
import { useProgressStore } from "@/stores/useProgressStore";
import { useThemeStore } from "@/stores/useThemeStore";

type ThemeChoice = "light" | "dark" | "system";

const THEME_OPTIONS: Array<{
  value: ThemeChoice;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
  { value: "system", label: "System", icon: Monitor },
];

type SettingsTabValue =
  | "appearance"
  | "addons"
  | "assistant"
  | "engines"
  | "about";

function normalizeTabParam(raw: string | null): SettingsTabValue {
  if (
    raw === "addons" ||
    raw === "assistant" ||
    raw === "engines" ||
    raw === "about"
  ) {
    return raw;
  }
  return "appearance";
}

function SettingsContent(): React.ReactElement {
  const router = useRouter();
  const searchParams = useSearchParams();
  const activeTab = normalizeTabParam(searchParams.get("tab"));
  const settingsSlotEntries = useAddonSlot("settings.sections");

  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  const editorFontSize = useProgressStore(
    (state) => state.settings.editorFontSize,
  );
  const setEditorFontSize = useProgressStore(
    (state) => state.setEditorFontSize,
  );
  const resultFontSize = useProgressStore(
    (state) => state.settings.resultFontSize,
  );
  const setResultFontSize = useProgressStore(
    (state) => state.setResultFontSize,
  );
  const connected = useDesktopBridge();
  const activeEngineName = useSqlStore((state) => state.activeEngineName);
  const activeDialect = useSqlStore((state) => state.activeDialect);
  const databasesCount = usePackStore((state) => state.databases.length);
  const questionsCount = usePackStore((state) => state.questions.length);
  const notesCount = usePackStore((state) => state.notes.length);

  const [runtimeLabel, setRuntimeLabel] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.logixzen?.setup?.snapshot) {
      void window.logixzen.setup.snapshot().then((res) => {
        if (res.ok) {
          setRuntimeLabel(
            `Electron ${res.data.runtime.electron} · Node ${res.data.runtime.node} (${res.data.arch})`,
          );
        }
      });
    }
  }, []);

  return (
    <PageShell
      title="Settings"
      subtitle="Appearance, editor typography, add-ons, and local database engines"
      showBack
      breadcrumbs={[
        { label: "Editor", href: "/playground" },
        { label: "Settings" },
      ]}
      actions={
        <Button asChild variant="outline" size="xs">
          <Link href="/playground">
            <ExternalLink data-icon="inline-start" />
            SQL Editor
          </Link>
        </Button>
      }
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-3 py-4 sm:px-5">
        <Tabs
          value={activeTab}
          onValueChange={(next) => {
            const tab = normalizeTabParam(next);
            router.replace(
              tab === "appearance" ? "/settings" : `/settings?tab=${tab}`,
            );
          }}
          className="gap-4"
        >
          <TabsList variant="line" className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="appearance">
              <Palette data-icon="inline-start" />
              Appearance
            </TabsTrigger>
            <TabsTrigger value="addons">
              <Package data-icon="inline-start" />
              Add-ons
            </TabsTrigger>
            {settingsSlotEntries.length > 0 || activeTab === "assistant" ? (
              <TabsTrigger value="assistant">
                <Sparkles data-icon="inline-start" />
                Assistant
              </TabsTrigger>
            ) : null}
            <TabsTrigger value="engines">
              <Database data-icon="inline-start" />
              Engines & Storage
            </TabsTrigger>
            <TabsTrigger value="about">
              <Info data-icon="inline-start" />
              About
            </TabsTrigger>
          </TabsList>

          <TabsContent value="appearance" className="flex flex-col gap-4">
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>Interface theme</CardTitle>
                <CardDescription>
                  Switch between high-contrast light and dark editor surfaces or
                  follow your operating system preference.
                </CardDescription>
                <CardAction>
                  <Badge variant="outline" className="font-mono uppercase">
                    {theme}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <ToggleGroup
                  type="single"
                  value={theme}
                  onValueChange={(value) => {
                    if (value) setTheme(value as ThemeChoice);
                  }}
                  className="w-full sm:w-auto"
                >
                  {THEME_OPTIONS.map((option) => {
                    const Icon = option.icon;
                    return (
                      <ToggleGroupItem key={option.value} value={option.value}>
                        <Icon data-icon="inline-start" />
                        {option.label}
                      </ToggleGroupItem>
                    );
                  })}
                </ToggleGroup>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b border-border">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="size-4 text-primary" />
                  <CardTitle>Editor & grid typography</CardTitle>
                </div>
                <CardDescription>
                  Adjust monospace sizing for SQL queries and tabular result
                  cells independently.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <FieldGroup className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                  <Field>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="editor-font-size">
                        Editor font size
                      </FieldLabel>
                      <Badge variant="secondary" className="numeric font-mono">
                        {editorFontSize}px
                      </Badge>
                    </div>
                    <Slider
                      id="editor-font-size"
                      aria-label="Editor font size"
                      value={[editorFontSize]}
                      min={10}
                      max={22}
                      step={1}
                      onValueChange={(values) => {
                        const size = values[0];
                        if (size !== undefined) setEditorFontSize(size);
                      }}
                    />
                    <FieldDescription>
                      Ctrl + mouse wheel inside editor zooms dynamically.
                    </FieldDescription>
                  </Field>

                  <Field>
                    <div className="flex items-center justify-between gap-2">
                      <FieldLabel htmlFor="result-font-size">
                        Result grid font size
                      </FieldLabel>
                      <Badge variant="secondary" className="numeric font-mono">
                        {resultFontSize}px
                      </Badge>
                    </div>
                    <Slider
                      id="result-font-size"
                      aria-label="Result font size"
                      value={[resultFontSize]}
                      min={10}
                      max={22}
                      step={1}
                      onValueChange={(values) => {
                        const size = values[0];
                        if (size !== undefined) setResultFontSize(size);
                      }}
                    />
                    <FieldDescription>
                      Controls table cells in Playground and Practice grids.
                    </FieldDescription>
                  </Field>
                </FieldGroup>

                <Separator />

                <div className="flex flex-col gap-2">
                  <span className="section-label">Live SQL preview</span>
                  <div className="overflow-x-auto border border-border bg-editor p-3">
                    <pre
                      className="font-mono leading-relaxed text-foreground"
                      style={{ fontSize: editorFontSize }}
                    >
                      {
                        "SELECT u.name, COUNT(o.id) AS orders\nFROM users u\nJOIN orders o ON o.user_id = u.id\nGROUP BY u.id, u.name\nORDER BY orders DESC;"
                      }
                    </pre>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="addons">
            <AddonsTab />
          </TabsContent>

          <TabsContent value="assistant">
            <AddonSlot
              name="settings.sections"
              fallback={
                <Card>
                  <CardHeader className="border-b border-border">
                    <CardTitle>Assistant Add-on Not Installed</CardTitle>
                    <CardDescription>
                      Install or enable the optional Assistant add-on in Data
                      Hub to configure its settings here.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="pt-4">
                    <Button asChild size="sm">
                      <Link href="/import#addons">Open Data Hub</Link>
                    </Button>
                  </CardContent>
                </Card>
              }
            />
          </TabsContent>

          <TabsContent value="engines" className="flex flex-col gap-4">
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>Active SQL engine</CardTitle>
                <CardDescription>
                  Local runtime and connection target used across SQL Editor
                  and Practice grading.
                </CardDescription>
                <CardAction>
                  <Badge variant="outline" className="font-mono uppercase">
                    {activeDialect}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <FieldGroup>
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>Connected engine</FieldTitle>
                      <FieldDescription>{activeEngineName}</FieldDescription>
                    </FieldContent>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/databases">Manage Engines</Link>
                    </Button>
                  </Field>
                  <Separator />
                  <Field orientation="horizontal">
                    <FieldContent>
                      <FieldTitle>Environment runtime</FieldTitle>
                      <FieldDescription>
                        {connected
                          ? (runtimeLabel ?? "Electron (native engine)")
                          : "Browser preview"}
                      </FieldDescription>
                    </FieldContent>
                    <Button asChild size="sm" variant="outline">
                      <Link href="/import">Data Hub</Link>
                    </Button>
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="about">
            <AboutSection
              appName="LogixZen Desktop"
              version="0.1.0"
              description="Local-first SQL workbench, multi-engine practice manager, ER schema visualizer, and reference workspace."
              runtime={
                connected
                  ? (runtimeLabel ?? "Electron (native engine)")
                  : "Browser preview"
              }
              engine={`${activeEngineName} (${activeDialect.toUpperCase()})`}
              storageModel="Local workspace storage + Electron encrypted secrets"
              dialects={["SQLite", "PostgreSQL", "MySQL", "T-SQL"]}
              stack={["Electron 45", "Next.js 16", "React 19", "CodeMirror", "shadcn/ui"]}
              shortcuts={[
                { keys: "Ctrl+Enter", action: "Run SQL query" },
                { keys: "Ctrl+S", action: "Save file / submit query" },
                { keys: "Ctrl+N / Ctrl+O", action: "New tab / Open .sql file" },
                { keys: "Ctrl+\\", action: "Toggle sidebar" },
                { keys: "Ctrl+,", action: "Open Settings" },
              ]}
              extraRows={[
                {
                  label: "Loaded content",
                  value: `${databasesCount} databases · ${questionsCount} questions · ${notesCount} notes`,
                },
              ]}
            />
          </TabsContent>
        </Tabs>
      </div>
    </PageShell>
  );
}

export default function SettingsPage(): React.ReactElement {
  return (
    <Suspense fallback={<LoadingSpinner />}>
      <SettingsContent />
    </Suspense>
  );
}
