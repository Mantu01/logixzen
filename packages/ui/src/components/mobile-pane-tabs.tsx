"use client";

import * as React from "react";
import { cn } from "../lib/utils";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";

export interface MobilePaneTabItem<T extends string = string> {
  value: T;
  label: React.ReactNode;
}

export function MobilePaneTabs<T extends string>({
  value,
  onValueChange,
  items,
  className,
}: {
  value: T;
  onValueChange: (value: T) => void;
  items: ReadonlyArray<MobilePaneTabItem<T>>;
  className?: string;
}): React.ReactElement {
  return (
    <Tabs
      value={value}
      onValueChange={(next) => onValueChange(next as T)}
      className={cn("shrink-0 gap-0", className)}
    >
      <TabsList
        variant="line"
        className="grid h-8 w-full auto-cols-fr grid-flow-col gap-0 border-b border-border bg-surface p-0"
      >
        {items.map((item, index) => (
          <TabsTrigger
            key={item.value}
            value={item.value}
            className={cn(
              "h-full flex-1 border-b-2 border-b-transparent text-[11.5px] font-medium data-active:border-b-primary",
              index > 0 && "border-l border-l-border",
            )}
          >
            {item.label}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
