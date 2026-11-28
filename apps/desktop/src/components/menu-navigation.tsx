"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function MenuNavigation(): null {
  const router = useRouter();

  useEffect(() => {
    const onCustomNavigate = (event: Event): void => {
      const custom = event as CustomEvent<string>;
      if (typeof custom.detail === "string" && custom.detail.startsWith("/")) {
        router.push(custom.detail);
      }
    };
    window.addEventListener("logixzen:navigate", onCustomNavigate);
    const bridge = window.logixzen;
    const unsubscribe = bridge?.menu.onNavigate((path) => {
      router.push(path);
    });
    return () => {
      window.removeEventListener("logixzen:navigate", onCustomNavigate);
      unsubscribe?.();
    };
  }, [router]);

  return null;
}
