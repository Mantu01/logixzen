"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePanelRef, type PanelSize } from "react-resizable-panels";

const PANEL_EVENT = "logixzen:panel-collapse-change";

export function usePanelCollapse(
  storageKey: string,
  defaultCollapsed = false,
  options?: { shortcut?: boolean },
) {
  const panelRef = usePanelRef();

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const onStorage = (event: StorageEvent): void => {
        if (event.key === null || event.key === storageKey) onStoreChange();
      };
      const onCustom = (event: Event): void => {
        const custom = event as CustomEvent<string>;
        if (custom.detail === storageKey) onStoreChange();
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(PANEL_EVENT, onCustom);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(PANEL_EVENT, onCustom);
      };
    },
    [storageKey],
  );

  const getSnapshot = useCallback((): boolean => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      return stored === null ? defaultCollapsed : stored === "true";
    } catch {
      return defaultCollapsed;
    }
  }, [storageKey, defaultCollapsed]);

  const collapsed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => defaultCollapsed,
  );

  const persist = useCallback(
    (next: boolean): void => {
      if (next === getSnapshot()) return;
      try {
        window.localStorage.setItem(storageKey, String(next));
        window.dispatchEvent(new CustomEvent(PANEL_EVENT, { detail: storageKey }));
      } catch {}
    },
    [getSnapshot, storageKey],
  );

  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (collapsed && !panel.isCollapsed()) panel.collapse();
    else if (!collapsed && panel.isCollapsed()) panel.expand();
  }, [collapsed, panelRef]);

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

  useEffect(() => {
    if (!options?.shortcut) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.shiftKey &&
        event.key.toLowerCase() === "b"
      ) {
        event.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [options?.shortcut, toggle]);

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
    toggle,
    handleResize,
  };
}
