import type { Change } from "./model.ts";

export type Side = "old" | "new";
export type PreviewKind = "markdown" | "svg" | "image" | "video" | "audio";

const types: Record<string, [PreviewKind, string]> = {
  md: ["markdown", "text/markdown"],
  markdown: ["markdown", "text/markdown"],
  mdx: ["markdown", "text/markdown"],
  svg: ["svg", "image/svg+xml"],
  png: ["image", "image/png"],
  jpg: ["image", "image/jpeg"],
  jpeg: ["image", "image/jpeg"],
  gif: ["image", "image/gif"],
  webp: ["image", "image/webp"],
  avif: ["image", "image/avif"],
  bmp: ["image", "image/bmp"],
  ico: ["image", "image/x-icon"],
  mp4: ["video", "video/mp4"],
  m4v: ["video", "video/mp4"],
  mov: ["video", "video/quicktime"],
  webm: ["video", "video/webm"],
  ogv: ["video", "video/ogg"],
  mp3: ["audio", "audio/mpeg"],
  wav: ["audio", "audio/wav"],
  ogg: ["audio", "audio/ogg"],
  oga: ["audio", "audio/ogg"],
  m4a: ["audio", "audio/mp4"],
  aac: ["audio", "audio/aac"],
  flac: ["audio", "audio/flac"],
  opus: ["audio", "audio/ogg"],
};

const extension = (path: string) =>
  /\.([^./\\]+)$/.exec(path)?.[1].toLowerCase() ?? "";

export const previewKind = (path: string) => types[extension(path)]?.[0];
export const mimeType = (path: string) =>
  types[extension(path)]?.[1] ?? "application/octet-stream";

/** Markdown and SVG are text: they can show either their diff or a rendering. */
export const hasSource = (kind?: PreviewKind) =>
  kind === "markdown" || kind === "svg";

/** The versions a change has: an addition has no before, a deletion no after. */
export function sides(file: Pick<Change, "status">): Side[] {
  if (file.status === "A") return ["new"];
  if (file.status === "D") return ["old"];
  return ["old", "new"];
}

/**
 * Resolve an image reference in a Markdown file to a repository-relative path.
 * Returns undefined for remote, data and absolute URLs, and for paths that
 * leave the repository.
 */
export function resolveAsset(file: string, src: string) {
  if (!src || /^[a-z][a-z\d+.-]*:|^\/\/|^#/i.test(src)) return;
  let path: string;
  try {
    path = decodeURIComponent(src.split(/[?#]/)[0]);
  } catch {
    return;
  }
  const parts = path.startsWith("/")
    ? []
    : file.split("/").slice(0, -1).filter(Boolean);
  for (const part of path.split("/")) {
    if (part === "..") {
      if (!parts.length) return;
      parts.pop();
    } else if (part && part !== ".") parts.push(part);
  }
  return parts.length ? parts.join("/") : undefined;
}

/**
 * Rebuild one side of a file from a patch. This is exact only when the patch
 * covers the whole file, as it does for the sample's added files.
 */
export function patchText(patch: string, side: Side) {
  const keep = side === "new" ? "+" : "-";
  const lines: string[] = [];
  let hunk = false;
  for (const line of patch.split("\n")) {
    if (line.startsWith("@@")) hunk = true;
    else if (hunk && (line[0] === " " || line[0] === keep))
      lines.push(line.slice(1));
  }
  return lines.join("\n");
}

export function formatBytes(size: number) {
  if (size < 1024) return `${size} B`;
  const units = ["KB", "MB", "GB"];
  let value = size;
  let unit = -1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0)} ${units[unit]}`;
}
