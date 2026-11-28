"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePanelRef, type PanelSize } from "react-resizable-panels";

export function usePanelCollapse(
  storageKey: string,
  defaultCollapsed = false,
) {
  const panelRef = usePanelRef();
  const [collapsed, setCollapsed] = useState<boolean>(defaultCollapsed);
  const collapsedRef = useRef(collapsed);

  const persist = useCallback(
    (next: boolean): void => {
      if (next === collapsedRef.current) return;
      collapsedRef.current = next;
      setCollapsed(next);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(storageKey, String(next));
      }
    },
    [storageKey],
  );

  useEffect(() => {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null) return;
    const next = stored === "true";
    if (next === collapsedRef.current) return;
    collapsedRef.current = next;
    setCollapsed(next);
    const panel = panelRef.current;
    if (panel) {
      if (next) panel.collapse();
      else panel.expand();
    }
  }, [panelRef, storageKey]);

  const toggle = useCallback((): void => {
    const panel = panelRef.current;
    if (!panel) return;
    if (panel.isCollapsed()) {
      panel.expand();
      persist(false);
    } else {
      panel.collapse();
      persist(true);
    }
  }, [panelRef, persist]);

  const handleResize = useCallback(
    (size: PanelSize): void => {
      const next = panelRef.current?.isCollapsed() ?? size.inPixels <= 40;
      persist(next);
    },
    [panelRef, persist],
  );

  return {
    panelRef,
    collapsed,
    collapsedRef,
    toggle,
    handleResize,
  };
}
