import { createContext } from "react";
import type { Edge, Node } from "@xyflow/react";

export const NODE_WIDTH = 276;
export const HEADER_HEIGHT = 38;
export const ROW_HEIGHT = 22;
export const X_GAP = 168;
export const Y_GAP = 72;
export const HANDLE_SIZE = 8;
export const OBSTACLE_PAD = 18;
export const STUB_LENGTH = 26;

export const TABLE_ACCENTS = [
  "var(--er-1)",
  "var(--er-2)",
  "var(--er-3)",
  "var(--er-4)",
  "var(--er-5)",
  "var(--er-6)",
  "var(--er-7)",
  "var(--er-8)",
];

export type CardinalityKind = "1:1" | "1:N" | "M:N";

export interface ColumnData {
  name: string;
  type: string;
  pk: boolean;
  fk: boolean;
  source: boolean;
  target: boolean;
}

export interface TableData extends Record<string, unknown> {
  label: string;
  accentColor: string;
  columns: ColumnData[];
}

export type TableNode = Node<TableData, "erTable">;

export interface BoxRect {
  id: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface RelationData extends Record<string, unknown> {
  childTable: string;
  childColumn: string;
  parentTable: string;
  parentColumn: string;
  accentColor: string;
  cardinality: CardinalityKind;
  isSelf: boolean;
  inferred: boolean;
  laneOffset: number;
}

export type RelationEdgeType = Edge<RelationData, "relation">;

export interface Relation {
  child: string;
  childColumn: string;
  parent: string;
  parentColumn: string;
  cardinality: CardinalityKind;
  inferred: boolean;
}

export interface HoveredColumnState {
  table: string;
  column: string;
}

export interface ErHoverContextValue {
  hovered: string | null;
  focus: string | null;
  hoveredEdge: string | null;
  hoveredColumn: HoveredColumnState | null;
  matchingColumnEdgeIds: Set<string> | null;
  neighbors: Set<string> | null;
  setHovered: (table: string | null) => void;
  setHoveredColumn: (value: HoveredColumnState | null) => void;
  setHoveredEdge: (edgeId: string | null) => void;
  onTableSelect?: (table: string) => void;
}

export const ErObstaclesContext = createContext<BoxRect[]>([]);

export const ErHoverContext = createContext<ErHoverContextValue>({
  hovered: null,
  focus: null,
  hoveredEdge: null,
  hoveredColumn: null,
  matchingColumnEdgeIds: null,
  neighbors: null,
  setHovered: () => {},
  setHoveredColumn: () => {},
  setHoveredEdge: () => {},
});
