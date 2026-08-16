import { RawPbipInput } from "../analyze";

function readAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export interface LoadResult {
  input: RawPbipInput;
  tableCount: number;
  reportCount: number;
  warnings: string[];
}

// Accepts the FileList from a <input webkitdirectory> picker or a
// drag-and-drop DataTransfer — both expose relative paths via
// `webkitRelativePath`, which is all we need to find the right files
// without any server round-trip.
export async function loadPbipFromFiles(files: FileList | File[]): Promise<LoadResult> {
  const fileArray = Array.from(files);
  const warnings: string[] = [];

  const tableFiles: string[] = [];
  let relationshipsFile: string | undefined;
  const reportJsonFiles: unknown[] = [];

  for (const file of fileArray) {
    const relPath = (file as any).webkitRelativePath || file.name;
    const normalized = relPath.replace(/\\/g, "/");

    if (normalized.includes("/definition/tables/") && normalized.endsWith(".tmdl")) {
      tableFiles.push(await readAsText(file));
      continue;
    }
    if (normalized.endsWith("/definition/relationships.tmdl")) {
      relationshipsFile = await readAsText(file);
      continue;
    }
    if (/(^|\/)report\.json$/.test(normalized)) {
      try {
        const text = (await readAsText(file)).replace(/^\uFEFF/, "");
        reportJsonFiles.push(JSON.parse(text));
      } catch {
        warnings.push(`Couldn't parse ${normalized} as JSON — skipped.`);
      }
      continue;
    }
    // PBIR (split-file report format): definition/pages/*/visuals/*/visual.json
    // isn't parsed yet — flag it so the gap is visible rather than silent.
    if (normalized.includes("/definition/pages/") && normalized.endsWith("visual.json")) {
      warnings.push(
        "This report uses the newer split-file report format (PBIR), which isn't parsed yet — visual usage won't include it."
      );
    }
  }

  if (tableFiles.length === 0) {
    warnings.push("No .tmdl table files found under a definition/tables folder — is this a PBIP project folder?");
  }

  return {
    input: { tableFiles, relationshipsFile, reportJsonFiles },
    tableCount: tableFiles.length,
    reportCount: reportJsonFiles.length,
    warnings,
  };
}
