import { Position } from "@xyflow/react";
import {
  STUB_LENGTH,
  type BoxRect,
  type CardinalityKind,
  type Point,
} from "./er-types";

function segmentIntersectsRect(a: Point, b: Point, rect: BoxRect): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  if (Math.abs(a.x - b.x) < 0.01) {
    return a.x > rect.left && a.x < rect.right && maxY > rect.top && minY < rect.bottom;
  }
  return a.y > rect.top && a.y < rect.bottom && maxX > rect.left && minX < rect.right;
}

function pointsClear(points: Point[], blocking: BoxRect[]): boolean {
  for (let i = 1; i < points.length - 2; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    for (const rect of blocking) {
      if (segmentIntersectsRect(a, b, rect)) return false;
    }
  }
  return true;
}

function compressOrthogonal(points: Point[]): Point[] {
  const result: Point[] = [];
  for (const pt of points) {
    const prev = result[result.length - 1];
    if (prev && Math.abs(prev.x - pt.x) < 0.5 && Math.abs(prev.y - pt.y) < 0.5) {
      continue;
    }
    const prev2 = result[result.length - 2];
    if (
      prev2 &&
      prev &&
      ((Math.abs(prev2.x - prev.x) < 0.5 && Math.abs(prev.x - pt.x) < 0.5) ||
        (Math.abs(prev2.y - prev.y) < 0.5 && Math.abs(prev.y - pt.y) < 0.5))
    ) {
      result.pop();
    }
    result.push(pt);
  }
  return result;
}

function bestLabelPoint(points: Point[]): Point {
  let maxLen = -1;
  let mid: Point = points[0] ?? { x: 0, y: 0 };
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i]!;
    const b = points[i + 1]!;
    const len = Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (len > maxLen) {
      maxLen = len;
      mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return mid;
}

export function routeObstacleAvoiding(
  sourceX: number,
  sourceY: number,
  targetX: number,
  targetY: number,
  sourcePosition: Position,
  targetPosition: Position,
  childTable: string,
  parentTable: string,
  laneOffset: number,
  obstacles: BoxRect[],
): [string, number, number] {
  const sourceOut = sourcePosition === Position.Right ? 1 : -1;
  const targetOut = targetPosition === Position.Left ? -1 : 1;
  const stub = STUB_LENGTH + Math.abs(laneOffset) * 0.4;
  const startPort: Point = { x: sourceX + sourceOut * stub, y: sourceY };
  const endPort: Point = { x: targetX + targetOut * stub, y: targetY };

  const blocking = obstacles.filter(
    (box) => box.id !== childTable && box.id !== parentTable,
  );

  const midX = (startPort.x + endPort.x) / 2 + laneOffset * 0.6;
  const zPath = compressOrthogonal([
    { x: sourceX, y: sourceY },
    startPort,
    { x: midX, y: startPort.y },
    { x: midX, y: endPort.y },
    endPort,
    { x: targetX, y: targetY },
  ]);

  let finalPoints = zPath;

  if (blocking.length > 0 && !pointsClear(zPath, blocking)) {
    const minX = Math.min(startPort.x, endPort.x);
    const maxX = Math.max(startPort.x, endPort.x);
    const midY = (startPort.y + endPort.y) / 2;

    let minTop = Math.min(startPort.y, endPort.y);
    let maxBottom = Math.max(startPort.y, endPort.y);
    let minLeft = minX;
    let maxRight = maxX;

    const railYs = new Set<number>();
    for (const box of blocking) {
      if (box.top < minTop) minTop = box.top;
      if (box.bottom > maxBottom) maxBottom = box.bottom;
      if (box.left < minLeft) minLeft = box.left;
      if (box.right > maxRight) maxRight = box.right;
      if (box.right >= minX && box.left <= maxX) {
        railYs.add(box.top - 10 + (laneOffset % 14));
        railYs.add(box.bottom + 10 + (laneOffset % 14));
      }
    }

    const outerTop = minTop - 22 - Math.abs(laneOffset);
    const outerBottom = maxBottom + 22 + Math.abs(laneOffset);
    railYs.add(outerTop);
    railYs.add(outerBottom);

    const sortedRails = Array.from(railYs).sort(
      (a, b) => Math.abs(a - midY) - Math.abs(b - midY),
    );

    let resolved: Point[] | null = null;
    for (const ry of sortedRails) {
      const candidate = compressOrthogonal([
        { x: sourceX, y: sourceY },
        startPort,
        { x: startPort.x, y: ry },
        { x: endPort.x, y: ry },
        endPort,
        { x: targetX, y: targetY },
      ]);
      if (pointsClear(candidate, blocking)) {
        resolved = candidate;
        break;
      }
    }

    if (resolved === null) {
      const outerX = sourceOut > 0 ? maxRight + 20 : minLeft - 20;
      const topDist = Math.abs(startPort.y - outerTop) + Math.abs(endPort.y - outerTop);
      const botDist = Math.abs(startPort.y - outerBottom) + Math.abs(endPort.y - outerBottom);
      const bestY = topDist <= botDist ? outerTop : outerBottom;
      resolved = compressOrthogonal([
        { x: sourceX, y: sourceY },
        startPort,
        { x: outerX, y: startPort.y },
        { x: outerX, y: bestY },
        { x: endPort.x, y: bestY },
        endPort,
        { x: targetX, y: targetY },
      ]);
    }

    finalPoints = resolved;
  }

  const label = bestLabelPoint(finalPoints);
  const path = finalPoints
    .map((pt, index) => `${index === 0 ? "M" : "L"} ${pt.x} ${pt.y}`)
    .join(" ");
  return [path, label.x, label.y];
}

export function edgeStrokeColor(
  cardinality: CardinalityKind,
  active: boolean,
  accent: string,
): string {
  if (!active) return accent;
  if (cardinality === "1:1") return "var(--success)";
  if (cardinality === "M:N") return "var(--warning)";
  return "var(--primary)";
}

export function directionalArrowPath(
  x: number,
  y: number,
  targetPosition: Position,
): string {
  const dir = targetPosition === Position.Left ? -1 : 1;
  return `M ${x} ${y} L ${x + dir * 7} ${y - 4} L ${x + dir * 7} ${y + 4} Z`;
}

export function selfLoopPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): [string, number, number] {
  const reach = Math.max(sx, tx) + 52;
  return [
    `M ${sx} ${sy} L ${reach} ${sy} L ${reach} ${ty} L ${tx} ${ty}`,
    reach,
    (sy + ty) / 2,
  ];
}
