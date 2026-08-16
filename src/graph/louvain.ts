import { GraphEdge } from "../types";

export interface WeightedEdge {
  a: string;
  b: string;
  w: number;
}

export type ClusterMode = "dependency" | "co-usage";

// Converts the graph's directed, kind-tagged edges into the undirected
// weighted edge list Louvain operates on. "dependency" clusters on DAX
// reference edges (measures/columns that build on each other); "co-usage"
// clusters on which fields actually get placed on the same visuals — these
// can produce genuinely different, both-useful groupings.
export function buildClusterEdges(edges: GraphEdge[], mode: ClusterMode): WeightedEdge[] {
  if (mode === "dependency") {
    const sums = new Map<string, number>();
    for (const e of edges) {
      if (e.kind !== "reference") continue;
      const [a, b] = e.source < e.target ? [e.source, e.target] : [e.target, e.source];
      const key = `${a}|${b}`;
      sums.set(key, (sums.get(key) ?? 0) + e.weight);
    }
    return [...sums.entries()].map(([key, w]) => {
      const [a, b] = key.split("|");
      return { a, b, w };
    });
  }
  // co-usage edges are inserted symmetrically (both directions) with equal
  // weight in graph/build.ts, so taking the source<target direction avoids
  // double-counting the same visual co-occurrence.
  return edges
    .filter((e) => e.kind === "co-usage" && e.source < e.target)
    .map((e) => ({ a: e.source, b: e.target, w: e.weight }));
}

function buildAdj(nodeIds: string[], edges: WeightedEdge[]): Map<string, Map<string, number>> {
  const adj = new Map<string, Map<string, number>>();
  for (const id of nodeIds) adj.set(id, new Map());
  for (const { a, b, w } of edges) {
    if (w === 0 || !adj.has(a) || !adj.has(b)) continue;
    if (a === b) {
      adj.get(a)!.set(a, (adj.get(a)!.get(a) ?? 0) + w);
    } else {
      adj.get(a)!.set(b, (adj.get(a)!.get(b) ?? 0) + w);
      adj.get(b)!.set(a, (adj.get(b)!.get(a) ?? 0) + w);
    }
  }
  return adj;
}

// Self-loop weight counts twice toward a node's degree (standard convention).
function degree(adj: Map<string, Map<string, number>>, node: string): number {
  let sum = 0;
  for (const [nbr, w] of adj.get(node)!) sum += nbr === node ? 2 * w : w;
  return sum;
}

function totalM(adj: Map<string, Map<string, number>>): number {
  let s = 0;
  for (const id of adj.keys()) s += degree(adj, id);
  return s / 2;
}

function localMoving(nodeIds: string[], adj: Map<string, Map<string, number>>): Map<string, string> {
  const community = new Map(nodeIds.map((id) => [id, id]));
  const deg = new Map(nodeIds.map((id) => [id, degree(adj, id)]));
  const sigmaTot = new Map(nodeIds.map((id) => [id, deg.get(id)!]));
  const m = totalM(adj);
  if (m === 0) return community;
  const twoM = 2 * m;

  let improved = true;
  let pass = 0;
  while (improved && pass < 100) {
    improved = false;
    pass++;
    for (const node of nodeIds) {
      const home = community.get(node)!;
      const ki = deg.get(node)!;
      sigmaTot.set(home, sigmaTot.get(home)! - ki);

      const commWeights = new Map<string, number>();
      for (const [nbr, w] of adj.get(node)!) {
        if (nbr === node) continue; // self-loops are community-invariant, so they don't affect the choice
        const c = community.get(nbr)!;
        commWeights.set(c, (commWeights.get(c) ?? 0) + w);
      }

      let bestComm = home;
      let bestGain = (commWeights.get(home) ?? 0) - (sigmaTot.get(home)! * ki) / twoM;
      for (const [c, kiIn] of commWeights) {
        if (c === home) continue;
        const gain = kiIn - (sigmaTot.get(c)! * ki) / twoM;
        if (gain > bestGain + 1e-9) {
          bestGain = gain;
          bestComm = c;
        }
      }

      sigmaTot.set(bestComm, sigmaTot.get(bestComm)! + ki);
      if (bestComm !== home) {
        community.set(node, bestComm);
        improved = true;
      }
    }
  }
  return community;
}

