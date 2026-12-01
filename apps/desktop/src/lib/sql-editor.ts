import type { TableInfo } from "@/shared/desktop-api";

export function tableMapFrom(tables: TableInfo[]): Record<string, string[]> {
  return Object.fromEntries(
    tables.map((table) => [
      table.name,
      table.columns.map((column) => column.name),
    ]),
  );
}
