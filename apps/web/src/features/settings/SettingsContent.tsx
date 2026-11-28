"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Bot,
  Database,
  Download,
  ExternalLink,
  Info,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Upload,
} from "lucide-react";
import { AboutSection } from "@logixzen/ui/components/about-section";
import { PageShell } from "@logixzen/ui/components/page-header";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@logixzen/ui/components/ui/alert-dialog";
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
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@logixzen/ui/components/ui/select";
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
import { ImportDialog } from "@/components/import/ImportDialog";
import { AiConfigSection } from "@/components/settings/AiConfigSection";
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

export function SettingsContent(): React.ReactElement {
  const { settings, setTheme, setFontSize, exportProgress, resetProgress } =
    useProgressStore();
  const appTheme = useThemeStore((state) => state.theme);
  const setAppTheme = useThemeStore((state) => state.setTheme);
  const [importOpen, setImportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<
    "combined" | "questions" | "schema" | "notes"
  >("combined");

  const handleThemeChange = (nextTheme: ThemeChoice): void => {
    setTheme(nextTheme);
    setAppTheme(nextTheme);
  };

  const handleExportProgress = (): void => {
    const data = exportProgress();
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `logixzen-progress-${new Date().toISOString().split("T")[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <PageShell
      title="Settings"
      subtitle="Appearance, editor typography, AI provider, and browser storage"
      showBack
      fallbackBackHref="/home"
      breadcrumbs={[
        { label: "Home", href: "/home" },
        { label: "Settings" },
      ]}
      actions={
        <Button asChild variant="outline" size="sm" className="h-7 border-border text-[11px]">
          <Link href="/playground">
            <ExternalLink data-icon="inline-start" />
            Open SQL Editor
          </Link>
        </Button>
      }
    >
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 px-3 py-4 sm:px-4">
        <Tabs defaultValue="appearance" className="gap-4">
          <TabsList variant="line" className="w-full justify-start overflow-x-auto">
            <TabsTrigger value="appearance">
              <Palette data-icon="inline-start" />
              Appearance
            </TabsTrigger>
            <TabsTrigger value="ai">
              <Bot data-icon="inline-start" />
              AI Assistant
            </TabsTrigger>
            <TabsTrigger value="data">
              <Database data-icon="inline-start" />
              Data Management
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
                  Switch between light and dark editor themes or match system
                  appearance.
                </CardDescription>
                <CardAction>
                  <Badge variant="outline" className="font-mono uppercase">
                    {appTheme}
                  </Badge>
                </CardAction>
              </CardHeader>
              <CardContent>
                <ToggleGroup
                  type="single"
                  value={settings.theme}
                  onValueChange={(value) => {
                    if (value) handleThemeChange(value as ThemeChoice);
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
                  <CardTitle>Editor typography</CardTitle>
                </div>
                <CardDescription>
                  Configure monospace SQL editor font size in pixels.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-5">
                <Field>
                  <div className="flex items-center justify-between gap-2">
                    <FieldLabel htmlFor="web-editor-font-size">
                      Editor font size
                    </FieldLabel>
                    <Badge variant="secondary" className="numeric font-mono">
                      {settings.editorFontSize}px
                    </Badge>
                  </div>
                  <Slider
                    id="web-editor-font-size"
                    aria-label="Editor font size"
                    value={[settings.editorFontSize]}
                    min={12}
                    max={20}
                    step={1}
                    onValueChange={(values) => {
                      const size = values[0];
                      if (size !== undefined) setFontSize(size);
                    }}
                    className="max-w-sm"
                  />
                </Field>

                <Separator />

                <div className="flex flex-col gap-2">
                  <span className="section-label">Live SQL preview</span>
                  <div className="overflow-x-auto border border-border bg-editor p-3">
                    <pre
                      className="font-mono leading-relaxed text-foreground"
                      style={{ fontSize: settings.editorFontSize }}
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

          <TabsContent value="ai">
            <AiConfigSection />
          </TabsContent>

          <TabsContent value="data" className="flex flex-col gap-4">
            <Card>
              <CardHeader className="border-b border-border">
                <CardTitle>Backup & import</CardTitle>
                <CardDescription>
                  Export solved questions, streaks, or import datasets and
                  progress backups into local browser storage.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FieldGroup>
                  <Field orientation="responsive">
                    <FieldContent>
                      <FieldTitle>Export progress bundle</FieldTitle>
                      <FieldDescription>
                        Download local practice metrics and solved history as JSON.
                      </FieldDescription>
                    </FieldContent>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={exportFormat}
                        onValueChange={(v) =>
                          setExportFormat(v as typeof exportFormat)
                        }
                      >
                        <SelectTrigger className="w-40 font-mono text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            <SelectItem value="combined">Combined (All)</SelectItem>
                            <SelectItem value="questions">Questions Only</SelectItem>
                            <SelectItem value="schema">Schema Only</SelectItem>
                            <SelectItem value="notes">Notes Only</SelectItem>
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleExportProgress}
                      >
                        <Download data-icon="inline-start" />
                        Export
                      </Button>
                    </div>
                  </Field>

                  <Separator />

                  <Field orientation="responsive">
                    <FieldContent>
                      <FieldTitle>Import workspace data</FieldTitle>
                      <FieldDescription>
                        Load SQL scripts, CSV tables, SQLite files, or progress
                        snapshots.
                      </FieldDescription>
                    </FieldContent>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setImportOpen(true)}
                    >
                      <Upload data-icon="inline-start" />
                      Import Data
                    </Button>
                  </Field>

                  <Separator />

                  <Field orientation="responsive">
                    <FieldContent>
                      <FieldTitle className="text-destructive">
                        Reset local progress
                      </FieldTitle>
                      <FieldDescription>
                        Clear all solved questions, earned points, streaks, and
                        unlocked badges from this browser.
                      </FieldDescription>
                    </FieldContent>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button type="button" variant="destructive" size="sm">
                          <RotateCcw data-icon="inline-start" />
                          Reset Progress
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Reset all practice progress?</AlertDialogTitle>
                          <AlertDialogDescription>
                            All solved question records, points, streaks, and
                            earned badges stored in this browser will be erased.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            variant="destructive"
                            onClick={resetProgress}
                          >
                            Reset Progress
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="about">
            <AboutSection
              appName="LogixZen Web"
              version="0.1.0"
              description="Browser-based SQL practice platform powered by WebAssembly SQLite and local persistence."
              runtime="Browser (Next.js App Router + WebAssembly)"
              engine="sql.js (SQLite WASM)"
              storageModel="Browser localStorage + WebCrypto encrypted AI keys"
              dialects={["SQLite (WASM)"]}
              stack={["Next.js 16", "React 19", "sql.js", "Monaco Editor", "shadcn/ui"]}
              shortcuts={[
                { keys: "Ctrl+Enter", action: "Execute SQL query" },
                { keys: "Double-click", action: "Rename saved SQL snippet" },
              ]}
            />
          </TabsContent>
        </Tabs>
      </div>

      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} />
    </PageShell>
  );
}
