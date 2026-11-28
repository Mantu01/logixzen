"use client";

import { Box } from "lucide-react";
import { Panel } from "@logixzen/ui/components/panel";
import { StatusChip } from "@logixzen/ui/components/ui/status-chip";

export function ContainerEnvironmentsSection(): React.ReactElement {
  return (
    <Panel
      title="Container environments"
      description="Container environments — Coming Soon"
      actions={<StatusChip tone="info">Coming Soon</StatusChip>}
    >
      <div className="flex items-start gap-2.5 px-3 py-3.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center border border-border bg-surface-alt text-primary">
          <Box className="size-3.5" />
        </span>
        <div className="min-w-0">
          <div className="text-[12px] font-semibold text-foreground">
            Container environments — Coming Soon
          </div>
          <p className="mt-0.5 max-w-2xl text-[11px] leading-relaxed text-muted">
            Docker container support for isolated SQL database images with
            persistent storage and automatic port binding is planned for a
            future release.
          </p>
        </div>
      </div>
    </Panel>
  );
}
