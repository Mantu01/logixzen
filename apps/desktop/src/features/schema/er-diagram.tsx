import "./er-diagram.css";
import { useCallback, useMemo, useState } from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
} from "@xyflow/react";
import {
  KeyRound,
  Link2,
  Map as MapIcon,
  Maximize,
  Network,
  RotateCcw,
  Table2,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { TableInfo } from "@/shared/desktop-api";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@logixzen/ui/components/ui/empty";
import { edgeTypes, FlowButton, nodeTypes } from "./er-elements";
import { buildGraph } from "./er-layout";
import {
  ErHoverContext,
  ErObstaclesContext,
  HEADER_HEIGHT,
  NODE_WIDTH,
  OBSTACLE_PAD,
  ROW_HEIGHT,
  type BoxRect,
  type ErHoverContextValue,
  type HoveredColumnState,
  type RelationEdgeType,
  type TableData,
  type TableNode,
} from "./er-types";
import { readUiPref, removeUiPref, writeUiPref } from "@/lib/native-storage";

const LAYOUT_STORAGE_PREFIX = "logixzen.er.positions.";

type SavedPositions = Record<string, { x: number; y: number }>;

function loadSavedPositions(storageKey?: string): SavedPositions {
  if (!storageKey || typeof window === "undefined") return {};
  try {
    const raw = readUiPref(`${LAYOUT_STORAGE_PREFIX}${storageKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: SavedPositions = {};
    for (const [id, pos] of Object.entries(parsed as Record<string, unknown>)) {
      if (
        pos &&
        typeof pos === "object" &&
        typeof (pos as { x?: unknown }).x === "number" &&
        typeof (pos as { y?: unknown }).y === "number" &&
        Number.isFinite((pos as { x: number }).x) &&
        Number.isFinite((pos as { y: number }).y)
      ) {
        out[id] = { x: (pos as { x: number }).x, y: (pos as { y: number }).y };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function savePositions(storageKey: string | undefined, nodes: TableNode[]): void {
  if (!storageKey || typeof window === "undefined") return;
  try {
    const map: SavedPositions = {};
    for (const node of nodes) {
      map[node.id] = { x: Math.round(node.position.x), y: Math.round(node.position.y) };
    }
    writeUiPref(
      `${LAYOUT_STORAGE_PREFIX}${storageKey}`,
      JSON.stringify(map),
    );
  } catch {
  }
}

function clearSavedPositions(storageKey?: string): void {
  if (!storageKey || typeof window === "undefined") return;
  removeUiPref(`${LAYOUT_STORAGE_PREFIX}${storageKey}`);
}

function applySavedPositions(nodes: TableNode[], storageKey?: string): TableNode[] {
  const saved = loadSavedPositions(storageKey);
  if (Object.keys(saved).length === 0) return nodes;
  return nodes.map((node) => {
    const pos = saved[node.id];
    return pos ? { ...node, position: pos } : node;
  });
}

interface ErDiagramProps {
  tables: TableInfo[];
  highlightTable?: string | null;
  onTableClick?: (table: string) => void;
  onClearSelection?: () => void;
  storageKey?: string;
}

export function ErDiagram({
  tables,
  highlightTable,
  onTableClick,
  onClearSelection,
  storageKey,
}: ErDiagramProps): React.ReactElement {
  const graph = useMemo(() => buildGraph(tables), [tables]);
  const graphKey = useMemo(
    () =>
      `${storageKey ?? ""}|` +
      tables
        .map(
          (table) =>
            `${table.name}(${table.columns.map((c) => c.name).join(",")})[${table.foreignKeys.map((k) => `${k.from}>${k.table}.${k.to}`).join(",")}]`,
        )
        .join("|"),
    [tables, storageKey],
  );

  if (tables.length === 0) {
    return (
      <Empty className="h-full border-0 bg-transparent">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Network />
          </EmptyMedia>
          <EmptyTitle>No schema loaded</EmptyTitle>
          <EmptyDescription>
            Activate a database or create tables to inspect relationships.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ReactFlowProvider>
      <ErCanvas
        key={graphKey}
        initialNodes={graph.nodes}
        initialEdges={graph.edges}
        highlightTable={highlightTable ?? null}
        onTableClick={onTableClick}
        onClearSelection={onClearSelection}
        storageKey={storageKey}
      />
    </ReactFlowProvider>
  );
}

function ErCanvas({
  initialNodes,
  initialEdges,
  highlightTable,
  onTableClick,
  onClearSelection,
  storageKey,
}: {
  initialNodes: TableNode[];
  initialEdges: RelationEdgeType[];
  highlightTable: string | null;
  onTableClick?: (table: string) => void;
  onClearSelection?: () => void;
  storageKey?: string;
}): React.ReactElement {
  const positionedInitial = useMemo(
    () => applySavedPositions(initialNodes, storageKey),
    [initialNodes, storageKey],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState(positionedInitial);
  const [hovered, setHovered] = useState<string | null>(null);
  const [hoveredColumn, setHoveredColumn] = useState<HoveredColumnState | null>(
    null,
  );
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const [showMinimap, setShowMinimap] = useState(true);
  const { fitView, zoomIn, zoomOut } = useReactFlow();
  const focus = hovered ?? highlightTable;

  const obstacleBoxes = useMemo<BoxRect[]>(
    () =>
      nodes.map((node) => {
        const height = HEADER_HEIGHT + ROW_HEIGHT * node.data.columns.length + 1;
        return {
          id: node.id,
          left: node.position.x - OBSTACLE_PAD,
          top: node.position.y - OBSTACLE_PAD,
          right: node.position.x + NODE_WIDTH + OBSTACLE_PAD,
          bottom: node.position.y + height + OBSTACLE_PAD,
        };
      }),
    [nodes],
  );

  const matchingColumnEdgeIds = useMemo(() => {
    if (hoveredColumn === null) return null;
    const matched = new Set<string>();
    for (const edge of initialEdges) {
      const data = edge.data;
      if (!data) continue;
      if (
        (data.childTable === hoveredColumn.table &&
          data.childColumn === hoveredColumn.column) ||
        (data.parentTable === hoveredColumn.table &&
          data.parentColumn === hoveredColumn.column)
      ) {
        matched.add(edge.id);
      }
    }
    return matched.size > 0 ? matched : null;
  }, [initialEdges, hoveredColumn]);

  const neighbors = useMemo(() => {
    if (matchingColumnEdgeIds !== null) {
      const set = new Set<string>();
      for (const edge of initialEdges) {
        if (matchingColumnEdgeIds.has(edge.id)) {
          set.add(edge.source);
          set.add(edge.target);
        }
      }
      return set;
    }
    if (focus !== null) {
      const set = new Set<string>([focus]);
      for (const edge of initialEdges) {
        if (edge.source === focus) set.add(edge.target);
        if (edge.target === focus) set.add(edge.source);
      }
      return set;
    }
    if (hoveredEdge !== null) {
      const edge = initialEdges.find((item) => item.id === hoveredEdge);
      if (edge) return new Set<string>([edge.source, edge.target]);
    }
    return null;
  }, [initialEdges, focus, hoveredEdge, matchingColumnEdgeIds]);

  const fit = useCallback(
    (duration = 200) => {
      void fitView({ padding: 0.18, maxZoom: 1, duration });
    },
    [fitView],
  );

  const resetLayout = useCallback(() => {
    clearSavedPositions(storageKey);
    setNodes(initialNodes);
    window.requestAnimationFrame(() => fit(220));
  }, [initialNodes, setNodes, fit, storageKey]);

  const hoverContextValue = useMemo<ErHoverContextValue>(
    () => ({
      hovered,
      focus,
      hoveredEdge,
      hoveredColumn,
      matchingColumnEdgeIds,
      neighbors,
      setHovered,
      setHoveredColumn,
      setHoveredEdge,
      onTableSelect: onTableClick,
    }),
    [
      hovered,
      focus,
      hoveredEdge,
      hoveredColumn,
      matchingColumnEdgeIds,
      neighbors,
      onTableClick,
    ],
  );

  const handleNodeMouseEnter = useCallback(
    (_: React.MouseEvent, node: TableNode) => setHovered(node.id),
    [],
  );
  const handleNodeMouseLeave = useCallback(() => {
    setHovered(null);
    setHoveredColumn(null);
  }, []);
  const handleEdgeMouseEnter = useCallback(
    (_: React.MouseEvent, edge: RelationEdgeType) => setHoveredEdge(edge.id),
    [],
  );
  const handleEdgeMouseLeave = useCallback(() => setHoveredEdge(null), []);
  const handleNodeClick = useCallback(
    (_: React.MouseEvent, node: TableNode) => onTableClick?.(node.id),
    [onTableClick],
  );
  const handleNodeDragStart = useCallback(() => {
    setHovered(null);
    setHoveredColumn(null);
  }, []);
  const handleNodeDragStop = useCallback(
    (_event: unknown, draggedNode: TableNode) => {
      setNodes((current) => {
        const updated = current.map((n) =>
          n.id === draggedNode.id ? { ...n, position: draggedNode.position } : n,
        );
        savePositions(storageKey, updated);
        return updated;
      });
    },
    [setNodes, storageKey],
  );
  const handlePaneClick = useCallback(() => {
    setHovered(null);
    setHoveredColumn(null);
    setHoveredEdge(null);
    onClearSelection?.();
  }, [onClearSelection]);
  const handleInit = useCallback(() => fit(0), [fit]);
  const hasInferred = useMemo(
    () => initialEdges.some((edge) => edge.data?.inferred === true),
    [initialEdges],
  );

  return (
    <div className="relative h-full w-full">
      <ErObstaclesContext.Provider value={obstacleBoxes}>
        <ErHoverContext.Provider value={hoverContextValue}>
          <ReactFlow
            nodes={nodes}
            edges={initialEdges}
            onNodesChange={onNodesChange}
            onNodeMouseEnter={handleNodeMouseEnter}
            onNodeMouseLeave={handleNodeMouseLeave}
            onEdgeMouseEnter={handleEdgeMouseEnter}
            onEdgeMouseLeave={handleEdgeMouseLeave}
            onNodeClick={handleNodeClick}
            onNodeDragStart={handleNodeDragStart}
            onNodeDragStop={handleNodeDragStop}
            onPaneClick={handlePaneClick}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            fitViewOptions={{ padding: 0.18, maxZoom: 1 }}
            minZoom={0.1}
            maxZoom={2.5}
            attributionPosition="bottom-left"
            nodesConnectable={false}
            deleteKeyCode={null}
            className="bg-background"
            onInit={handleInit}
          >
            <Background
              variant={BackgroundVariant.Dots}
              gap={24}
              size={1.1}
              color="color-mix(in oklab, var(--muted-foreground) 24%, transparent)"
            />
            {showMinimap ? (
              <MiniMap
                pannable
                zoomable
                className="bottom-3! right-3!"
                style={{
                  width: 156,
                  height: 106,
                  background: "var(--surface-alt)",
                  border: "1px solid var(--border)",
                }}
                maskColor="color-mix(in oklab, var(--background) 62%, transparent)"
                nodeColor={(node) =>
                  (node.data as TableData | undefined)?.accentColor ??
                  "var(--primary)"
                }
                nodeStrokeColor={(node) =>
                  (node.data as TableData | undefined)?.accentColor ??
                  "var(--border)"
                }
                nodeStrokeWidth={1}
              />
            ) : null}
          </ReactFlow>
        </ErHoverContext.Provider>
      </ErObstaclesContext.Provider>

      <div className="pointer-events-auto absolute left-3 right-12 top-3 flex w-fit max-w-[calc(100%-3.75rem)] flex-wrap items-center gap-x-2 gap-y-1 border border-border bg-surface px-2.5 py-1.5 text-[10.5px] text-muted-dim">
        <span className="flex items-center gap-1.5">
          <Table2 className="size-3 text-primary" />
          <span className="numeric font-medium text-foreground">
            {initialNodes.length}{" "}
            {initialNodes.length === 1 ? "table" : "tables"}
          </span>
        </span>
        <span className="text-border">·</span>
        <span className="numeric">
          {initialEdges.length}{" "}
          {initialEdges.length === 1 ? "relation" : "relations"}
        </span>
        <span className="text-border">·</span>
        <span className="flex items-center gap-1">
          <KeyRound className="size-2.5 text-warning" />
          <span>PK</span>
        </span>
        <span className="flex items-center gap-1">
          <Link2 className="size-2.5 text-primary" />
          <span>FK → PK</span>
        </span>
        {hasInferred ? (
          <span className="flex items-center gap-1" title="Inferred from *_id column names">
            <span className="inline-block w-3 border-t border-dashed border-muted-foreground" />
            <span>Inferred</span>
          </span>
        ) : null}
        <span className="text-border">·</span>
        <span className="font-mono text-success">1:1</span>
        <span className="font-mono text-primary">1:N</span>
        <span className="font-mono text-warning">M:N</span>
        <span className="text-border">·</span>
        <span className="truncate text-muted">
          {hoveredColumn
            ? `${hoveredColumn.table}.${hoveredColumn.column}`
            : hovered
              ? `Relations for ${hovered}`
              : "Hover a table, column or edge"}
        </span>
      </div>

      <div className="absolute right-3 top-3 z-10 flex flex-col border border-border bg-surface">
        <FlowButton
          aria-label="Fit view"
          tooltip="Fit all tables in view"
          onClick={() => fit()}
        >
          <Maximize className="size-3" />
        </FlowButton>
        <FlowButton
          aria-label="Reset layout"
          tooltip="Reset table layout"
          className="border-t border-border"
          onClick={resetLayout}
        >
          <RotateCcw className="size-3" />
        </FlowButton>
        <FlowButton
          aria-label="Zoom in"
          tooltip="Zoom in diagram"
          className="border-t border-border"
          onClick={() => void zoomIn({ duration: 150 })}
        >
          <ZoomIn className="size-3" />
        </FlowButton>
        <FlowButton
          aria-label="Zoom out"
          tooltip="Zoom out diagram"
          className="border-t border-border"
          onClick={() => void zoomOut({ duration: 150 })}
        >
          <ZoomOut className="size-3" />
        </FlowButton>
        <FlowButton
          aria-label={showMinimap ? "Hide minimap" : "Show minimap"}
          tooltip={showMinimap ? "Hide minimap" : "Show minimap"}
          pressed={showMinimap}
          className="border-t border-border"
          onClick={() => setShowMinimap((prev) => !prev)}
        >
          <MapIcon className="size-3" />
        </FlowButton>
      </div>
    </div>
  );
}
