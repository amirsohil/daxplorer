import { TLine, tokenizeLines, readAssignedValue, readNameToken } from "./lines";
import { ModelNode } from "../types";

function skipBlock(lines: TLine[], i: number, atDepth: number): number {
  let idx = i + 1;
  while (idx < lines.length) {
    const ln = lines[idx];
    if (ln.blank) {
      let j = idx + 1;
      while (j < lines.length && lines[j].blank) j++;
      if (j < lines.length && lines[j].depth > atDepth) {
        idx++;
        continue;
      }
      break;
    }
    if (ln.depth > atDepth) {
      idx++;
      continue;
    }
    break;
  }
  return idx;
}

interface PropScanResult {
  properties: Record<string, string>;
  flags: Set<string>;
  kpiExpr: string;
  nextIndex: number;
}

// Scans the depth = declDepth+1 property lines under a measure/column
// declaration (formatString, displayFolder, isHidden, kpi block, etc.)
function scanProperties(lines: TLine[], startIndex: number, declDepth: number): PropScanResult {
  const properties: Record<string, string> = {};
  const flags = new Set<string>();
  let kpiExpr = "";
  const propDepth = declDepth + 1;
  let i = startIndex;

  while (i < lines.length) {
    const ln = lines[i];
    if (ln.blank) {
      let j = i + 1;
      while (j < lines.length && lines[j].blank) j++;
      if (j < lines.length && lines[j].depth >= propDepth) {
        i++;
        continue;
      }
      break;
    }
    if (ln.depth < propDepth) break;
    if (ln.depth > propDepth) {
      // Stray deeper content we didn't expect here — skip defensively.
      i++;
      continue;
    }

    const text = ln.text;
    if (text === "kpi") {
      // Nested block: targetExpression / statusExpression / trendExpression,
      // each of which can itself reference measures/columns.
      let j = i + 1;
      const kpiDepth = propDepth + 1;
      const kpiParts: string[] = [];
      while (j < lines.length) {
        const kln = lines[j];
        if (kln.blank) {
          let k = j + 1;
          while (k < lines.length && lines[k].blank) k++;
          if (k < lines.length && lines[k].depth >= kpiDepth) {
            j++;
            continue;
          }
          break;
        }
        if (kln.depth < kpiDepth) break;
        if (kln.depth === kpiDepth) {
          const { name: key, rest } = readNameToken(kln.text);
          const frag = rest.replace(/^=\s*/, "");
          const { value, nextIndex } = readAssignedValue(lines, j, kpiDepth, frag);
          kpiParts.push(value);
          j = nextIndex;
          continue;
        }
        j++;
      }
      kpiExpr = kpiParts.join("\n");
      i = j;
      continue;
    }

    if (text.startsWith("annotation ") || text.startsWith("changedProperty")) {
      i = skipBlock(lines, i, propDepth);
      continue;
    }

    const colonIdx = text.indexOf(":");
    if (colonIdx !== -1 && /^[A-Za-z][\w]*$/.test(text.slice(0, colonIdx))) {
      const key = text.slice(0, colonIdx).trim();
      const value = text.slice(colonIdx + 1).trim();
      properties[key] = value;
      i++;
      continue;
    }

    // Bare flag line, e.g. `isHidden`, `isKey`.
    if (/^[A-Za-z][\w]*$/.test(text)) {
      flags.add(text);
      i++;
      continue;
    }

    // Unrecognized property shape — skip its block defensively rather than
    // mis-parsing it as something else.
    i = skipBlock(lines, i, propDepth);
  }

  return { properties, flags, kpiExpr, nextIndex: i };
}

export interface ParsedTable {
  tableName: string;
  tableDescription?: string;
  columns: ModelNode[];
  measures: ModelNode[];
}

export function parseTmdlTableFile(source: string): ParsedTable | null {
  const lines = tokenizeLines(source);
  let i = 0;
  let pendingDoc: string[] = [];
  let tableName: string | null = null;
  let tableDescription: string | undefined;
  const columns: ModelNode[] = [];
  const measures: ModelNode[] = [];

  while (i < lines.length) {
    const ln = lines[i];
    if (ln.blank) {
      i++;
      continue;
    }
    if (ln.text.startsWith("///")) {
      pendingDoc.push(ln.text.replace(/^\/\/\/\s?/, ""));
      i++;
      continue;
    }

    if (tableName === null && ln.text.startsWith("table ")) {
      const { name } = readNameToken(ln.text.slice("table ".length));
      tableName = name;
      if (pendingDoc.length) tableDescription = pendingDoc.join(" ").trim();
      pendingDoc = [];
      i++;
      continue;
    }

    if (tableName === null) {
      // Not inside a table declaration yet and this isn't a doc-comment —
      // stray content; skip.
      pendingDoc = [];
      i++;
      continue;
    }

    if (ln.depth !== 1) {
      i++;
      continue;
    }

    if (ln.text.startsWith("measure ")) {
      const { name, rest } = readNameToken(ln.text.slice("measure ".length));
      const description = pendingDoc.length ? pendingDoc.join(" ").trim() : undefined;
      pendingDoc = [];
      const firstFrag = rest.replace(/^=\s*/, "");
      const { value: expr, nextIndex } = readAssignedValue(lines, i, 1, firstFrag);
      const { properties, flags, kpiExpr, nextIndex: afterProps } = scanProperties(lines, nextIndex, 1);
      measures.push({
        id: `measure:${tableName}.${name}`,
        kind: "measure",
        table: tableName,
        name,
        expression: expr,
        kpiExpression: kpiExpr || undefined,
        formatString: properties.formatString,
        displayFolder: properties.displayFolder,
        isHidden: flags.has("isHidden"),
        description,
      });
      i = afterProps;
      continue;
    }

    if (ln.text.startsWith("column ")) {
      const { name, rest } = readNameToken(ln.text.slice("column ".length));
      const description = pendingDoc.length ? pendingDoc.join(" ").trim() : undefined;
      pendingDoc = [];
      let expr: string | undefined;
      let afterDecl = i + 1;
      if (rest.startsWith("=")) {
        const firstFrag = rest.replace(/^=\s*/, "");
        const r = readAssignedValue(lines, i, 1, firstFrag);
        expr = r.value;
        afterDecl = r.nextIndex;
      }
      const { properties, flags, nextIndex: afterProps } = scanProperties(lines, afterDecl, 1);
      columns.push({
        id: `column:${tableName}.${name}`,
        kind: "column",
        table: tableName,
        name,
        expression: expr, // present only for calculated columns
        formatString: properties.formatString,
        displayFolder: properties.displayFolder,
        isHidden: flags.has("isHidden"),
        description,
      });
      i = afterProps;
      continue;
    }

    // partition / calculationGroup / hierarchy / anything else we don't
    // semantically parse yet — skip the whole block safely.
    pendingDoc = [];
    i = skipBlock(lines, i, 1);
  }

  if (tableName === null) return null;
  return { tableName, tableDescription, columns, measures };
}
