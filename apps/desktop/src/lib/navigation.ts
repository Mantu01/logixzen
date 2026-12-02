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
import { getSubjectById, type SubjectId } from "@/lib/subjects";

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

export function getSubjectDefaultHref(subjectId: SubjectId): string {
  const subject = getSubjectById(subjectId);
  if (!subject) return "/playground";
  return subject.features.editor ? subject.routePrefix : `/learn?workspace=${subject.id}`;
}

export function getSubjectNavGroups(subjectId: SubjectId): NavGroup[] {
  const subject = getSubjectById(subjectId) ?? getSubjectById("sql")!;
  const editorHref = subject.routePrefix;

  const subjectItems: NavItem[] = [];
  if (subject.features.editor) {
    subjectItems.push({ href: editorHref, activeMatch: editorHref, label: "Editor", icon: Terminal });
  }
  if (subject.features.databases) {
    subjectItems.push({ href: "/databases", activeMatch: "/databases", label: "Databases", icon: Database });
  }
  if (subject.features.schema) {
    subjectItems.push({ href: "/schema", activeMatch: "/schema", label: "Schema", icon: Network });
  }
  if (subject.features.engines) {
    subjectItems.push({ href: "/engines", activeMatch: "/engines", label: "Engines", icon: Server });
  }
  if (subject.features.dataHub) {
    subjectItems.push({ href: "/import", activeMatch: "/import", label: "Data Hub", icon: Import });
  }

  const learnItems: NavItem[] = [
    { href: `/learn?workspace=${subject.id}`, activeMatch: "/learn", label: "Practice", icon: GraduationCap },
    { href: `/notes?workspace=${subject.id}`, activeMatch: "/notes", label: "Notes", icon: BookOpen },
    { href: "/progress", activeMatch: "/progress", label: "Progress", icon: BarChart3 },
  ];

  const groups: NavGroup[] = [];
  if (subjectItems.length > 0) {
    groups.push({ label: subject.shortLabel, items: subjectItems });
  }
  groups.push({ label: "Learn", items: learnItems });
  return groups;
}

export const SETTINGS_NAV: NavItem = {
  href: "/settings",
  activeMatch: "/settings",
  label: "Settings",
  icon: Settings,
};
