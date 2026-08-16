import { tokenizeLines } from "./lines";
import { ModelRelationship } from "../types";

function parseTableColumnRef(s: string): { table: string; column: string } {
  let rest = s.trim();
  let table: string;
  if (rest.startsWith("'")) {
    const end = rest.indexOf("'", 1);
    table = rest.slice(1, end);
    rest = rest.slice(end + 1);
  } else {
    const dotIdx = rest.indexOf(".");
    table = dotIdx === -1 ? rest : rest.slice(0, dotIdx);
    rest = dotIdx === -1 ? "" : rest.slice(dotIdx);
  }
  rest = rest.replace(/^\./, "");
  let column: string;
  if (rest.startsWith("'")) {
    const end = rest.indexOf("'", 1);
    column = rest.slice(1, end);
  } else {
    column = rest.trim();
  }
  return { table, column };
}

export function parseRelationshipsTmdl(source: string): ModelRelationship[] {
  const lines = tokenizeLines(source);
  const relationships: ModelRelationship[] = [];
  let i = 0;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.blank || ln.depth !== 0 || !ln.text.startsWith("relationship ")) {
      i++;
      continue;
    }
    let fromRef: { table: string; column: string } | null = null;
    let toRef: { table: string; column: string } | null = null;
    let isActive = true;
    let j = i + 1;
    while (j < lines.length && (lines[j].blank || lines[j].depth >= 1)) {
      const pln = lines[j];
      if (!pln.blank) {
        if (pln.text.startsWith("fromColumn:")) {
          fromRef = parseTableColumnRef(pln.text.slice("fromColumn:".length));
        } else if (pln.text.startsWith("toColumn:")) {
          toRef = parseTableColumnRef(pln.text.slice("toColumn:".length));
        } else if (pln.text.startsWith("isActive:")) {
          isActive = pln.text.slice("isActive:".length).trim() !== "false";
        }
      }
      j++;
    }
    if (fromRef && toRef) {
      relationships.push({
        fromTable: fromRef.table,
        fromColumn: fromRef.column,
        toTable: toRef.table,
        toColumn: toRef.column,
        isActive,
      });
    }
    i = j;
  }
  return relationships;
}
