import { SimNode, SimLink } from "./graph-scene";
import { clusterHex, hexToRgba, ACCENT_HEX } from "./colors";

export interface Transform {
  x: number;
  y: number;
  k: number;
}

export interface RenderOptions {
  selectedId: string | null;
  hoveredId: string | null;
  highlightSet: Set<string> | null; // blast radius of the selected node, when set
  searchMatches: Set<string> | null;
  isolateUnused: boolean;
}

const BG = "#0b0e14";
const NEUTRAL_EDGE = "#3a4256";

function nodeAsObj(v: unknown): SimNode | null {
  return typeof v === "object" && v !== null ? (v as SimNode) : null;
}

export function render(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  transform: Transform,
  nodes: SimNode[],
  links: SimLink[],
  opts: RenderOptions
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = BG;
  ctx.fillRect(0, 0, width, height);

  ctx.translate(transform.x, transform.y);
  ctx.scale(transform.k, transform.k);

  const hasFocus = opts.highlightSet !== null;
  const isolate = opts.isolateUnused;

  // ---- edges ----
  for (const l of links) {
    const s = nodeAsObj(l.source);
    const t = nodeAsObj(l.target);
    if (!s || !t || s.x == null || t.x == null) continue;
    if (isolate && s.status !== "unused" && t.status !== "unused") continue;

    const bothHighlighted = hasFocus && opts.highlightSet!.has(s.id) && opts.highlightSet!.has(t.id);
    const sameCluster = s.cluster === t.cluster;
    const dim = hasFocus && !bothHighlighted;

    ctx.beginPath();
    ctx.moveTo(s.x, s.y!);
    ctx.lineTo(t.x, t.y!);

    if (bothHighlighted) {
      ctx.strokeStyle = ACCENT_HEX;
      ctx.lineWidth = 2 / transform.k;
    } else if (sameCluster) {
      ctx.strokeStyle = hexToRgba(clusterHex(s.cluster), dim ? 0.1 : 0.4);
      ctx.lineWidth = 1.1 / transform.k;
    } else {
      ctx.strokeStyle = hexToRgba(NEUTRAL_EDGE, dim ? 0.08 : 0.35);
      ctx.lineWidth = 1 / transform.k;
    }
    ctx.stroke();
  }

  // ---- nodes ----
  for (const n of nodes) {
    if (n.x == null || n.y == null) continue;
    if (isolate && n.status !== "unused") continue;

    const isSelected = n.id === opts.selectedId;
    const isHovered = n.id === opts.hoveredId;
    const inFocus = !hasFocus || opts.highlightSet!.has(n.id) || isSelected;
    const isSearchMatch = opts.searchMatches ? opts.searchMatches.has(n.id) : false;
    const dim = (hasFocus && !inFocus) || (opts.searchMatches !== null && !isSearchMatch);

    const color = n.status === "unused" ? "#565f73" : clusterHex(n.cluster);
    const alpha = dim ? 0.22 : 1;

    ctx.beginPath();
    ctx.arc(n.x, n.y, n.radius, 0, Math.PI * 2);

    if (n.status === "unused") {
      ctx.setLineDash([2.5 / transform.k, 2.5 / transform.k]);
      ctx.strokeStyle = hexToRgba(color, alpha);
      ctx.lineWidth = 1.4 / transform.k;
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.fillStyle = hexToRgba(color, n.status === "structural" ? alpha * 0.55 : alpha);
      ctx.fill();
      if (n.status === "structural") {
        ctx.strokeStyle = hexToRgba(color, alpha);
        ctx.lineWidth = 1.2 / transform.k;
        ctx.stroke();
      }
    }

    if (isSelected || isHovered) {
      ctx.beginPath();
      ctx.arc(n.x, n.y, n.radius + 3.5 / transform.k, 0, Math.PI * 2);
      ctx.strokeStyle = ACCENT_HEX;
      ctx.lineWidth = 1.6 / transform.k;
      ctx.stroke();
    }

    // Labels only render at a reasonable zoom level, or for
    // selected/highlighted/searched nodes, so the graph doesn't turn to
    // text-soup when zoomed out.
    const showLabel = transform.k > 1.15 || isSelected || isHovered || (hasFocus && inFocus) || isSearchMatch;
    if (showLabel && !dim) {
      ctx.font = `${11 / Math.min(transform.k, 1.6)}px "JetBrains Mono", monospace`;
      ctx.fillStyle = isSelected || isSearchMatch ? "#e8eaef" : "#8892a6";
      ctx.textBaseline = "middle";
      ctx.fillText(n.node.name, n.x + n.radius + 5 / transform.k, n.y);
    }
  }

  ctx.restore();
}

export function findNodeAt(nodes: SimNode[], x: number, y: number, transform: Transform): SimNode | null {
  const sx = (x - transform.x) / transform.k;
  const sy = (y - transform.y) / transform.k;
  let closest: SimNode | null = null;
  let closestDist = Infinity;
  for (const n of nodes) {
    if (n.x == null || n.y == null) continue;
    const dx = n.x - sx;
    const dy = n.y - sy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const hitRadius = n.radius + 4;
    if (dist <= hitRadius && dist < closestDist) {
      closest = n;
      closestDist = dist;
    }
  }
  return closest;
}
