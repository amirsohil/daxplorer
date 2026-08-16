import "./theme.css";
import { select } from "d3-selection";
import { zoom, ZoomTransform } from "d3-zoom";
import { drag } from "d3-drag";
import { ParsedAnalysis, parseAndAnalyze, clusterNodes, toAnalysisResult, RawPbipInput } from "../analyze";
import { AnalysisResult } from "../types";
import { ClusterMode } from "../graph/louvain";
import { getAncestors, getDescendants } from "../graph/reachability";
import { buildScene, Scene, SimNode } from "./graph-scene";
import { render, findNodeAt, Transform } from "./render";
import { clusterHex } from "./colors";
import { loadPbipFromFiles } from "../loaders/browser-loader";
import { getSampleData } from "./sample-data";

// ---------- DOM ----------
const canvas = document.getElementById("graph-canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const dropzone = document.getElementById("dropzone")!;
const topbar = document.getElementById("topbar")!;
const panel = document.getElementById("detail-panel")!;
const panelContent = document.getElementById("panel-content")!;
const legendEl = document.getElementById("legend")!;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const folderInput = document.getElementById("folder-input") as HTMLInputElement;
const clusterModeToggle = document.getElementById("cluster-mode-toggle")!;
const isolateBtn = document.getElementById("isolate-unused-btn")!;

// ---------- State ----------
let parsed: ParsedAnalysis | null = null;
let result: AnalysisResult | null = null;
let scene: Scene | null = null;
let clusterMode: ClusterMode = "dependency";
let transform: Transform = { x: 0, y: 0, k: 1 };
let selectedId: string | null = null;
let hoveredId: string | null = null;
let highlightSet: Set<string> | null = null;
let searchMatches: Set<string> | null = null;
let isolateUnused = false;

function dpr() {
  return Math.min(window.devicePixelRatio || 1, 2);
}

function resizeCanvas() {
  const ratio = dpr();
  canvas.width = window.innerWidth * ratio;
  canvas.height = window.innerHeight * ratio;
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  draw();
}

function draw() {
  if (!scene) return;
  render(ctx, window.innerWidth, window.innerHeight, transform, scene.nodes, scene.links, {
    selectedId,
    hoveredId,
    highlightSet,
    searchMatches,
    isolateUnused,
  });
}

// ---------- Loading ----------
async function loadInput(input: RawPbipInput) {
  parsed = parseAndAnalyze(input);
  const clusters = clusterNodes(parsed, clusterMode);
  result = toAnalysisResult(parsed, clusters);
  scene = buildScene(result, clusterMode, window.innerWidth, window.innerHeight);
  scene.sim.on("tick", draw);
  selectedId = null;
  highlightSet = null;
  closePanel();
  renderLegend();
  dropzone.classList.add("hidden");
  topbar.classList.remove("hidden");
}

function reclusterAndRebuildScene() {
  if (!parsed || !result) return;
  const clusters = clusterNodes(parsed, clusterMode);
  result = toAnalysisResult(parsed, clusters);
  scene = buildScene(result, clusterMode, window.innerWidth, window.innerHeight);
  scene.sim.on("tick", draw);
  selectedId = null;
  highlightSet = null;
  closePanel();
  renderLegend();
}

// ---------- Legend ----------
function renderLegend() {
  if (!result || !scene) {
    legendEl.innerHTML = "";
    return;
  }
  const counts = new Map<number, number>();
  for (const n of scene.nodes) {
    if (n.status === "unused") continue;
    counts.set(n.cluster, (counts.get(n.cluster) ?? 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 7);

  const unusedCount = scene.nodes.filter((n) => n.status === "unused").length;

  let html = `<div class="legend-title">${clusterMode === "dependency" ? "Dependency clusters" : "Co-usage clusters"}</div>`;
  for (const [cluster, count] of top) {
    html += `<div class="legend-row" data-cluster="${cluster}">
      <span class="legend-swatch" style="background:${clusterHex(cluster)}"></span>
      <span>Cluster ${cluster}</span>
      <span class="legend-count">${count}</span>
    </div>`;
  }
  html += `<div class="legend-row" data-cluster="unused" style="margin-top:6px;border-top:1px solid var(--border);padding-top:8px;">
    <span class="legend-swatch" style="background:transparent;border:1.4px dashed #565f73"></span>
    <span>Unused</span>
    <span class="legend-count">${unusedCount}</span>
  </div>`;
  legendEl.innerHTML = html;
}

// ---------- Panel ----------
function closePanel() {
  panel.classList.remove("open");
}

function severityColor(sev: string) {
  return sev === "error" ? "var(--sev-error)" : sev === "warning" ? "var(--sev-warning)" : "var(--sev-info)";
}

function openPanelFor(node: SimNode) {
  if (!result) return;
  selectedId = node.id;

  const ancestors = getAncestors(node.id, result.edges); // what depends on this — blast radius
  const descendants = getDescendants(node.id, result.edges); // what this depends on
  highlightSet = new Set([node.id, ...ancestors, ...descendants]);

  const m = node.node;
  const findings = result.findings.filter((f) => f.nodeId === node.id);
  const visuals = result.visualsByField.get(node.id) ?? [];

  let html = `<div class="panel-kind">${m.kind}${node.status === "unused" ? " · unused" : node.status === "structural" ? " · structural" : ""}</div>`;
  html += `<div class="panel-name">${escapeHtml(m.name)}</div>`;
  html += `<div class="panel-table">${escapeHtml(m.table)}${m.formatString ? ` · ${escapeHtml(m.formatString)}` : ""}</div>`;

  if (m.description) {
    html += `<div class="panel-section"><div class="empty-hint">${escapeHtml(m.description)}</div></div>`;
  }

  if (m.expression) {
    html += `<div class="panel-section"><div class="panel-section-title">DAX</div><div class="panel-dax">${escapeHtml(
      m.expression
    )}</div></div>`;
  }

  html += `<div class="panel-section">
    <div class="panel-stat-row"><span>Depends on</span><strong>${descendants.size}</strong></div>
    <div class="panel-stat-row"><span>Impacts if changed</span><strong>${ancestors.size}</strong></div>
    <div class="panel-stat-row"><span>Shown on visuals</span><strong>${visuals.length}</strong></div>
  </div>`;

  if (visuals.length) {
    html += `<div class="panel-section"><div class="panel-section-title">Visuals</div>`;
    for (const v of visuals.slice(0, 12)) {
      html += `<span class="visual-chip">${escapeHtml(v.page)} · ${escapeHtml(v.visualType)}</span>`;
    }
    html += `</div>`;
  }

  if (findings.length) {
    html += `<div class="panel-section"><div class="panel-section-title">Findings</div>`;
    for (const f of findings) {
      html += `<div class="finding">
        <span class="finding-dot" style="background:${severityColor(f.severity)}"></span>
        <div><div class="finding-title">${escapeHtml(f.title)}</div><div class="finding-detail">${escapeHtml(
        f.detail
      )}</div></div>
      </div>`;
    }
    html += `</div>`;
  }

  panelContent.innerHTML = html;
  panel.classList.add("open");
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

// ---------- Pan / zoom / drag ----------
const zoomBehavior = zoom<HTMLCanvasElement, unknown>()
  .scaleExtent([0.15, 6])
  .filter((event) => {
    if (event.type === "wheel") return true; // wheel-zoom always allowed
    if (event.button != null && event.button !== 0) return false; // left button / touch only
    if (!scene) return true;
    const rect = canvas.getBoundingClientRect();
    const clientX = event.touches ? event.touches[0].clientX : event.clientX;
    const clientY = event.touches ? event.touches[0].clientY : event.clientY;
    const node = findNodeAt(scene.nodes, clientX - rect.left, clientY - rect.top, transform);
    return !node; // a node under the cursor means drag should handle this gesture, not pan
  })
  .on("zoom", (event) => {
    const t: ZoomTransform = event.transform;
    transform = { x: t.x, y: t.y, k: t.k };
    draw();
  });

select(canvas).call(zoomBehavior);

let dragTarget: SimNode | null = null;
const dragBehavior = drag<HTMLCanvasElement, unknown, SimNode | null>()
  .clickDistance(4)
  .subject((event) => {
    if (!scene) return null;
    const [x, y] = pointFromEvent(event);
    return findNodeAt(scene.nodes, x, y, transform);
  })
  .on("start", (event) => {
    if (!event.subject || !scene) return;
    dragTarget = event.subject;
    scene.sim.alphaTarget(0.25).restart();
    dragTarget!.fx = dragTarget!.x;
    dragTarget!.fy = dragTarget!.y;
    canvas.classList.add("dragging");
  })
  .on("drag", (event) => {
    if (!dragTarget || !scene) return;
    const [x, y] = pointFromEvent(event);
    const sx = (x - transform.x) / transform.k;
    const sy = (y - transform.y) / transform.k;
    dragTarget.fx = sx;
    dragTarget.fy = sy;
  })
  .on("end", () => {
    if (!dragTarget || !scene) return;
    scene.sim.alphaTarget(0);
    dragTarget.fx = null;
    dragTarget.fy = null;
    dragTarget = null;
    canvas.classList.remove("dragging");
  });

select(canvas).call(dragBehavior as any);

function pointFromEvent(event: any): [number, number] {
  const rect = canvas.getBoundingClientRect();
  const src = event.sourceEvent ?? event;
  return [src.clientX - rect.left, src.clientY - rect.top];
}

canvas.addEventListener("click", (e) => {
  if (!scene) return;
  const rect = canvas.getBoundingClientRect();
  const node = findNodeAt(scene.nodes, e.clientX - rect.left, e.clientY - rect.top, transform);
  if (node) {
    openPanelFor(node);
  } else {
    selectedId = null;
    highlightSet = null;
    closePanel();
  }
  draw();
});

canvas.addEventListener("mousemove", (e) => {
  if (!scene || dragTarget) return;
  const rect = canvas.getBoundingClientRect();
  const node = findNodeAt(scene.nodes, e.clientX - rect.left, e.clientY - rect.top, transform);
  const id = node?.id ?? null;
  if (id !== hoveredId) {
    hoveredId = id;
    canvas.style.cursor = node ? "pointer" : "grab";
    draw();
  }
});

// ---------- Search ----------
searchInput.addEventListener("input", () => {
  const q = searchInput.value.trim().toLowerCase();
  if (!q || !scene) {
    searchMatches = null;
    draw();
    return;
  }
  searchMatches = new Set(scene.nodes.filter((n) => n.node.name.toLowerCase().includes(q)).map((n) => n.id));
  draw();
});

searchInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !scene || !searchMatches || searchMatches.size === 0) return;
  const first = scene.nodes.find((n) => searchMatches!.has(n.id));
  if (first) openPanelFor(first);
  draw();
});

// ---------- Controls ----------
document.getElementById("panel-close")!.addEventListener("click", () => {
  selectedId = null;
  highlightSet = null;
  closePanel();
  draw();
});

clusterModeToggle.addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest("button");
  if (!btn) return;
  const mode = btn.dataset.mode as ClusterMode;
  if (!mode || mode === clusterMode) return;
  clusterMode = mode;
  for (const b of clusterModeToggle.querySelectorAll("button")) b.classList.toggle("active", b === btn);
  reclusterAndRebuildScene();
});

