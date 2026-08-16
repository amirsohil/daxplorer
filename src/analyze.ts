import { ModelNode, ModelRelationship, VisualUsage, AnalysisResult, GraphEdge, RuleFinding } from "./types";
import { parseTmdlTableFile } from "./parser/tmdl-table";
import { parseRelationshipsTmdl } from "./parser/tmdl-relationships";
import { parseLegacyReportJson } from "./parser/report-legacy";
import { buildGraph } from "./graph/build";
import { computeUsage } from "./graph/reachability";
import { runRules } from "./graph/rules";
import { louvain, buildClusterEdges, ClusterMode } from "./graph/louvain";

export interface RawPbipInput {
  tableFiles: string[]; // raw contents of each definition/tables/*.tmdl file
  relationshipsFile?: string; // raw contents of relationships.tmdl
  reportJsonFiles: unknown[]; // parsed JSON of each report.json found (legacy format)
}

export interface ParsedAnalysis {
  nodes: Map<string, ModelNode>;
  edges: GraphEdge[];
  usedDirectly: Set<string>;
  usedIndirectly: Set<string>;
  structural: Set<string>;
  unused: Set<string>;
  findings: RuleFinding[];
  visualsByField: Map<string, VisualUsage[]>;
}

// The mode-independent half of analysis: parsing and usage/rules don't
// depend on which edge type clustering uses, so this only needs to run
// once per loaded model — not once per toggle click.
export function parseAndAnalyze(input: RawPbipInput): ParsedAnalysis {
  const allNodes: ModelNode[] = [];
  for (const src of input.tableFiles) {
    const parsed = parseTmdlTableFile(src);
    if (!parsed) continue;
    allNodes.push({
      id: `table:${parsed.tableName}`,
      kind: "table",
      table: parsed.tableName,
      name: parsed.tableName,
      description: parsed.tableDescription,
    });
    allNodes.push(...parsed.columns);
    allNodes.push(...parsed.measures);
  }

  const relationships: ModelRelationship[] = input.relationshipsFile
    ? parseRelationshipsTmdl(input.relationshipsFile)
    : [];

  const visuals: VisualUsage[] = input.reportJsonFiles.flatMap((json) => parseLegacyReportJson(json));

  const built = buildGraph(allNodes, relationships, visuals);
  const usage = computeUsage(built.nodes, built.edges, built.usedDirectly, relationships);
  const findings = runRules(built.nodes, built.edges, usage.unused);

  return {
    nodes: built.nodes,
    edges: built.edges,
    usedDirectly: built.usedDirectly,
    usedIndirectly: usage.usedIndirectly,
    structural: usage.structural,
    unused: usage.unused,
    findings,
    visualsByField: built.visualsByField,
  };
}

// Cheap to re-run on every toggle — no re-parsing, just Louvain over the
// already-built edge list.
export function clusterNodes(parsed: ParsedAnalysis, mode: ClusterMode): Map<string, number> {
  const clusterableIds = [...parsed.nodes.values()].filter((n) => n.kind !== "table").map((n) => n.id);
  const clusterEdges = buildClusterEdges(parsed.edges, mode);
  return louvain(clusterableIds, clusterEdges);
}

export function toAnalysisResult(parsed: ParsedAnalysis, clusters: Map<string, number>): AnalysisResult {
  return { ...parsed, clusters };
}

// Convenience one-shot entry point — used by the Node test scripts, where
// re-clustering performance doesn't matter.
export function analyzePbip(input: RawPbipInput, clusterMode: ClusterMode = "dependency"): AnalysisResult {
  const parsed = parseAndAnalyze(input);
  const clusters = clusterNodes(parsed, clusterMode);
  return toAnalysisResult(parsed, clusters);
}
