import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTmdlTableFile } from "../src/parser/tmdl-table";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tablesDir = path.resolve(__dirname, "..", "sample-data", "Sales.SemanticModel", "definition", "tables");

for (const f of fs.readdirSync(tablesDir).filter((f) => f.endsWith(".tmdl"))) {
  const src = fs.readFileSync(path.join(tablesDir, f), "utf-8");
  const parsed = parseTmdlTableFile(src);
  console.log(
    `${f.padEnd(28)} table=${parsed?.tableName ?? "?"} columns=${parsed?.columns.length ?? 0} measures=${parsed?.measures.length ?? 0}`
  );
}
