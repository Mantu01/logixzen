"use client";

import * as React from "react";
import { useEffect } from "react";
import * as JsxRuntime from "react/jsx-runtime";
import { BrandMark } from "@logixzen/ui/components/brand-mark";
import { Button } from "@logixzen/ui/components/ui/button";
import { Textarea } from "@logixzen/ui/components/ui/textarea";
import { Markdown } from "@/components/markdown";
import type { AddonEvent, AddonHostGlobal, AddonInfo } from "@/shared/addons";
import {
  registerAddonSlots,
  setInstalledAddonsSnapshot,
  unregisterAddonSlots,
} from "@/lib/addons/registry";

declare global {
  interface Window {
    __LOGIXZEN_ADDON_HOST__?: AddonHostGlobal;
  }
}

const eventListeners = new Map<string, Set<(payload: unknown) => void>>();

function ensureEventSubscription(): void {
  const api = typeof window !== "undefined" ? window.logixzen?.addons : undefined;
  if (!api?.onEvent) return;
  const g = window as unknown as { __LOGIXZEN_ADDON_EVENT_SUB__?: () => void };
  if (g.__LOGIXZEN_ADDON_EVENT_SUB__) return;
  g.__LOGIXZEN_ADDON_EVENT_SUB__ = api.onEvent((event: AddonEvent) => {
    const set = eventListeners.get(`${event.id}:${event.channel}`);
    if (!set) return;
    for (const cb of Array.from(set)) {
      try {
        cb(event.payload);
      } catch {}
    }
  });
}

function ensureHostGlobal(): void {
  if (typeof window === "undefined") return;
  ensureEventSubscription();
  if (window.__LOGIXZEN_ADDON_HOST__ !== undefined) return;

  window.__LOGIXZEN_ADDON_HOST__ = {
    apiVersion: 1,
    react: React,
    jsxRuntime: JsxRuntime,
    ui: { Button, Textarea, Markdown, BrandMark },
    invoke: (id, channel, payload) => {
      if (!window.logixzen?.addons) {
        return Promise.reject(new Error("Desktop add-on bridge unavailable."));
      }
      return window.logixzen.addons.invoke(id, channel, payload);
    },
    onEvent: (id, channel, callback) => {
      ensureEventSubscription();
      const key = `${id}:${channel}`;
      let set = eventListeners.get(key);
      if (!set) {
        set = new Set();
        eventListeners.set(key, set);
      }
      set.add(callback);
      return () => {
        set?.delete(callback);
        if (set && set.size === 0) {
          eventListeners.delete(key);
        }
      };
    },
    register: (id, reactVersion, registrations) => {
      if (reactVersion !== React.version) {
        throw new Error(
          `Add-on "${id}" built for React ${reactVersion}, host uses React ${React.version}.`,
        );
      }
      registerAddonSlots(id, registrations);
    },
    log: (id, level, message) => {
      const text = `[addon:${id}] ${message}`;
      if (level === "error") console.error(text);
      else if (level === "warn") console.warn(text);
      else console.info(text);
    },
  };
}

function removeAddonAssets(addonId: string): void {
  for (const node of document.querySelectorAll(
    `[data-logixzen-addon="${CSS.escape(addonId)}"]`,
  )) {
    node.remove();
  }
  unregisterAddonSlots(addonId);
}

function appendStylesheet(addonId: string, href: string): Promise<void> {
  return new Promise((resolve) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = href;
    link.dataset.logixzenAddon = addonId;
    link.onload = () => resolve();
    link.onerror = () => resolve();
    document.head.appendChild(link);
  });
}

function appendScript(addonId: string, src: string): Promise<void> {
  return new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = src;
    script.async = false;
    script.dataset.logixzenAddon = addonId;
    script.onload = () => resolve();
    script.onerror = () => {
      console.error(`Failed to load add-on script ${src}`);
      resolve();
    };
    document.head.appendChild(script);
  });
}

export function AddonHost(): null {
  useEffect(() => {
    ensureHostGlobal();
    const api = window.logixzen?.addons;
    if (!api) return;

    let cancelled = false;
    const loadedVersions = new Map<string, string>();

    const syncAddons = async (addons: AddonInfo[]): Promise<void> => {
      if (cancelled) return;
      setInstalledAddonsSnapshot(addons);

      const activeIds = new Set<string>();
      for (const addon of addons) {
        if (!addon.enabled || addon.state !== "active" || !addon.renderer) {
          continue;
        }
        activeIds.add(addon.id);
        const signature = `${addon.version}`;
        if (loadedVersions.get(addon.id) === signature) {
          continue;
        }
        removeAddonAssets(addon.id);
        loadedVersions.set(addon.id, signature);

        for (const stylePath of addon.styles) {
          const href = `logixzen-addon://${addon.id}/${stylePath}?v=${encodeURIComponent(addon.version)}`;
          await appendStylesheet(addon.id, href);
        }
        if (cancelled) return;
        const scriptSrc = `logixzen-addon://${addon.id}/${addon.renderer}?v=${encodeURIComponent(addon.version)}`;
        await appendScript(addon.id, scriptSrc);
      }

      for (const loadedId of Array.from(loadedVersions.keys())) {
        if (!activeIds.has(loadedId)) {
          loadedVersions.delete(loadedId);
          removeAddonAssets(loadedId);
        }
      }
    };

    void api
      .list()
      .then((addons) => syncAddons(addons))
      .catch(() => undefined);

    const unsubscribe = api.onChanged((addons) => {
      void syncAddons(addons);
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  return null;
}
