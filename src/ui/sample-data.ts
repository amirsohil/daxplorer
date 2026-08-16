import type { RawPbipInput } from "../analyze";

const tableModules = import.meta.glob("/sample-data/Sales.SemanticModel/definition/tables/*.tmdl", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const relationshipsModules = import.meta.glob("/sample-data/Sales.SemanticModel/definition/relationships.tmdl", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const reportModules = import.meta.glob("/sample-data/Sales.Report/report.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export function getSampleData(): RawPbipInput {
  const tableFiles = Object.values(tableModules);
  const relationshipsFile = Object.values(relationshipsModules)[0];
  const reportRaw = Object.values(reportModules)[0];
  const reportJsonFiles = reportRaw ? [JSON.parse(reportRaw.replace(/^\uFEFF/, ""))] : [];
  return { tableFiles, relationshipsFile, reportJsonFiles };
}
