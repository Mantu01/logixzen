import type { TableInfo } from "@/shared/desktop-api";
import {
  HEADER_HEIGHT,
  NODE_WIDTH,
  ROW_HEIGHT,
  TABLE_ACCENTS,
  X_GAP,
  Y_GAP,
  type CardinalityKind,
  type Point,
  type Relation,
  type RelationEdgeType,
  type TableNode,
} from "./er-types";

function inferCardinality(child: TableInfo, childColumn: string): CardinalityKind {
  const pkCols = new Set(child.primaryKey ?? []);
  for (const col of child.columns) {
    if (col.primaryKey) pkCols.add(col.name);
  }
  const fkCols = new Set(child.foreignKeys.map((key) => key.from));
  if (fkCols.size >= 2 && pkCols.has(childColumn) && pkCols.size >= 2) {
    return "M:N";
  }
  if (pkCols.has(childColumn) && pkCols.size === 1) {
    return "1:1";
  }
  return "1:N";
}

export function buildGraph(tables: TableInfo[]): {
  nodes: TableNode[];
  edges: RelationEdgeType[];
} {
  const byName = new Map(tables.map((t) => [t.name.toLowerCase(), t]));
  const accentByName = new Map<string, string>();
  [...tables]
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((table, idx) => {
      accentByName.set(table.name, TABLE_ACCENTS[idx % TABLE_ACCENTS.length]!);
    });

  const heights = new Map<string, number>();
  const columnsByName = new Map<string, Map<string, string>>();
  for (const table of tables) {
    heights.set(table.name, HEADER_HEIGHT + ROW_HEIGHT * table.columns.length + 1);
    columnsByName.set(
      table.name,
      new Map(table.columns.map((c) => [c.name.toLowerCase(), c.name])),
    );
  }

  const relations: Relation[] = [];
  const seen = new Set<string>();
  for (const table of tables) {
    const childCols = columnsByName.get(table.name);
    for (const key of table.foreignKeys) {
      const childCol = childCols?.get(key.from.toLowerCase());
      if (childCol === undefined) continue;
      const parent = byName.get(key.table.toLowerCase());
      if (parent === undefined) continue;
      const parentCol = columnsByName.get(parent.name)?.get(key.to.toLowerCase());
      if (parentCol === undefined) continue;
      const dedupe = `${table.name}.${childCol}>${parent.name}.${parentCol}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      relations.push({
        child: table.name,
        childColumn: childCol,
        parent: parent.name,
        parentColumn: parentCol,
        cardinality: inferCardinality(table, childCol),
        inferred: false,
      });
    }
    for (const column of table.columns) {
      if (!column.name.endsWith("_id")) continue;
      const targetBase = column.name.slice(0, -3).toLowerCase();
      const parent =
        byName.get(targetBase) ??
        byName.get(`${targetBase}s`) ??
        byName.get(`${targetBase}es`);
      if (parent === undefined || parent.name === table.name) continue;
      const pkRaw =
        parent.primaryKey?.[0] ??
        parent.columns.find((c) => c.primaryKey || c.name === "id")?.name;
      const pkCol = pkRaw
        ? columnsByName.get(parent.name)?.get(pkRaw.toLowerCase())
        : undefined;
      if (!pkCol) continue;
      const dedupe = `${table.name}.${column.name}>${parent.name}.${pkCol}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      relations.push({
        child: table.name,
        childColumn: column.name,
        parent: parent.name,
        parentColumn: pkCol,
        cardinality: inferCardinality(table, column.name),
        inferred: true,
      });
    }
  }

  const parentsOf = new Map<string, Relation[]>();
  for (const relation of relations) {
    if (relation.child === relation.parent) continue;
    const list = parentsOf.get(relation.child) ?? [];
    list.push(relation);
    parentsOf.set(relation.child, list);
  }

  const depthCache = new Map<string, number>();
  const visiting = new Set<string>();
  const depth = (name: string): number => {
    const cached = depthCache.get(name);
    if (cached !== undefined) return cached;
    if (visiting.has(name)) return 0;
    visiting.add(name);
    const parents = parentsOf.get(name) ?? [];
    const value =
      parents.length === 0
        ? 0
        : Math.max(...parents.map((p) => depth(p.parent) + 1));
    visiting.delete(name);
    depthCache.set(name, value);
    return value;
  };
  for (const table of tables) depth(table.name);

  const layerBuckets = new Map<number, string[]>();
  for (const table of tables) {
    const level = depthCache.get(table.name) ?? 0;
    const list = layerBuckets.get(level) ?? [];
    list.push(table.name);
    layerBuckets.set(level, list);
  }
  const layers = Array.from(layerBuckets.keys()).sort((a, b) => a - b);

  const positions = new Map<string, Point>();
  for (const layer of layers) {
    const names = (layerBuckets.get(layer) ?? []).sort((a, b) => a.localeCompare(b));
    let y = 0;
    for (const name of names) {
      positions.set(name, { x: layer * (NODE_WIDTH + X_GAP), y });
      y += (heights.get(name) ?? 0) + Y_GAP;
    }
  }

  for (let pass = 0; pass < 4; pass += 1) {
    for (const layer of layers) {
      const names = layerBuckets.get(layer) ?? [];
      const centers = new Map<string, number>();
      for (const name of names) {
        const related = relations.filter(
          (r) =>
            r.child !== r.parent &&
            ((r.child === name && positions.has(r.parent)) ||
              (r.parent === name && positions.has(r.child))),
        );
        if (related.length === 0) {
          centers.set(name, positions.get(name)?.y ?? 0);
          continue;
        }
        const sum = related.reduce((total, r) => {
          const other = r.child === name ? r.parent : r.child;
          return total + (positions.get(other)?.y ?? 0) + (heights.get(other) ?? 0) / 2;
        }, 0);
        centers.set(name, sum / related.length - (heights.get(name) ?? 0) / 2);
      }
      const ordered = [...names].sort(
        (a, b) => (centers.get(a) ?? 0) - (centers.get(b) ?? 0),
      );
      let cursor = Number.NEGATIVE_INFINITY;
      for (const name of ordered) {
        const y = Math.max(centers.get(name) ?? 0, cursor);
        positions.set(name, { x: positions.get(name)?.x ?? 0, y });
        cursor = y + (heights.get(name) ?? 0) + Y_GAP;
      }
    }
  }

  const sourceSet = new Set(relations.map((r) => `${r.child}:${r.childColumn}`));
  const targetSet = new Set(relations.map((r) => `${r.parent}:${r.parentColumn}`));

  const nodes: TableNode[] = tables.map((table) => {
    const pkSet = new Set(table.primaryKey ?? []);
    const fkSet = new Set(table.foreignKeys.map((key) => key.from));
    return {
      id: table.name,
      type: "erTable",
      position: positions.get(table.name) ?? { x: 0, y: 0 },
      data: {
        label: table.name,
        accentColor: accentByName.get(table.name) ?? "var(--primary)",
        columns: table.columns.map((column) => ({
          name: column.name,
          type: column.type || "text",
          pk: column.primaryKey || pkSet.has(column.name),
          fk: fkSet.has(column.name),
          source: sourceSet.has(`${table.name}:${column.name}`),
          target: targetSet.has(`${table.name}:${column.name}`),
        })),
      },
    };
  });

  const edges: RelationEdgeType[] = relations.map((relation, idx) => {
    const isSelf = relation.child === relation.parent;
    const childX = positions.get(relation.child)?.x ?? 0;
    const parentX = positions.get(relation.parent)?.x ?? 0;
    const childLeft = isSelf ? false : childX <= parentX;
    return {
      id: `${relation.child}.${relation.childColumn}->${relation.parent}.${relation.parentColumn}`,
      type: "relation",
      source: relation.child,
      target: relation.parent,
      sourceHandle: isSelf
        ? `r-out-${relation.childColumn}`
        : `${childLeft ? "r" : "l"}-out-${relation.childColumn}`,
      targetHandle: isSelf
        ? `r-in-${relation.parentColumn}`
        : `${childLeft ? "l" : "r"}-in-${relation.parentColumn}`,
      data: {
        childTable: relation.child,
        childColumn: relation.childColumn,
        parentTable: relation.parent,
        parentColumn: relation.parentColumn,
        accentColor: accentByName.get(relation.child) ?? "var(--primary)",
        cardinality: relation.cardinality,
        isSelf,
        inferred: relation.inferred,
        laneOffset: ((idx % 7) - 3) * 10,
      },
    };
  });

  return { nodes, edges };
}