isolateBtn.addEventListener("click", () => {
  isolateUnused = !isolateUnused;
  isolateBtn.classList.toggle("primary", isolateUnused);
  draw();
});

legendEl.addEventListener("click", (e) => {
  const row = (e.target as HTMLElement).closest(".legend-row") as HTMLElement | null;
  if (!row || !scene) return;
  const clusterAttr = row.dataset.cluster;
  if (clusterAttr === "unused") {
    isolateUnused = !isolateUnused;
    isolateBtn.classList.toggle("primary", isolateUnused);
    draw();
    return;
  }
  const clusterNum = Number(clusterAttr);
  const members = new Set(scene.nodes.filter((n) => n.cluster === clusterNum).map((n) => n.id));
  highlightSet = highlightSet && setsEqual(highlightSet, members) ? null : members;
  selectedId = null;
  closePanel();
  draw();
});

function setsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) return false;
  for (const v of a) if (!b.has(v)) return false;
  return true;
}

async function handleFiles(files: FileList | File[]) {
  const { input, tableCount, warnings } = await loadPbipFromFiles(files);
  if (tableCount === 0) {
    alert(warnings[0] ?? "No PBIP model found in that folder.");
    return;
  }
  await loadInput(input);
  if (warnings.length) console.warn(warnings.join("\n"));
}

