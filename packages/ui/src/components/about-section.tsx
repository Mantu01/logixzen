"use client";

import * as React from "react";
import {
  Cpu,
  Database,
  ExternalLink,
  HardDrive,
  IndianRupee,
  Keyboard,
  Layers,
  ShieldCheck,
} from "lucide-react";
import { BrandMark } from "./brand-mark";
import { DONATE_URL, openDonateUrl } from "./top-bar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "./ui/card";
import { Separator } from "./ui/separator";

export interface AboutInfoRow {
  label: string;
  value: string;
}

export interface AboutShortcut {
  keys: string;
  action: string;
}

export interface AboutSectionProps {
  appName: string;
  version: string;
  description: string;
  runtime: string;
  engine: string;
  storageModel: string;
  dialects: string[];
  stack: string[];
  shortcuts: AboutShortcut[];
  extraRows?: AboutInfoRow[];
}

export function AboutSection({
  appName,
  version,
  description,
  runtime,
  engine,
  storageModel,
  dialects,
  stack,
  shortcuts,
  extraRows = [],
}: AboutSectionProps): React.ReactElement {
  const rows: AboutInfoRow[] = [
    { label: "Application", value: appName },
    { label: "Version", value: version },
    { label: "Runtime", value: runtime },
    { label: "Active engine", value: engine },
    { label: "Storage & security", value: storageModel },
    ...extraRows,
  ];

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="border-b border-border">
          <div className="flex items-center gap-3">
            <BrandMark size="md" showName={false} />
            <div className="flex flex-col gap-0.5">
              <CardTitle className="text-[14px]">{appName}</CardTitle>
              <CardDescription>{description}</CardDescription>
            </div>
          </div>
          <CardAction>
            <Badge variant="outline" className="numeric font-mono">
              v{version}
            </Badge>
          </CardAction>
        </CardHeader>

        <CardContent className="flex flex-col gap-4">
          <div className="grid grid-cols-1 divide-y divide-border border border-border bg-surface-alt/40 text-[12px]">
            {rows.map((row) => (
              <div
                key={row.label}
                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
              >
                <span className="text-muted">{row.label}</span>
                <span className="font-mono text-[11.5px] font-medium text-foreground">
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2 border border-border bg-surface p-3">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground">
                <Database className="size-3.5 text-primary" />
                Supported SQL dialects
              </div>
              <div className="flex flex-wrap gap-1.5">
                {dialects.map((dialect) => (
                  <Badge key={dialect} variant="secondary" className="font-mono">
                    {dialect}
                  </Badge>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2 border border-border bg-surface p-3">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-foreground">
                <Layers className="size-3.5 text-primary" />
                Core architecture
              </div>
              <div className="flex flex-wrap gap-1.5">
                {stack.map((item) => (
                  <Badge key={item} variant="outline" className="font-mono">
                    {item}
                  </Badge>
                ))}
              </div>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex-wrap justify-between gap-3">
          <div className="flex items-center gap-2 text-[11.5px] text-muted">
            <ShieldCheck className="size-3.5 text-success" />
            <span>
              Local-first execution — queries run directly on your machine.
            </span>
          </div>
          <Button type="button" variant="outline" size="xs" onClick={openDonateUrl}>
            <IndianRupee data-icon="inline-start" />
            Support LogixZen
            <ExternalLink data-icon="inline-end" />
          </Button>
        </CardFooter>
      </Card>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <Card size="sm">
          <CardHeader className="border-b border-border">
            <div className="flex items-center gap-2">
              <Keyboard className="size-3.5 text-primary" />
              <CardTitle>Keyboard shortcuts</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col divide-y divide-border p-0">
            {shortcuts.map((shortcut) => (
              <div
                key={shortcut.keys}
                className="flex items-center justify-between gap-2 px-3 py-2 text-[11.5px]"
              >
                <span className="text-muted">{shortcut.action}</span>
                <kbd className="border border-border bg-surface-alt px-1.5 py-0.5 font-mono text-[10.5px] text-foreground">
                  {shortcut.keys}
                </kbd>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardHeader className="border-b border-border">
            <div className="flex items-center gap-2">
              <Cpu className="size-3.5 text-primary" />
              <CardTitle>Design & attribution</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3 text-[12px] text-muted">
            <div className="flex items-start gap-2">
              <HardDrive className="mt-0.5 size-3.5 shrink-0 text-primary" />
              <span>
                Built for deterministic offline SQL practice, schema inspection,
                and interactive query grading without external cloud
                dependencies.
              </span>
            </div>
            <Separator />
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span>Author</span>
              <span className="font-mono font-medium text-foreground">
                Mantu Kumar
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <span>Donation link</span>
              <button
                type="button"
                onClick={openDonateUrl}
                className="font-mono text-primary hover:underline"
              >
                {DONATE_URL.replace("https://", "")}
              </button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
