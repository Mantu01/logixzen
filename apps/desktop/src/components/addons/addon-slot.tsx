"use client";

import * as React from "react";
import type { AddonSlotContext, SlotName } from "@/shared/addons";
import { useAddonSlot } from "@/lib/addons/use-addon-slot";

interface AddonErrorBoundaryProps {
  addonId: string;
  children: React.ReactNode;
}

interface AddonErrorBoundaryState {
  failed: boolean;
}

class AddonErrorBoundary extends React.Component<
  AddonErrorBoundaryProps,
  AddonErrorBoundaryState
> {
  constructor(props: AddonErrorBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError(): AddonErrorBoundaryState {
    return { failed: true };
  }

  override componentDidCatch(error: Error): void {
    console.error(`[addon:${this.props.addonId}] slot render error`, error);
  }

  override render(): React.ReactNode {
    if (this.state.failed) return null;
    return this.props.children;
  }
}

export function AddonSlot({
  name,
  context = {},
  fallback = null,
}: {
  name: SlotName;
  context?: AddonSlotContext;
  fallback?: React.ReactNode;
}): React.ReactNode {
  const entries = useAddonSlot(name);
  if (entries.length === 0) {
    return fallback;
  }

  return (
    <>
      {entries.map((entry, index) => (
        <AddonErrorBoundary
          key={`${entry.addonId}-${entry.slot}-${index}`}
          addonId={entry.addonId}
        >
          {entry.render(context) as React.ReactNode}
        </AddonErrorBoundary>
      ))}
    </>
  );
}
