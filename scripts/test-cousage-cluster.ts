import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzePbip } from "../src/analyze";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "sample-data");
const tablesDir = path.join(root, "Sales.SemanticModel", "definition", "tables");
const relPath = path.join(root, "Sales.SemanticModel", "definition", "relationships.tmdl");
const reportPath = path.join(root, "Sales.Report", "report.json");

const tableFiles = fs.readdirSync(tablesDir).filter((f) => f.endsWith(".tmdl")).map((f) => fs.readFileSync(path.join(tablesDir, f), "utf-8"));
const relationshipsFile = fs.readFileSync(relPath, "utf-8");
const reportJson = JSON.parse(fs.readFileSync(reportPath, "utf-8").replace(/^\uFEFF/, ""));

const result = analyzePbip({ tableFiles, relationshipsFile, reportJsonFiles: [reportJson] }, "co-usage");

const clusterSizes = new Map<number, number>();
for (const c of result.clusters.values()) clusterSizes.set(c, (clusterSizes.get(c) ?? 0) + 1);
console.log("co-usage mode cluster count:", clusterSizes.size);
console.log("top cluster sizes:", [...clusterSizes.values()].sort((a, b) => b - a).slice(0, 10));

// spot check: show members of the largest cluster
const largest = [...clusterSizes.entries()].sort((a, b) => b[1] - a[1])[0][0];
const members = [...result.clusters.entries()].filter(([, c]) => c === largest).map(([id]) => result.nodes.get(id)!.name);
console.log("largest cluster members:", members);
