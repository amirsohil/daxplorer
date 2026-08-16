import { VisualUsage } from "../types";

// Legacy (pre-PBIR) report.json: each section (page) has visualContainers,
// whose `config` field is itself a JSON *string* containing
// singleVisual.projections — a map of role name -> [{ queryRef: "Table.Field" }].
// We treat any field appearing in any projection role as "used by this visual".

function splitQueryRef(queryRef: string): { table: string; field: string } | null {
  const dot = queryRef.indexOf(".");
  if (dot === -1) return null;
  return { table: queryRef.slice(0, dot), field: queryRef.slice(dot + 1) };
}

export function parseLegacyReportJson(json: unknown): VisualUsage[] {
  const usages: VisualUsage[] = [];
  const report = json as any;
  const sections = Array.isArray(report?.sections) ? report.sections : [];

  for (const section of sections) {
    const page = section?.displayName ?? section?.name ?? "Unknown page";
    const containers = Array.isArray(section?.visualContainers) ? section.visualContainers : [];

    for (const container of containers) {
      if (typeof container?.config !== "string") continue;
      let config: any;
      try {
        config = JSON.parse(container.config);
      } catch {
        continue;
      }
      const single = config?.singleVisual;
      if (!single) continue;
      const visualType = single.visualType ?? "unknown";
      const visualName = config?.name ?? single.visualType ?? "visual";
      const projections = single.projections ?? {};

      const fieldIds: string[] = [];
      for (const role of Object.keys(projections)) {
        const entries = projections[role];
        if (!Array.isArray(entries)) continue;
        for (const entry of entries) {
          const queryRef = entry?.queryRef;
          if (typeof queryRef !== "string") continue;
          const parsed = splitQueryRef(queryRef);
          if (!parsed) continue;
          // We don't know here whether it's a measure or column — the graph
          // builder resolves that by checking both id forms against the
          // parsed model.
          fieldIds.push(`${parsed.table}.${parsed.field}`);
        }
      }

      if (fieldIds.length > 0) {
        usages.push({ page, visualName, visualType, fields: fieldIds });
      }
    }
  }

  return usages;
}
