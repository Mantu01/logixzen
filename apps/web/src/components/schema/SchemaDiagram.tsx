"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { TableInfo } from "@logixzen/shared/sql-engine";

interface NodePos {
  x: number;
  y: number;
}

export interface ForeignKeyRel {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
}

const TW = 200;
const TH = 32;
const HH = 36;
const GRID = 20;

function snap(v: number): number {
  return Math.round(v / GRID) * GRID;
}

function layoutTables(tables: TableInfo[]): Record<string, NodePos> {
  const n = tables.length;
  if (n === 0) return {};
  const height = typeof window !== "undefined" ? window.innerHeight - 180 : 540;
  const width = typeof window !== "undefined" ? window.innerWidth - 220 : 800;
  const cols = Math.max(1, Math.ceil(Math.sqrt((n * width) / (TW + 28))));
  const rows = Math.ceil(n / cols);
  const sx = Math.max(28, Math.floor((width - cols * (TW + 28)) / 2));
  const sy = Math.max(28, Math.floor((height - rows * (TH + HH + 20)) / 2));
  const result: Record<string, NodePos> = {};
  tables.forEach((t, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    result[t.name] = {
      x: snap(sx + c * (TW + 28)),
      y: snap(sy + r * (TH + HH + 20)),
    };
  });
  return result;
}

function edgePts(
  fx: number,
  fy: number,
  tx: number,
  ty: number,
  tw: number,
  th: number,
): {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  cx1: number;
  cy1: number;
  cx2: number;
  cy2: number;
} {
  const dx = tx - fx;
  const dy = ty - fy;
  let sx = fx;
  let sy = fy;
  let ex = tx;
  let ey = ty;
  if (Math.abs(dx) * th > Math.abs(dy) * tw) {
    sx = dx > 0 ? tx - tw / 2 : tx + tw / 2;
    ex = dx > 0 ? fx + tw / 2 : fx - tw / 2;
  } else {
    sy = dy > 0 ? ty - th / 2 : ty + th / 2;
    ey = dy > 0 ? fy - th / 2 : fy + th / 2;
  }
  const kx = ex - sx !== 0 ? ((ey - sy) / (ex - sx)) * 0.35 : 0;
  const ky = ey - sy !== 0 ? ((ex - sx) / (ey - sy)) * 0.35 : 0;
  return {
    sx,
    sy,
    ex,
    ey,
    cx1: sx + kx * (ex - sx),
    cy1: sy + ky * (ey - sy),
    cx2: ex - kx * (ex - sx),
    cy2: ey - ky * (ey - sy),
  };
}

interface Props {
  tables: TableInfo[];
  relations?: ForeignKeyRel[];
}

