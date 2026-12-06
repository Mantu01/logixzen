"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { usePanelRef, type PanelSize } from "react-resizable-panels";
import { readUiPref, UI_PREF_EVENT, writeUiPref } from "@/lib/native-storage";

export function usePanelCollapse(
  storageKey: string,
  defaultCollapsed = false,
  options?: { shortcut?: boolean },
) {
  const panelRef = usePanelRef();

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const onCustom = (event: Event): void => {
        const custom = event as CustomEvent<string>;
        if (custom.detail === "*" || custom.detail === storageKey) {
          onStoreChange();
        }
      };
      window.addEventListener(UI_PREF_EVENT, onCustom);
      return () => {
        window.removeEventListener(UI_PREF_EVENT, onCustom);
      };
    },
    [storageKey],
  );

  const getSnapshot = useCallback((): boolean => {
    const stored = readUiPref(storageKey);
    return stored === null ? defaultCollapsed : stored === "true";
  }, [storageKey, defaultCollapsed]);

  const collapsed = useSyncExternalStore(
    subscribe,
    getSnapshot,
    () => defaultCollapsed,
  );

  const persist = useCallback(
    (next: boolean): void => {
      if (next === getSnapshot()) return;
      writeUiPref(storageKey, String(next));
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
