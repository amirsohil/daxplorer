// Pulls measure and column references out of a raw DAX expression.
//
// DAX's own syntax disambiguates the two cases we care about:
//   'Table Name'[Column]   or   TableName[Column]   -> qualified column ref
//   [Measure Name]                                   -> bare measure ref
// A bracket group is only a bare measure reference if it is NOT immediately
// preceded by a table identifier or closing quote — that's what the two
// regexes' lookbehinds encode.

export interface ColumnRef {
  table: string;
  column: string;
}

export interface DaxRefs {
  measures: string[]; // de-duplicated measure names referenced
  columns: ColumnRef[]; // de-duplicated column references
}

const QUALIFIED_COLUMN_RE = /(?:'([^']+)'|\b([A-Za-z_][\w]*))\[([^\]]+)\]/g;
const BARE_BRACKET_RE = /(?<!['\w])\[([^\]]+)\]/g;

// Strips `--` line comments. This is a light-touch pass — it doesn't try to
// respect string literals, so a `--` inside a quoted DAX string could be
// mis-stripped. Acceptable trade-off for a static-analysis tool; documented
// as a known limitation.
function stripLineComments(dax: string): string {
  return dax
    .split("\n")
    .map((line) => {
      const idx = line.indexOf("--");
      return idx === -1 ? line : line.slice(0, idx);
    })
    .join("\n");
}

export function extractDaxRefs(daxExpression: string): DaxRefs {
  const dax = stripLineComments(daxExpression);

  const columns: ColumnRef[] = [];
  const columnKeySet = new Set<string>();
  const qualifiedSpans: Array<[number, number]> = [];

  let m: RegExpExecArray | null;
  QUALIFIED_COLUMN_RE.lastIndex = 0;
  while ((m = QUALIFIED_COLUMN_RE.exec(dax))) {
    const table = m[1] ?? m[2];
    const column = m[3];
    const key = `${table}[${column}]`;
    if (!columnKeySet.has(key)) {
      columnKeySet.add(key);
      columns.push({ table, column });
    }
    qualifiedSpans.push([m.index, m.index + m[0].length]);
  }

  const measures: string[] = [];
  const measureSet = new Set<string>();
  BARE_BRACKET_RE.lastIndex = 0;
  while ((m = BARE_BRACKET_RE.exec(dax))) {
    const name = m[1];
    if (!measureSet.has(name)) {
      measureSet.add(name);
      measures.push(name);
    }
  }

  return { measures, columns };
}
