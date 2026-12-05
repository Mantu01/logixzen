"use client";

import { Suspense, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { isRestorableRoute, saveLastRoute } from "@/lib/workspace-route";

function RouteTracker(): null {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  useEffect(() => {
    if (!isRestorableRoute(pathname)) return;
    const query = searchParams.toString();
    saveLastRoute(query ? `${pathname}?${query}` : pathname);
  }, [pathname, searchParams]);

  return null;
}

export function RoutePersistence(): React.ReactElement {
  return (
    <Suspense fallback={null}>
      <RouteTracker />
    </Suspense>
  );
}
