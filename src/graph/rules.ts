import { ModelNode, GraphEdge, RuleFinding } from "../types";
import { detectCycles, getDescendants } from "./reachability";

const ITERATOR_FNS = ["SUMX", "AVERAGEX", "MINX", "MAXX", "COUNTX", "RANKX", "FILTER", "CONCATENATEX", "GROUPBY"];

function countIteratorCalls(expr: string): number {
  let count = 0;
  for (const fn of ITERATOR_FNS) {
    const re = new RegExp(`\\b${fn}\\s*\\(`, "gi");
    const matches = expr.match(re);
    if (matches) count += matches.length;
  }
  return count;
}

export function runRules(
  nodes: Map<string, ModelNode>,
  edges: GraphEdge[],
  unused: Set<string>
): RuleFinding[] {
  const findings: RuleFinding[] = [];

  for (const id of unused) {
    const n = nodes.get(id)!;
    findings.push({
      id: `unused:${id}`,
      severity: "warning",
      nodeId: id,
      title: `Unused ${n.kind}`,
      detail: `"${n.name}" isn't shown on any visual and nothing else depends on it. Candidate for cleanup.`,
    });
  }

  const cycles = detectCycles(nodes, edges);
  for (const cycle of cycles) {
    const names = cycle.nodeIds.map((id) => nodes.get(id)?.name ?? id).join(" → ");
    for (const id of cycle.nodeIds) {
      findings.push({
        id: `cycle:${cycle.nodeIds.join(",")}:${id}`,
        severity: "error",
        nodeId: id,
        title: "Circular dependency",
        detail: `Part of a reference cycle: ${names} → ${nodes.get(cycle.nodeIds[0])?.name ?? cycle.nodeIds[0]}.`,
      });
    }
  }

  for (const [id, n] of nodes) {
    if (n.kind !== "measure" || !n.expression) continue;
    const iterCount = countIteratorCalls(n.expression);
    if (iterCount >= 2) {
      findings.push({
        id: `iterator:${id}`,
        severity: "info",
        nodeId: id,
        title: "Iterator-heavy measure",
        detail: `Uses ${iterCount} row-context iterator calls (SUMX/FILTER/etc.) — worth checking for row-by-row performance cost on large tables.`,
      });
    }

    const depth = getDescendants(id, edges).size;
    if (depth >= 8) {
      findings.push({
        id: `depth:${id}`,
        severity: "info",
        nodeId: id,
        title: "Deep dependency chain",
        detail: `Transitively depends on ${depth} other measures/columns — changes upstream are more likely to have unexpected effects here.`,
      });
    }
  }

  return findings;
}
