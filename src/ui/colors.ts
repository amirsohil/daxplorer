const CLUSTER_HEX = [
  "#4c9fe8",
  "#4caf7d",
  "#e8607a",
  "#9b7ede",
  "#e0a339",
  "#45bfc4",
  "#e88c4c",
  "#7ed4e0",
];

export function clusterHex(cluster: number): string {
  return CLUSTER_HEX[cluster % CLUSTER_HEX.length];
}

export function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const ACCENT_HEX = "#f0b429";
export const SEVERITY_HEX: Record<string, string> = {
  error: "#e8607a",
  warning: "#d98c3d",
  info: "#6b9fe8",
};