folderInput.addEventListener("change", () => {
  if (folderInput.files && folderInput.files.length) handleFiles(folderInput.files);
});

for (const id of ["load-btn", "dropzone-load-btn"]) {
  document.getElementById(id)!.addEventListener("click", () => folderInput.click());
}

document.getElementById("dropzone-sample-btn")!.addEventListener("click", () => {
  loadInput(getSampleData());
});

// drag-and-drop a folder onto the canvas / dropzone
for (const el of [canvas, dropzone]) {
  el.addEventListener("dragover", (e) => e.preventDefault());
  el.addEventListener("drop", async (e) => {
    e.preventDefault();
    const items = e.dataTransfer?.items;
    if (!items) return;
    const files = await filesFromDataTransferItems(items);
    if (files.length) handleFiles(files);
  });
}

async function filesFromDataTransferItems(items: DataTransferItemList): Promise<File[]> {
  const out: File[] = [];
  const entries: any[] = [];
  for (const item of Array.from(items)) {
    const entry = (item as any).webkitGetAsEntry?.();
    if (entry) entries.push(entry);
  }
  async function walk(entry: any, path: string) {
    if (entry.isFile) {
      const file: File = await new Promise((res) => entry.file(res));
      Object.defineProperty(file, "webkitRelativePath", { value: path + entry.name });
      out.push(file);
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const children: any[] = await new Promise((res) => reader.readEntries(res));
      for (const child of children) await walk(child, path + entry.name + "/");
    }
  }
  for (const entry of entries) await walk(entry, "");
  return out;
}

// ---------- Boot ----------
window.addEventListener("resize", resizeCanvas);
resizeCanvas();
