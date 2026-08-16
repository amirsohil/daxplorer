# DAXplorer

A client-side dependency and impact map for Power BI semantic models. Point it
at a PBIP project folder and it shows you, as an interactive graph:

- **What's actually used** — every measure and column, marked as directly
  used (on a visual), indirectly used (something used depends on it),
  structural (anchors a relationship), or unused.
- **What breaks if you touch something** — click any node to see its full
  blast radius: everything upstream it depends on, and everything downstream
  that depends on it.
- **How your model actually clusters** — Louvain community detection groups
  measures/columns either by DAX dependency or by which fields get placed on
  the same visuals together, as a starting point for display-folder
  organization.
- **Rule-based findings** — unused fields, circular dependencies, iterator-
  heavy measures, and deep dependency chains.

Everything runs in your browser. Nothing you load is ever uploaded anywhere
— there's no backend, no database, no API calls, and it costs nothing to
host (it's a static site).

## Prior art, named honestly

This isn't the first tool in this space. [pbip-documenter](https://jonathanjihwankim.github.io/pbip-documenter)
and its sibling [pbip-impact-analyzer](https://github.com/JonathanJihwanKim/pbip-impact-analyzer)
already do client-side TMDL parsing, dependency lookup with upstream/downstream
depth, and circular-dependency/orphan-reference warnings — also for free,
also with no backend.

What's different here:
- **An interactive graph is the primary interface**, not a secondary export —
  you explore by clicking through the model rather than looking up one
  object at a time.
- **Louvain clustering for both DAX dependency and visual co-usage**, with a
  toggle between them — neither existing tool clusters or suggests display-
  folder groupings.
- Broader browser support (drag-and-drop / folder input, not limited to
  browsers with the File System Access API).

## Running it

```bash
npm install
npm run dev       # local dev server
npm run build     # static build to dist/
npm run preview   # serve the production build locally
npm run typecheck # full TypeScript check (vite build alone does not type-check)
```

To deploy: `npm run build` and publish the contents of `dist/` to GitHub
Pages (or any static host). `vite.config.ts` already uses a relative base
path so it works from a project subpath like `username.github.io/repo-name/`.

## How to load your own model

Export your report as a **PBIP project** from Power BI Desktop (File → Save
As → choose the Power BI Project file format), then either drag the project
folder onto the page or use the folder picker. Nothing leaves your browser —
parsing happens entirely client-side.

## Known limitations

- **Calculation groups aren't semantically parsed.** Tables using
  `calculationGroup` / `calculationItem` (dynamic time-intelligence patterns
  driven by `SELECTEDMEASURE()`) are recognized as tables but their
  calculation items aren't turned into graph nodes — their references are
  resolved at runtime, not statically, so a naive static analysis would be
  misleading rather than just incomplete.
- **Only the legacy single-file `report.json` format is parsed.** Newer PBIP
  exports may use the split-file PBIR report format
  (`definition/pages/*/visuals/*/visual.json`); the loader detects this and
  warns, but doesn't yet parse it.
- **`Table.Field` query refs are split on the first dot**, which is correct
  for every case observed in testing but could misattribute a field whose
  name itself contains a literal period.
- **DAX comment-stripping is a light heuristic** (strips from `--` to end of
  line) and doesn't respect string literals — a `--` inside a quoted DAX
  string could be mis-stripped. Edge case, not expected to matter in
  practice.

## Architecture

```
src/
  parser/       TMDL tokenizer, table/measure/column parser, DAX reference
                extractor, relationships.tmdl parser, legacy report.json parser
  graph/        graph builder, reachability/blast-radius/cycle detection,
                rule-based findings, hand-rolled Louvain clustering
  loaders/      browser file/folder input -> parser input
  ui/           canvas rendering, force simulation, pan/zoom/drag, panel/legend
  analyze.ts    orchestration — parse once, re-cluster cheaply on toggle
scripts/        Node test harnesses run against Microsoft's public Contoso
                sample PBIP project (not shipped in the deployed app; used
                only to validate the parser during development)
```
