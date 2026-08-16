import {
  forceSimulation,
  forceLink,
  forceManyBody,
  forceCollide,
  forceCenter,
  forceX,
  forceY,
  Simulation,
  SimulationNodeDatum,
  SimulationLinkDatum,
} from "d3-force";
import { AnalysisResult, ModelNode, GraphEdge } from "../types";
import { ClusterMode } from "../graph/louvain";

export interface SimNode extends SimulationNodeDatum {
  id: string;
  node: ModelNode;
  cluster: number;
  degree: number;
  radius: number;
  status: "used" | "structural" | "unused";
}

export interface SimLink extends SimulationLinkDatum<SimNode> {
  kind: GraphEdge["kind"];
  weight: number;
}

export interface Scene {
  nodes: SimNode[];
  links: SimLink[];
  sim: Simulation<SimNode, SimLink>;
}

// Which edge kind drives the layout/visible connections depends on the
// active cluster mode, so what you SEE always matches what you're
// clustered/laid-out by — switching modes shouldn't show one relationship
// type while grouping by another.
function activeEdgeKind(mode: ClusterMode): GraphEdge["kind"] {
  return mode === "dependency" ? "reference" : "co-usage";
}

export function buildScene(result: AnalysisResult, mode: ClusterMode, width: number, height: number): Scene {
  const kind = activeEdgeKind(mode);

  const degree = new Map<string, number>();
  for (const e of result.edges) {
    if (e.kind !== kind) continue;
    degree.set(e.source, (degree.get(e.source) ?? 0) + 1);
    degree.set(e.target, (degree.get(e.target) ?? 0) + 1);
  }

  const nodeList = [...result.nodes.values()].filter((n) => n.kind !== "table");
  const nodes: SimNode[] = nodeList.map((n) => {
    const deg = degree.get(n.id) ?? 0;
    const status: SimNode["status"] = result.unused.has(n.id) ? "unused" : result.structural.has(n.id) && !result.usedDirectly.has(n.id) && !result.usedIndirectly.has(n.id) ? "structural" : "used";
    return {
      id: n.id,
      node: n,
      cluster: result.clusters.get(n.id) ?? 0,
      degree: deg,
      radius: 3.5 + Math.min(11, Math.sqrt(deg + 1) * 2.4),
      status,
      x: width / 2 + (Math.random() - 0.5) * 40,
      y: height / 2 + (Math.random() - 0.5) * 40,
    };
  });

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const seenPairs = new Set<string>();
  const links: SimLink[] = [];
  for (const e of result.edges) {
    if (e.kind !== kind) continue;
    if (!nodeById.has(e.source) || !nodeById.has(e.target)) continue;
    // co-usage is stored in both directions with equal weight — draw once.
    const pairKey = kind === "co-usage" ? [e.source, e.target].sort().join("|") : `${e.source}|${e.target}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    links.push({ source: e.source, target: e.target, kind: e.kind, weight: e.weight });
  }

  const sim = forceSimulation<SimNode, SimLink>(nodes)
    .force(
      "link",
      forceLink<SimNode, SimLink>(links)
        .id((d) => d.id)
        .distance(34)
        .strength(0.5)
    )
    .force("charge", forceManyBody().strength(-70).distanceMax(420))
    .force("collide", forceCollide<SimNode>((d) => d.radius + 2.5))
    .force("center", forceCenter(width / 2, height / 2))
    .force("x", forceX(width / 2).strength(0.02))
    .force("y", forceY(height / 2).strength(0.02))
    .alpha(1)
    .alphaDecay(0.02);

  return { nodes, links, sim };
}