export default function SchemaDiagram({
  tables,
  relations,
}: Props): React.ReactElement {
  const defaultPositions = useMemo(() => layoutTables(tables), [tables]);
  const [overrides, setOverrides] = useState<Record<string, NodePos>>({});
  const [dragging, setDragging] = useState<{
    name: string;
    ox: number;
    oy: number;
  } | null>(null);
  const [hoveredConn, setHoveredConn] = useState<string | null>(null);

  const posMap = useMemo(() => {
    const map = new Map<string, NodePos>();
    for (const table of tables) {
      const pos = overrides[table.name] ?? defaultPositions[table.name];
      if (pos) map.set(table.name, pos);
    }
    return map;
  }, [tables, overrides, defaultPositions]);

  const handleMouseDown = useCallback(
    (e: React.MouseEvent, name: string) => {
      e.preventDefault();
      const targetPos = posMap.get(name);
      if (!targetPos) return;
      setDragging({
        name,
        ox: e.clientX - targetPos.x,
        oy: e.clientY - targetPos.y,
      });
    },
    [posMap],
  );

  useEffect(() => {
    if (!dragging) return;
    const move = (e: MouseEvent): void => {
      setOverrides((prev) => ({
        ...prev,
        [dragging.name]: {
          x: snap(e.clientX - dragging.ox),
          y: snap(e.clientY - dragging.oy),
        },
      }));
    };
    const up = (): void => setDragging(null);
    document.addEventListener("mousemove", move);
    document.addEventListener("mouseup", up);
    return () => {
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
    };
  }, [dragging]);

  if (tables.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center border border-dashed border-border bg-surface font-mono text-xs text-muted">
        No tables to diagram
      </div>
    );
  }

  const th = Math.max(
    TH + HH + 5,
    TH + HH + Math.max(0, ...tables.map((t) => t.columns.length)),
  );
  const allPositions = Array.from(posMap.values());

  return (
    <div className="relative h-full min-h-[420px] w-full overflow-auto border border-border bg-editor">
      <svg
        className="min-w-full"
        style={{
          width: Math.max(
            820,
            allPositions.length
              ? Math.max(...allPositions.map((p) => p.x)) + TW + 60
              : 820,
          ),
          height: Math.max(
            500,
            allPositions.length
              ? Math.max(...allPositions.map((p) => p.y)) + th + 60
              : 500,
          ),
        }}
      >
        <defs>
          <marker
            id="arr-fk"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="6"
            markerHeight="6"
            orient="auto"
          >
            <path d="M0,1 L10,5 L0,9 Z" fill="var(--warning)" />
          </marker>
        </defs>

        {(relations ?? []).map((rel, ri) => {
          const fp = posMap.get(rel.fromTable);
          const tp = posMap.get(rel.toTable);
          if (!fp || !tp) return null;
          const ft = tables.find((t) => t.name === rel.fromTable);
          const tt = tables.find((t) => t.name === rel.toTable);
          if (!ft || !tt) return null;
          const fcIdx = ft.columns.findIndex((c) => c.name === rel.fromColumn);
          const tcIdx = tt.columns.findIndex((c) => c.name === rel.toColumn);
          const fy = fp.y + HH + Math.max(0, fcIdx) * TH + TH / 2;
          const ty = tp.y + HH + Math.max(0, tcIdx) * TH + TH / 2;
          const pt = edgePts(fp.x + TW / 2, fy, tp.x + TW / 2, ty, TW, th);
          const key = `${rel.fromTable}.${rel.fromColumn}->${rel.toTable}.${rel.toColumn}`;
          const active = hoveredConn === key;
          return (
            <g key={ri}>
              <path
                d={`M${pt.sx},${pt.sy} C${pt.cx1},${pt.cy1} ${pt.cx2},${pt.cy2} ${pt.ex},${pt.ey}`}
                fill="none"
                stroke={active ? "var(--primary)" : "var(--border)"}
                strokeWidth={active ? 2 : 1.2}
                markerEnd="url(#arr-fk)"
                opacity={active ? 1 : 0.85}
              />
              <rect
                x={(pt.sx + pt.ex) / 2 - 20}
                y={(pt.sy + pt.ey) / 2 - 9}
                width="40"
                height="18"
                fill="var(--surface)"
                stroke={active ? "var(--primary)" : "var(--border)"}
                strokeWidth={1}
              />
              <text
                x={(pt.sx + pt.ex) / 2}
                y={(pt.sy + pt.ey) / 2 + 3}
                textAnchor="middle"
                fill={active ? "var(--primary)" : "var(--muted-foreground)"}
                fontSize="9"
                fontFamily="monospace"
              >
                FK
              </text>
              <line
                x1={pt.sx}
                y1={pt.sy}
                x2={pt.ex}
                y2={pt.ey}
                stroke="transparent"
                strokeWidth="12"
                onMouseEnter={() => setHoveredConn(key)}
                onMouseLeave={() => setHoveredConn(null)}
                style={{ cursor: "pointer" }}
              />
            </g>
          );
        })}

        {tables.map((table) => {
          const p = posMap.get(table.name);
          if (!p) return null;
          return (
            <g key={table.name}>
              <rect
                x={p.x}
                y={p.y}
                width={TW}
                height={th}
                fill="var(--surface)"
                stroke="var(--border)"
                strokeWidth={1}
              />
              <rect
                x={p.x}
                y={p.y}
                width={TW}
                height={HH}
                fill="var(--surface-alt)"
              />
              <line
                x1={p.x}
                y1={p.y + HH}
                x2={p.x + TW}
                y2={p.y + HH}
                stroke="var(--border)"
                strokeWidth={1}
              />
              <text
                x={p.x + 8}
                y={p.y + HH / 2 + 4}
                fill="var(--foreground)"
                fontSize="11"
                fontWeight="bold"
                fontFamily="monospace"
              >
                {table.name}
              </text>
              <text
                x={p.x + TW - 8}
                y={p.y + HH / 2 + 3}
                fill="var(--muted-foreground)"
                fontSize="9"
                fontFamily="monospace"
                textAnchor="end"
              >
                {table.columns.length}
              </text>
              {table.columns.map((col, ci) => {
                const cy = p.y + HH + ci * TH;
                const isPk = col.primaryKey;
                const hasFk = table.foreignKeys.some(
                  (fk) => fk.from === col.name,
                );
                return (
                  <g key={col.name}>
                    <line
                      x1={p.x}
                      y1={cy}
                      x2={p.x + TW}
                      y2={cy}
                      stroke="var(--border)"
                      strokeWidth={0.5}
                    />
                    {isPk || hasFk ? (
                      <rect
                        x={p.x}
                        y={cy}
                        width={3}
                        height={TH}
                        fill={isPk ? "var(--warning)" : "var(--primary)"}
                      />
                    ) : null}
                    <text
                      x={p.x + (isPk || hasFk ? 10 : 8)}
                      y={cy + TH / 2 + 4}
                      fill={
                        isPk
                          ? "var(--warning)"
                          : hasFk
                            ? "var(--primary)"
                            : "var(--foreground)"
                      }
                      fontSize="10"
                      fontFamily="monospace"
                    >
                      {isPk ? "PK " : ""}
                      {hasFk ? "FK " : ""}
                      {col.name}
                    </text>
                    <text
                      x={p.x + TW - 8}
                      y={cy + TH / 2 + 3}
                      fill="var(--muted-foreground)"
                      fontSize="9"
                      fontFamily="monospace"
                      textAnchor="end"
                    >
                      {col.type || "TEXT"}
                    </text>
                  </g>
                );
              })}
              <rect
                x={p.x}
                y={p.y}
                width={TW}
                height={HH}
                fill="transparent"
                onMouseDown={(e) => handleMouseDown(e, table.name)}
                style={{ cursor: "grab" }}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
}
