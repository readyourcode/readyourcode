const limit = 10;

export function readRecentFolders(storage: Pick<Storage, "getItem">): string[] {
  const saved = storage.getItem("recent-folders");
  if (saved === null) {
    const last = storage.getItem("last-folder");
    return last ? [last] : [];
  }
  try {
    const paths = JSON.parse(saved);
    if (Array.isArray(paths)) {
      const valid = paths.filter(
        (path) => typeof path === "string" && path.length > 0,
      );
      return [...new Set(valid)].slice(0, limit);
    }
  } catch {
    // Ignore malformed history so the folder picker remains available.
  }
  return [];
}

export function rememberFolder(paths: string[], root: string) {
  return [root, ...paths.filter((path) => path !== root)].slice(0, limit);
}
