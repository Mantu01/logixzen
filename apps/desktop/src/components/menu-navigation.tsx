"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function MenuNavigation(): null {
  const router = useRouter();

  useEffect(() => {
    return window.logixzen?.menu.onNavigate((path) => {
      router.push(path);
    });
  }, [router]);

  return null;
}
