// TMDL is a tab-indented, line-oriented format. Every parsing decision in this
// module (where a measure's expression ends, where a property block ends)
// hinges on comparing tab-depth between lines, so we tokenize that once here
// rather than re-counting tabs all over the parser.

export interface TLine {
  depth: number; // count of leading tab characters
  text: string; // line content with leading tabs stripped, trailing whitespace trimmed
  blank: boolean;
}

export function tokenizeLines(source: string): TLine[] {
  const rawLines = source.split(/\r\n|\r|\n/);
  const lines: TLine[] = [];
  for (const raw of rawLines) {
    const trimmedEnd = raw.replace(/\s+$/, "");
    if (trimmedEnd.length === 0) {
      lines.push({ depth: 0, text: "", blank: true });
      continue;
    }
    let depth = 0;
    while (depth < trimmedEnd.length && trimmedEnd[depth] === "\t") depth++;
    lines.push({ depth, text: trimmedEnd.slice(depth), blank: false });
  }
  return lines;
}

// Property lines (formatString:, kpi, annotation, etc.) always sit exactly
// one level deeper than their owning declaration. But how much *deeper*
// multi-line expression continuation sits varies: a measure's own body is
// pushed two levels deeper (Power BI's formatter reserves declDepth+1 for
// properties), while a nested assignment like a KPI's targetExpression body
// continues just one level deeper than itself, with no such reservation.
// Rather than hardcode either offset, we walk forward and stop only when a
// line at declDepth+1 recognizably starts a new property — anything deeper,
// or anything at declDepth+1 that doesn't match a known property shape
// (including bare DAX keywords like RETURN, which must not be mistaken for
// a property flag), is treated as continuation.
const BARE_FLAG_WORDS = new Set(["isHidden", "isKey", "discourageImplicitMeasures"]);

function looksLikePropertyLine(text: string): boolean {
  if (/^[A-Za-z][\w]*:/.test(text)) return true; // key: value
  if (text === "kpi") return true;
  if (text.startsWith("annotation ")) return true;
  if (text.startsWith("changedProperty")) return true;
  if (BARE_FLAG_WORDS.has(text)) return true;
  return false;
}

function isContinuationLine(ln: TLine, declDepth: number): boolean {
  if (ln.depth <= declDepth) return false;
  if (ln.depth === declDepth + 1 && looksLikePropertyLine(ln.text)) return false;
  return true;
}

// Reads a `key = value` style assignment that may be: inline on one line,
// a triple-backtick fenced block, or a multi-line continuation indented
// deeper than the declaration. Returns the assembled value and the index of
// the next unconsumed line.
export function readAssignedValue(
  lines: TLine[],
  declIndex: number,
  declDepth: number,
  firstFragment: string
): { value: string; nextIndex: number } {
  const frag = firstFragment.trim();

  // Fenced block: ```  ...content...  ```
  if (frag === "```" || frag.startsWith("```")) {
    const collected: string[] = [];
    let i = declIndex + 1;
    // content immediately after the opening fence on the same line (rare)
    const sameLineTail = frag.slice(3).trim();
    if (sameLineTail && sameLineTail !== "```") collected.push(sameLineTail);
    while (i < lines.length) {
      const ln = lines[i];
      if (!ln.blank && ln.text.trim() === "```") {
        i++;
        break;
      }
      collected.push(ln.blank ? "" : ln.text);
      i++;
    }
    return { value: collected.join("\n").trim(), nextIndex: i };
  }

  // Non-empty inline fragment: peek ahead to see if it continues.
  const fragments: string[] = [];
  if (frag.length > 0) fragments.push(frag);

  let i = declIndex + 1;
  while (i < lines.length) {
    const ln = lines[i];
    if (ln.blank) {
      // Only keep consuming through a blank line if the next non-blank line
      // is still part of the continuation — peek past it to decide.
      let j = i + 1;
      while (j < lines.length && lines[j].blank) j++;
      if (j < lines.length && isContinuationLine(lines[j], declDepth)) {
        fragments.push("");
        i++;
        continue;
      }
      break;
    }
    if (isContinuationLine(ln, declDepth)) {
      fragments.push(ln.text);
      i++;
      continue;
    }
    break;
  }

  return { value: fragments.join("\n").trim(), nextIndex: i };
}

// Splits a leading `identifier` token off a line, honoring single-quoted
// names (which may contain spaces / special characters).
export function readNameToken(text: string): { name: string; rest: string } {
  const s = text.trim();
  if (s.startsWith("'")) {
    const end = s.indexOf("'", 1);
    if (end !== -1) {
      return { name: s.slice(1, end), rest: s.slice(end + 1).trim() };
    }
  }
  const m = s.match(/^(\S+)/);
  if (!m) return { name: "", rest: "" };
  return { name: m[1], rest: s.slice(m[1].length).trim() };
}
