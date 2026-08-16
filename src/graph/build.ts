import { ModelNode, ModelRelationship, VisualUsage, GraphEdge } from "../types";
import { extractDaxRefs } from "../parser/dax-refs";

export interface BuiltGraph {
  nodes: Map<string, ModelNode>;
  edges: GraphEdge[];
  usedDirectly: Set<string>;
  visualsByField: Map<string, VisualUsage[]>; // for the "consuming visuals" panel
  unresolvedRefs: Array<{ from: string; raw: string }>;
}

export function buildGraph(
  allNodes: ModelNode[],
  relationships: ModelRelationship[],
  visuals: VisualUsage[]
): BuiltGraph {
  const nodes = new Map<string, ModelNode>();
  for (const n of allNodes) nodes.set(n.id, n);

  const measureIdByName = new Map<string, string>();
  for (const n of allNodes) {
    if (n.kind === "measure") measureIdByName.set(n.name, n.id);
  }

  const edges: GraphEdge[] = [];
  const edgeKey = (a: string, b: string, kind: string) => `${kind}::${a}=>${b}`;
  const edgeIndex = new Map<string, GraphEdge>();
  const addEdge = (source: string, target: string, kind: GraphEdge["kind"], weight = 1) => {
    if (source === target) return;
    const key = edgeKey(source, target, kind);
    const existing = edgeIndex.get(key);
    if (existing) {
      existing.weight += weight;
    } else {
      const edge: GraphEdge = { source, target, kind, weight };
      edgeIndex.set(key, edge);
      edges.push(edge);
    }
  };

  const unresolvedRefs: Array<{ from: string; raw: string }> = [];

  // Reference edges, from DAX expressions on measures and calculated columns.
  const addRefsFrom = (nodeId: string, expression: string, kind: "reference" | "kpi-reference") => {
    const refs = extractDaxRefs(expression);
    for (const mName of refs.measures) {
      const targetId = measureIdByName.get(mName);
      if (targetId) addEdge(nodeId, targetId, kind);
      else unresolvedRefs.push({ from: nodeId, raw: `[${mName}]` });
    }
    for (const col of refs.columns) {
      const targetId = `column:${col.table}.${col.column}`;
      if (nodes.has(targetId)) addEdge(nodeId, targetId, kind);
      else unresolvedRefs.push({ from: nodeId, raw: `${col.table}[${col.column}]` });
    }
  };

  for (const n of allNodes) {
    if (n.expression) addRefsFrom(n.id, n.expression, "reference");
    // KPI target/status/trend formulas are indicator expressions attached to
    // the measure, not part of computing its own value — kept as a distinct
    // edge kind so they can't manufacture a false circular dependency.
    if (n.kpiExpression) addRefsFrom(n.id, n.kpiExpression, "kpi-reference");
  }

  // Relationship edges (model-level joins between columns).
  for (const rel of relationships) {
    const fromId = `column:${rel.fromTable}.${rel.fromColumn}`;
    const toId = `column:${rel.toTable}.${rel.toColumn}`;
    if (nodes.has(fromId) && nodes.has(toId)) {
      addEdge(fromId, toId, "relationship");
    }
  }

  // Resolve visual field usage against actual node ids (try measure, then column).
  const usedDirectly = new Set<string>();
  const visualsByField = new Map<string, VisualUsage[]>();
  const resolvedVisuals: Array<{ visual: VisualUsage; fieldIds: string[] }> = [];

  for (const v of visuals) {
    const fieldIds: string[] = [];
    for (const raw of v.fields) {
      const dot = raw.indexOf(".");
      if (dot === -1) continue;
      const table = raw.slice(0, dot);
      const field = raw.slice(dot + 1);
      const measureId = `measure:${table}.${field}`;
      const columnId = `column:${table}.${field}`;
      const resolvedId = nodes.has(measureId) ? measureId : nodes.has(columnId) ? columnId : null;
      if (resolvedId) {
        fieldIds.push(resolvedId);
        usedDirectly.add(resolvedId);
        if (!visualsByField.has(resolvedId)) visualsByField.set(resolvedId, []);
        visualsByField.get(resolvedId)!.push(v);
      }
    }
    if (fieldIds.length > 1) resolvedVisuals.push({ visual: v, fieldIds });
  }

  // Co-usage edges: every pair of fields appearing together in the same visual.
  for (const { fieldIds } of resolvedVisuals) {
    for (let a = 0; a < fieldIds.length; a++) {
      for (let b = a + 1; b < fieldIds.length; b++) {
        addEdge(fieldIds[a], fieldIds[b], "co-usage");
        addEdge(fieldIds[b], fieldIds[a], "co-usage");
      }
    }
  }

  return { nodes, edges, usedDirectly, visualsByField, unresolvedRefs };
}
