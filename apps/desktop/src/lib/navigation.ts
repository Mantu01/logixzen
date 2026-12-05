import {
  BarChart3,
  BookOpen,
  Database,
  GraduationCap,
  Import,
  Network,
  Server,
  Settings,
  Terminal,
} from "lucide-react";
import { activeSubject } from "@/lib/subjects";

interface NavItem {
  href: string;
  activeMatch?: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  label: string;
  items: NavItem[];
}

export function getDefaultAppHref(): string {
  return activeSubject.href;
}

export function getSqlNavGroups(): NavGroup[] {
  return [
    {
      label: activeSubject.shortLabel,
      items: [
        { href: "/playground", activeMatch: "/playground", label: "Editor", icon: Terminal },
        { href: "/databases", activeMatch: "/databases", label: "Databases", icon: Database },
        { href: "/schema", activeMatch: "/schema", label: "Schema", icon: Network },
        { href: "/engines", activeMatch: "/engines", label: "Engines", icon: Server },
      ],
    },
    {
      label: "Learn",
      items: [
        { href: "/learn", activeMatch: "/learn", label: "Practice", icon: GraduationCap },
        { href: "/notes", activeMatch: "/notes", label: "Notes", icon: BookOpen },
        { href: "/progress", activeMatch: "/progress", label: "Progress", icon: BarChart3 },
        { href: "/import", activeMatch: "/import", label: "Data Hub", icon: Import },
      ],
    },
  ];
}

export const SETTINGS_NAV: NavItem = {
  href: "/settings",
  activeMatch: "/settings",
  label: "Settings",
  icon: Settings,
};
