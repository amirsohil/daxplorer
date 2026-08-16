import { ModelNode, ModelRelationship, GraphEdge } from "../types";

function buildAdjacency(edges: GraphEdge[], kinds: GraphEdge["kind"][]) {
  const forward = new Map<string, string[]>();
  const backward = new Map<string, string[]>();
  for (const e of edges) {
    if (!kinds.includes(e.kind)) continue;
    if (!forward.has(e.source)) forward.set(e.source, []);
    forward.get(e.source)!.push(e.target);
    if (!backward.has(e.target)) backward.set(e.target, []);
    backward.get(e.target)!.push(e.source);
  }
  return { forward, backward };
}

function bfs(start: Iterable<string>, adjacency: Map<string, string[]>): Set<string> {
  const seen = new Set<string>(start);
  const queue = [...start];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const next of adjacency.get(cur) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

export interface UsageResult {
  usedIndirectly: Set<string>;
  structural: Set<string>;
  unused: Set<string>;
}

export function computeUsage(
  nodes: Map<string, ModelNode>,
  edges: GraphEdge[],
  usedDirectly: Set<string>,
  relationships: ModelRelationship[]
): UsageResult {
  // A used measure's KPI target/status/trend expressions are effectively used
  // too (they drive what the KPI indicator shows), even though they're not
  // part of the measure's own value computation — so usage propagation
  // includes kpi-reference edges, unlike cycle/depth analysis below.
  const { forward } = buildAdjacency(edges, ["reference", "kpi-reference"]);
  const reachable = bfs(usedDirectly, forward);
  const usedIndirectly = new Set<string>();
  for (const id of reachable) {
    if (!usedDirectly.has(id)) usedIndirectly.add(id);
  }

  const structural = new Set<string>();
  for (const rel of relationships) {
    const fromId = `column:${rel.fromTable}.${rel.fromColumn}`;
    const toId = `column:${rel.toTable}.${rel.toColumn}`;
    if (nodes.has(fromId)) structural.add(fromId);
    if (nodes.has(toId)) structural.add(toId);
  }

  const unused = new Set<string>();
  for (const [id, node] of nodes) {
    if (node.kind === "table") continue;
    if (usedDirectly.has(id) || usedIndirectly.has(id) || structural.has(id)) continue;
    unused.add(id);
  }

  return { usedIndirectly, structural, unused };
}

// "What does this node need to be computed?" — forward along reference edges.
export function getDescendants(nodeId: string, edges: GraphEdge[]): Set<string> {
  const { forward } = buildAdjacency(edges, ["reference"]);
  const result = bfs([nodeId], forward);
  result.delete(nodeId);
  return result;
}

// "What breaks if I change/remove this?" — reverse along reference edges. This
// is the blast-radius feature: click a node, highlight everything that
// depends on it (directly or transitively).
export function getAncestors(nodeId: string, edges: GraphEdge[]): Set<string> {
  const { backward } = buildAdjacency(edges, ["reference"]);
  const result = bfs([nodeId], backward);
  result.delete(nodeId);
  return result;
}

export interface Cycle {
  nodeIds: string[];
}

// Detects circular DAX dependencies (A references B references A) via DFS
// with a recursion stack. Reports each cycle once.
export function detectCycles(nodes: Map<string, ModelNode>, edges: GraphEdge[]): Cycle[] {
  const { forward } = buildAdjacency(edges, ["reference"]);
  const cycles: Cycle[] = [];
  const seenCycleKeys = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const onStack = new Set<string>();

  function dfs(node: string) {
    visited.add(node);
    stack.push(node);
    onStack.add(node);
    for (const next of forward.get(node) ?? []) {
      if (!visited.has(next)) {
        dfs(next);
      } else if (onStack.has(next)) {
        const startIdx = stack.indexOf(next);
        const cycleNodes = stack.slice(startIdx);
        const key = [...cycleNodes].sort().join("|");
        if (!seenCycleKeys.has(key)) {
          seenCycleKeys.add(key);
          cycles.push({ nodeIds: cycleNodes });
        }
      }
    }
    stack.pop();
    onStack.delete(node);
  }

  for (const id of nodes.keys()) {
    if (!visited.has(id)) dfs(id);
  }
  return cycles;
}
