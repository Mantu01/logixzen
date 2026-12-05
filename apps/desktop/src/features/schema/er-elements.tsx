import { memo, useContext, useEffect, useMemo, useRef } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Handle,
  Position,
  useUpdateNodeInternals,
  type EdgeProps,
  type NodeProps,
} from "@xyflow/react";
import { KeyRound, Link2 } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@logixzen/ui/components/ui/tooltip";
import { cn } from "@logixzen/ui/lib/utils";
import {
  directionalArrowPath,
  edgeStrokeColor,
  routeObstacleAvoiding,
  selfLoopPath,
} from "./er-routing";
import {
  ErHoverContext,
  ErObstaclesContext,
  HANDLE_SIZE,
  NODE_WIDTH,
  type RelationData,
  type RelationEdgeType,
  type TableNode,
} from "./er-types";

export function FlowButton({
  children,
  className,
  onClick,
  tooltip,
  pressed,
  "aria-label": ariaLabel,
}: {
  children: React.ReactNode;
  className?: string;
  onClick: () => void;
  tooltip: string;
  pressed?: boolean;
  "aria-label": string;
}): React.ReactElement {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={ariaLabel}
          aria-pressed={pressed}
          onClick={onClick}
          className={cn(
            "flex size-7 items-center justify-center text-muted-dim transition-colors hover:bg-surface-hover hover:text-foreground",
            pressed && "bg-surface-hover text-foreground",
            className,
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="left">{tooltip}</TooltipContent>
    </Tooltip>
  );
}

const RowHandle = memo(function RowHandle({
  side,
  id,
  color,
}: {
  side: "left" | "right";
  id: string;
  color: string;
}): React.ReactElement {
  return (
    <Handle
      type={id.includes("-in-") ? "target" : "source"}
      id={id}
      position={side === "left" ? Position.Left : Position.Right}
      isConnectable={false}
      style={{
        top: "50%",
        transform: "translateY(-50%)",
        [side]: -HANDLE_SIZE / 2,
        width: HANDLE_SIZE,
        height: HANDLE_SIZE,
        background: color,
        border: "1.5px solid var(--surface)",
        borderRadius: 0,
      }}
    />
  );
});

const TableCard = memo(function TableCard({
  id,
  data,
  selected,
}: NodeProps<TableNode>): React.ReactElement {
  const {
    hovered,
    focus,
    neighbors,
    hoveredColumn,
    hoveredEdge,
    setHoveredColumn,
    onTableSelect,
  } = useContext(ErHoverContext);
  const accent = data.accentColor;
  const isHovering = hovered !== null || hoveredColumn !== null || hoveredEdge !== null;
  const dimmed = isHovering && neighbors !== null && !neighbors.has(id);
  const focused = focus === id || (neighbors !== null && neighbors.has(id));
  const activeBorder = selected || focused;
  const activeHoveredCol =
    hoveredColumn?.table === id ? hoveredColumn.column : null;

  const updateNodeInternals = useUpdateNodeInternals();
  const handleSignature = useMemo(
    () =>
      data.columns
        .map(
          (column) =>
            `${column.name}:${column.source ? "1" : "0"}${column.target ? "1" : "0"}`,
        )
        .join("|"),
    [data.columns],
  );
  const prevSigRef = useRef(handleSignature);

  useEffect(() => {
    if (prevSigRef.current !== handleSignature) {
      prevSigRef.current = handleSignature;
      updateNodeInternals(id);
    }
  }, [id, handleSignature, updateNodeInternals]);

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Table ${data.label}, ${data.columns.length} columns`}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onTableSelect?.(id);
        }
      }}
      className={cn(
        "bg-surface transition-opacity duration-150 focus:outline-none",
        dimmed && "opacity-60",
      )}
      style={{
        width: NODE_WIDTH,
        outline: activeBorder
          ? `1.5px solid ${accent}`
          : `1px solid color-mix(in oklab, ${accent} 38%, var(--border))`,
      }}
    >
      <div
        className="h-[3px] w-full"
        style={{ background: accent }}
        aria-hidden="true"
      />
      <div
        className="flex h-[34px] items-center gap-2 border-b border-border px-2.5"
        style={{
          background: `color-mix(in oklab, ${accent} 12%, var(--surface-alt))`,
        }}
      >
        <span
          className="size-2 shrink-0"
          style={{ background: accent }}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-semibold text-foreground">
          {data.label}
        </span>
        <span
          className="numeric border px-1.5 py-px font-mono text-[9px] font-medium"
          style={{
            borderColor: `color-mix(in oklab, ${accent} 42%, var(--border))`,
            background: "var(--surface)",
            color: accent,
          }}
        >
          {data.columns.length}
        </span>
      </div>
      <div>
        {data.columns.map((column) => {
          const isHoveredCol = activeHoveredCol === column.name;
          return (
            <div
              key={column.name}
              onMouseEnter={() =>
                setHoveredColumn({ table: id, column: column.name })
              }
              onMouseLeave={() => setHoveredColumn(null)}
              className={cn(
                "relative flex h-[22px] items-center gap-1.5 border-b border-border/50 px-2.5 transition-colors last:border-b-0",
                isHoveredCol ? "bg-surface-hover" : "hover:bg-surface-hover/70",
              )}
              style={
                isHoveredCol
                  ? { borderLeftWidth: 2, borderLeftColor: accent }
                  : undefined
              }
            >
              {column.source ? (
                <>
                  <RowHandle
                    side="left"
                    id={`l-out-${column.name}`}
                    color={accent}
                  />
                  <RowHandle
                    side="right"
                    id={`r-out-${column.name}`}
                    color={accent}
                  />
                </>
              ) : null}
              {column.target ? (
                <>
                  <RowHandle
                    side="left"
                    id={`l-in-${column.name}`}
                    color={
                      column.pk ? "var(--warning)" : "var(--muted-foreground)"
                    }
                  />
                  <RowHandle
                    side="right"
                    id={`r-in-${column.name}`}
                    color={
                      column.pk ? "var(--warning)" : "var(--muted-foreground)"
                    }
                  />
                </>
              ) : null}
              <span className="flex w-3 shrink-0 justify-center">
                {column.pk ? (
                  <KeyRound className="size-2.5 text-warning" />
                ) : column.fk ? (
                  <Link2 className="size-2.5" style={{ color: accent }} />
                ) : null}
              </span>
              <span
                className={cn(
                  "min-w-0 flex-1 truncate font-mono text-[10.5px]",
                  column.pk
                    ? "font-semibold text-foreground"
                    : column.fk
                      ? "font-medium text-foreground/95"
                      : "text-foreground/85",
                )}
              >
                {column.name}
              </span>
              <span className="shrink-0 font-mono text-[9px] uppercase text-muted-dim">
                {column.type}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
});

function Cardinality({
  x,
  y,
  label,
  color,
}: {
  x: number;
  y: number;
  label: string;
  color: string;
}): React.ReactElement {
  return (
    <div
      className="nodrag nopan pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 border px-1 py-px font-mono text-[9.5px] font-bold"
      style={{
        left: x,
        top: y,
        color,
        background: "var(--surface)",
        borderColor: color,
        zIndex: 25,
      }}
    >
      {label}
    </div>
  );
}

const RelationEdge = memo(function RelationEdge({
  id,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  selected,
}: EdgeProps<RelationEdgeType>): React.ReactElement {
  const obstacles = useContext(ErObstaclesContext);
  const {
    hovered,
    focus,
    hoveredEdge,
    matchingColumnEdgeIds,
    setHoveredEdge,
  } = useContext(ErHoverContext);

  const edgeData: RelationData = data ?? {
    childTable: source,
    childColumn: "",
    parentTable: target,
    parentColumn: "",
    accentColor: "var(--primary)",
    cardinality: "1:N",
    isSelf: source === target,
    inferred: false,
    laneOffset: 0,
  };

  const [path, labelX, labelY] = useMemo(
    () =>
      edgeData.isSelf
        ? selfLoopPath(sourceX, sourceY, targetX, targetY)
        : routeObstacleAvoiding(
            sourceX,
            sourceY,
            targetX,
            targetY,
            sourcePosition,
            targetPosition,
            edgeData.childTable,
            edgeData.parentTable,
            edgeData.laneOffset,
            obstacles,
          ),
    [
      edgeData.isSelf,
      edgeData.childTable,
      edgeData.parentTable,
      edgeData.laneOffset,
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      obstacles,
    ],
  );

  const hitColumn = matchingColumnEdgeIds?.has(id) ?? false;
  const edgeMatchesHover =
    hovered !== null && (source === hovered || target === hovered);
  const showInfo =
    selected === true || hitColumn || edgeMatchesHover || hoveredEdge === id;
  const active =
    showInfo ||
    hitColumn ||
    (matchingColumnEdgeIds === null &&
      ((focus !== null && (source === focus || target === focus)) ||
        hoveredEdge === id));
  const isHovering =
    hovered !== null || matchingColumnEdgeIds !== null || hoveredEdge !== null;
  const dimmed =
    isHovering &&
    !showInfo &&
    ((matchingColumnEdgeIds !== null && !hitColumn) ||
      (matchingColumnEdgeIds === null && hovered !== null && !edgeMatchesHover) ||
      (matchingColumnEdgeIds === null &&
        hovered === null &&
        hoveredEdge !== null &&
        hoveredEdge !== id));

  const baseOpacity = edgeData.inferred ? 0.65 : 0.85;
  const opacity = dimmed ? 0.22 : active ? 1 : baseOpacity;
  const stroke = edgeStrokeColor(
    edgeData.cardinality,
    active,
    edgeData.accentColor,
  );
  const strokeWidth = active ? 2 : 1.35;
  const spread = 5;
  const reach = 11;
  const sourceOut = sourcePosition === Position.Right ? 1 : -1;
  const targetOut = targetPosition === Position.Left ? -1 : 1;

  const foot = `M ${sourceX} ${sourceY - spread} L ${sourceX + sourceOut * reach} ${sourceY} L ${sourceX} ${sourceY + spread}`;
  const oneBar = `M ${targetX + targetOut * reach} ${targetY - spread} L ${targetX + targetOut * reach} ${targetY + spread}`;
  const arrowHead = directionalArrowPath(targetX, targetY, targetPosition);

  return (
    <>
      {active ? (
        <path
          d={path}
          fill="none"
          stroke={stroke}
          strokeWidth={6}
          opacity={0.18}
          className="pointer-events-none"
        />
      ) : null}
      <BaseEdge
        id={id}
        path={path}
        interactionWidth={18}
        style={{
          stroke,
          strokeWidth,
          opacity,
          fill: "none",
          strokeDasharray: active
            ? "6 4"
            : edgeData.inferred
              ? "4 3"
              : undefined,
          animation: active ? "edge-flow 1s linear infinite" : undefined,
          transition: "opacity 120ms ease, stroke-width 120ms ease",
        }}
      />
      <path
        d={arrowHead}
        fill={stroke}
        opacity={dimmed ? 0.22 : active ? 1 : edgeData.inferred ? 0.68 : 0.88}
        className="pointer-events-none"
      />
      {showInfo ? (
        <>
          <path
            d={
              edgeData.cardinality === "1:1"
                ? `M ${sourceX + sourceOut * reach} ${sourceY - spread} L ${sourceX + sourceOut * reach} ${sourceY + spread}`
                : foot
            }
            stroke={stroke}
            strokeWidth={strokeWidth}
            fill="none"
            opacity={opacity}
          />
          <path
            d={oneBar}
            stroke={stroke}
            strokeWidth={strokeWidth}
            fill="none"
            opacity={opacity}
          />
          <EdgeLabelRenderer>
            <Cardinality
              x={sourceX + sourceOut * (reach + 14)}
              y={sourceY - 12}
              label={
                edgeData.cardinality === "1:1"
                  ? "1"
                  : edgeData.cardinality === "M:N"
                    ? "M"
                    : "N"
              }
              color={stroke}
            />
            <Cardinality
              x={targetX + targetOut * (reach + 14)}
              y={targetY - 12}
              label={edgeData.cardinality === "M:N" ? "N" : "1"}
              color={stroke}
            />
            <div
              className="nodrag nopan absolute whitespace-nowrap"
              onMouseEnter={() => setHoveredEdge(id)}
              onMouseLeave={() => setHoveredEdge(null)}
              style={{
                transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
                pointerEvents: "auto",
                zIndex: 30,
              }}
            >
              <div
                className="flex select-none items-center gap-1.5 border bg-surface px-2 py-0.5 font-mono text-[10px] text-foreground"
                style={{ borderColor: stroke }}
              >
                <span className="font-semibold" style={{ color: stroke }}>
                  {edgeData.childTable}.{edgeData.childColumn}
                </span>
                <span
                  className={cn(
                    "px-1 py-px text-[9px] font-semibold",
                    edgeData.cardinality === "1:1"
                      ? "bg-success/15 text-success"
                      : edgeData.cardinality === "M:N"
                        ? "bg-warning/15 text-warning"
                        : "bg-primary/15 text-primary",
                  )}
                >
                  {edgeData.cardinality}
                </span>
                <span className="font-semibold text-warning">
                  {edgeData.parentTable}.{edgeData.parentColumn}
                </span>
                {edgeData.inferred ? (
                  <span className="border border-border px-1 text-[8.5px] uppercase text-muted-dim">
                    inferred
                  </span>
                ) : null}
              </div>
            </div>
          </EdgeLabelRenderer>
        </>
      ) : null}
    </>
  );
});

export const edgeTypes = { relation: RelationEdge };
export const nodeTypes = { erTable: TableCard };
