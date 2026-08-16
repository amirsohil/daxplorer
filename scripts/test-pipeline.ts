import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzePbip } from "../src/analyze";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "sample-data");
const tablesDir = path.join(root, "Sales.SemanticModel", "definition", "tables");
const relPath = path.join(root, "Sales.SemanticModel", "definition", "relationships.tmdl");
const reportPath = path.join(root, "Sales.Report", "report.json");

const tableFiles = fs
  .readdirSync(tablesDir)
  .filter((f) => f.endsWith(".tmdl"))
  .map((f) => fs.readFileSync(path.join(tablesDir, f), "utf-8"));

const relationshipsFile = fs.readFileSync(relPath, "utf-8");

function loadReportJson(): unknown {
  const raw = fs.readFileSync(reportPath);
  // report.json is UTF-8 with a BOM in this sample export.
  const text = raw.toString("utf-8").replace(/^\uFEFF/, "");
  return JSON.parse(text);
}

const result = analyzePbip({
  tableFiles,
  relationshipsFile,
  reportJsonFiles: [loadReportJson()],
});

const byKind = { table: 0, column: 0, measure: 0 };
for (const n of result.nodes.values()) byKind[n.kind]++;

const edgesByKind: Record<string, number> = {};
for (const e of result.edges) edgesByKind[e.kind] = (edgesByKind[e.kind] ?? 0) + 1;

console.log("=== Node counts ===");
console.log(byKind);

console.log("\n=== Edge counts ===");
console.log(edgesByKind);

console.log("\n=== Usage ===");
console.log("used directly:", result.usedDirectly.size);
console.log("used indirectly:", result.usedIndirectly.size);
console.log("structural (relationship-anchored):", result.structural.size);
console.log("unused:", result.unused.size);
console.log(
  "unused names:",
  [...result.unused].map((id) => result.nodes.get(id)!.name)
);

console.log("\n=== Findings ===");
const findingsByTitle: Record<string, number> = {};
for (const f of result.findings) findingsByTitle[f.title] = (findingsByTitle[f.title] ?? 0) + 1;
console.log(findingsByTitle);
console.log(
  "sample findings:",
  result.findings.slice(0, 6).map((f) => `[${f.severity}] ${f.title}: ${f.detail}`)
);

console.log("\n=== Clusters (dependency mode) ===");
const clusterSizes = new Map<number, number>();
for (const c of result.clusters.values()) clusterSizes.set(c, (clusterSizes.get(c) ?? 0) + 1);
console.log("cluster count:", clusterSizes.size);
console.log("sizes:", [...clusterSizes.entries()].sort((a, b) => b[1] - a[1]));

console.log("\n=== Cycle detail ===");
for (const f of result.findings.filter((f) => f.title === "Circular dependency")) {
  console.log(f.detail);
}

console.log("\n=== KPI-reference edges ===");
for (const e of result.edges.filter((e) => e.kind === "kpi-reference")) {
  console.log(`${result.nodes.get(e.source)?.name} -> ${result.nodes.get(e.target)?.name}`);
}

console.log("\n=== Margin measure raw kpiExpression ===");
const marginNode = [...result.nodes.values()].find((n) => n.name === "Margin" && n.kind === "measure");
console.log(JSON.stringify(marginNode?.kpiExpression));
