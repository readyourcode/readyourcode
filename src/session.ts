import {
  type Change,
  changeId,
  type Note,
  parsePatch,
  type Repo,
} from "./model.ts";

export async function fingerprint(patch: string) {
  const encoded = new TextEncoder().encode(patch);
  // Some webviews expose no Web Crypto on custom schemes. Keep the diff
  // readable and use a distinct, non-cryptographic fingerprint there.
  if (!crypto.subtle) {
    let a = 2166136261,
      b = 5381;
    for (const byte of encoded) {
      a = Math.imul(a ^ byte, 16777619);
      b = Math.imul(b, 33) ^ byte;
    }
    return `local-${encoded.length}-${a >>> 0}-${b >>> 0}`;
  }
  const bytes = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}

export function sessionKey(repo: Repo) {
  return `review-v1:${JSON.stringify([repo.path, repo.branch])}`;
}

export function readSession(repo: Repo) {
  try {
    const data = JSON.parse(localStorage.getItem(sessionKey(repo)) ?? "null");
    if (
      data &&
      typeof data.marks === "object" &&
      data.marks &&
      !Array.isArray(data.marks)
    ) {
      return data as { selected?: string; marks: Record<string, string> };
    }
  } catch {
    // Ignore damaged or unavailable storage.
  }
}

export function saveSession(
  repo: Repo,
  reviewed: Map<Change, string>,
  selected?: string,
) {
  const marks: Record<string, string> = {};
  for (const file of repo.files) {
    const hash = reviewed.get(file);
    if (hash) marks[changeId(repo.path, file)] = hash;
  }
  const key = sessionKey(repo);
  const value = JSON.stringify({ selected, marks });
  if (localStorage.getItem(key) !== value) localStorage.setItem(key, value);
}

export type Preview =
  | { patch: string; hash: string; error?: never }
  | { error: string; patch?: never; hash?: never };

export async function restoreMarks(
  repo: Repo,
  marks: Record<string, string>,
  read: (repo: Repo, index: number) => Promise<Preview>,
) {
  const reviewed = new Map<Change, string>();
  let changed = 0;
  for (const [i, file] of repo.files.entries()) {
    const hash = marks[changeId(repo.path, file)];
    if (!hash) continue;
    const current = await read(repo, i);
    if (current.hash === hash) reviewed.set(file, hash);
    else changed++;
  }
  return { reviewed, changed };
}

export function checkNotes(notes: Note[], preview?: Preview) {
  const rows =
    preview?.patch && notes.some((n) => n.line)
      ? parsePatch(preview.patch).rows
      : [];
  return notes.map((note) => {
    let warning: string | undefined;
    if (!preview) warning = "Outdated · Change no longer in this diff";
    else if (!preview.hash) warning = "Unverified · Diff unavailable";
    else if (note.line) {
      const matches = rows.some(
        (row) =>
          (note.side === "old" ? row.old : row.next) === note.line &&
          row.code.trim().slice(0, 300) === note.snippet,
      );
      if (!matches) warning = "Outdated · Line changed or moved";
      else if (note.snippet?.length === 300 && note.hash !== preview.hash)
        warning = "Unverified · Only part of the original line was saved";
    } else if (!note.hash)
      warning = "Unverified · No original patch fingerprint";
    else if (note.hash !== preview.hash)
      warning = "Outdated · File diff changed";
    return { ...note, warning };
  });
}