function aggregateGraph(
  nodeIds: string[],
  adj: Map<string, Map<string, number>>,
  community: Map<string, string>
): { nodeIds: string[]; edges: WeightedEdge[] } {
  const newIds = [...new Set(community.values())];
  const edgeMap = new Map<string, number>();

  for (const node of nodeIds) {
    const cu = community.get(node)!;
    for (const [nbr, w] of adj.get(node)!) {
      const cv = community.get(nbr)!;
      if (node === nbr) {
        const key = `${cu}|${cu}`;
        edgeMap.set(key, (edgeMap.get(key) ?? 0) + w);
        continue;
      }
      // Symmetric adjacency visits every cross-node edge from both sides,
      // so halve when folding into the aggregated (community-level) edge.
      if (cu === cv) {
        const key = `${cu}|${cu}`;
        edgeMap.set(key, (edgeMap.get(key) ?? 0) + w / 2);
      } else {
        const [a, b] = cu < cv ? [cu, cv] : [cv, cu];
        const key = `${a}|${b}`;
        edgeMap.set(key, (edgeMap.get(key) ?? 0) + w / 2);
      }
    }
  }

  const edges: WeightedEdge[] = [];
  for (const [key, w] of edgeMap) {
    if (w === 0) continue;
    const [a, b] = key.split("|");
    edges.push({ a, b, w });
  }
  return { nodeIds: newIds, edges };
}

// Runs multi-level Louvain and returns a flat map from original node id to
// a stable integer cluster id.
export function louvain(nodeIds: string[], edges: WeightedEdge[], maxLevels = 10): Map<string, number> {
  let curNodeIds = nodeIds;
  let curEdges = edges;
  const membership = new Map(nodeIds.map((id) => [id, id]));

  for (let level = 0; level < maxLevels; level++) {
    if (curNodeIds.length <= 1) break;
    const adj = buildAdj(curNodeIds, curEdges);
    const community = localMoving(curNodeIds, adj);

    const distinctComms = new Set(community.values());
    if (distinctComms.size === curNodeIds.length) break; // converged — no further merges help

    for (const [orig, curId] of membership) {
      membership.set(orig, community.get(curId)!);
    }

    const agg = aggregateGraph(curNodeIds, adj, community);
    curNodeIds = agg.nodeIds;
    curEdges = agg.edges;
  }

  const clusterIds = new Map<string, number>();
  let nextId = 0;
  const result = new Map<string, number>();
  for (const [orig, finalComm] of membership) {
    if (!clusterIds.has(finalComm)) clusterIds.set(finalComm, nextId++);
    result.set(orig, clusterIds.get(finalComm)!);
  }
  return result;
}

// Standard modularity score — used only to sanity-check clustering quality
// in tests, not part of the runtime UI path.
export function modularity(nodeIds: string[], edges: WeightedEdge[], community: Map<string, number>): number {
  const adj = buildAdj(nodeIds, edges);
  const m = totalM(adj);
  if (m === 0) return 0;
  const sigmaTot = new Map<number, number>();
  const sigmaIn = new Map<number, number>();
  for (const id of nodeIds) {
    const c = community.get(id)!;
    sigmaTot.set(c, (sigmaTot.get(c) ?? 0) + degree(adj, id));
  }
  for (const id of nodeIds) {
    const c = community.get(id)!;
    for (const [nbr, w] of adj.get(id)!) {
      if (community.get(nbr) === c) {
        sigmaIn.set(c, (sigmaIn.get(c) ?? 0) + (nbr === id ? w : w / 2));
      }
    }
  }
  let Q = 0;
  for (const c of sigmaTot.keys()) {
    const tot = sigmaTot.get(c)!;
    const inn = sigmaIn.get(c) ?? 0;
    Q += inn / m - (tot / (2 * m)) ** 2;
  }
  return Q;
}
