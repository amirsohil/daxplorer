// Core domain types shared across the parser, graph, and UI layers.

export type NodeKind = "table" | "column" | "measure";

export interface ModelNode {
  id: string; // stable id, e.g. "measure:Sales.Sales Amount" or "column:Sales.Quantity" or "table:Sales"
  kind: NodeKind;
  table: string;
  name: string;
  expression?: string; // raw DAX that computes this measure/calculated column's own value
  kpiExpression?: string; // raw DAX from an attached KPI's target/status/trend expressions, if any —
  // kept separate from `expression` because it's a dashboarding indicator formula, not part of
  // the measure's own value computation, and merging the two manufactures false circular deps.
  formatString?: string;
  isHidden?: boolean;
  displayFolder?: string;
  description?: string; // from /// doc comments
}

export interface ModelRelationship {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  isActive: boolean;
}

export interface ParsedModel {
  nodes: Map<string, ModelNode>;
  relationships: ModelRelationship[];
}

export type EdgeKind = "reference" | "kpi-reference" | "relationship" | "co-usage";

export interface GraphEdge {
  source: string; // node id
  target: string; // node id
  kind: EdgeKind;
  weight: number; // for co-usage: number of visuals they co-occur in
}

export interface VisualUsage {
  page: string;
  visualName: string;
  visualType: string;
  fields: string[]; // node ids of measures/columns this visual displays
}

export interface ParsedReport {
  visuals: VisualUsage[];
}

export interface RuleFinding {
  id: string;
  severity: "error" | "warning" | "info";
  nodeId: string;
  title: string;
  detail: string;
}

export interface AnalysisResult {
  nodes: Map<string, ModelNode>;
  edges: GraphEdge[];
  usedDirectly: Set<string>; // referenced directly by a visual
  usedIndirectly: Set<string>; // reachable from a directly-used node via reference edges
  structural: Set<string>; // columns that anchor an active relationship — never "unused" even if never displayed
  unused: Set<string>; // measures/columns with no direct/indirect usage and no structural role
  findings: RuleFinding[];
  clusters: Map<string, number>; // nodeId -> cluster id (Louvain)
  visualsByField: Map<string, VisualUsage[]>;
}
