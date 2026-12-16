import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type Change,
  changeId,
  type Note,
  type Repo,
  reviewPosition,
  type Workspace,
} from "./model";
import { readRecentFolders, rememberFolder } from "./recentFolders";
import { sample } from "./sample";
import {
  checkNotes,
  fingerprint,
  type Preview,
  readSession,
  restoreMarks,
  saveSession,
  sessionKey,
} from "./session";

export function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? "null") ?? fallback;
    } catch {
      return fallback;
    }
  });
  useEffect(() => {
    localStorage.setItem(key, JSON.stringify(value));
  }, [key, value]);
  return [value, setValue] as const;
}

const previews = new Map<Change, Promise<Preview>>();
function request(repo: Repo, index: number) {
  const file = repo.files[index];
  const cached = previews.get(file);
  if (cached) return cached;
  const oldest = previews.keys().next().value;
  if (previews.size >= 12 && oldest) previews.delete(oldest);
  const preview: Promise<Preview> = (
    file.patch !== undefined
      ? Promise.resolve(file.patch)
      : invoke<string>("read_diff", {
          repo: repo.path,
          path: file.path,
          stage: file.stage,
        })
  )
    .then(async (patch) => ({ patch, hash: await fingerprint(patch) }))
    .catch((error) => ({ error: String(error) }));
  previews.set(file, preview);
  return preview;
}

function savedIndex(repo: Repo) {
  const id = readSession(repo)?.selected;
  return Math.max(
    0,
    repo.files.findIndex((f) => changeId(repo.path, f) === id),
  );
}

export function useCheckedNotes(workspace: Workspace, notes: Note[]) {
  const visible = useMemo(
    () => notes.filter((n) => workspace.repos.some((r) => r.path === n.repo)),
    [workspace, notes],
  );
  const [result, setResult] = useState<{ source: Note[]; checked: Note[] }>();
  useEffect(() => {
    let stopped = false;
    async function verify() {
      const groups = new Map<string, Note[]>();
      for (const note of visible) {
        const id = changeId(note.repo, note);
        const group = groups.get(id) ?? [];
        group.push(note);
        groups.set(id, group);
      }
      const checked = new Map<string, Note>();
      for (const [id, group] of groups) {
        const repo = workspace.repos.find((r) => r.path === group[0].repo);
        if (!repo) continue;
        const i = repo.files.findIndex((f) => changeId(repo.path, f) === id);
        const preview = i < 0 ? undefined : await request(repo, i);
        if (stopped) return;
        for (const note of checkNotes(group, preview))
          checked.set(note.id, note);
      }
      setResult({
        source: visible,
        checked: visible.map(
          (n) =>
            checked.get(n.id) ?? {
              ...n,
              warning: "Unverified · Missing repository",
            },
        ),
      });
    }
    void verify();
    return () => {
      stopped = true;
    };
  }, [visible, workspace]);
  return result?.source === visible
    ? result.checked
    : visible.map((n) => ({ ...n, warning: "Unverified · Checking diff" }));
}

export function useReview() {
  const [summary, setSummary] = useState("");
  const [storageError, setStorageError] = useState(false);
  const [workspace, setWorkspace] = useState<Workspace>({
    root: "",
    warnings: [],
    repos: [],
  });
  const [repo, setRepo] = useState<Repo>();
  const [index, setIndex] = useState(0);
  const [reviewed, setReviewed] = useState<Map<Change, string>>(new Map());
  const [loaded, setLoaded] = useState<{ file: Change; preview: Preview }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [browserHelp, setBrowserHelp] = useState(false);
  const [recent, setRecent] = useState(() =>
    isTauri() ? readRecentFolders(localStorage) : [],
  );
  useEffect(() => {
    if (!isTauri()) return;
    localStorage.setItem("recent-folders", JSON.stringify(recent));
    localStorage.removeItem("last-folder");
  }, [recent]);
  const scanning = useRef(false);
  const files = repo?.files ?? [];
  const file = files[index] as Change | undefined;
  const done = useMemo(
    () => files.filter((f) => reviewed.has(f)).length,
    [files, reviewed],
  );
  const preview = loaded?.file === file ? loaded?.preview : undefined;

  useLayoutEffect(() => {
    if (!repo) return;
    try {
      saveSession(repo, reviewed, file && changeId(repo.path, file));
      localStorage.setItem(`active-repo:${workspace.root}`, repo.path);
    } catch {
      setStorageError(true);
    }
  }, [workspace, repo, file, reviewed]);

  useEffect(() => {
    if (!repo || !file) return;
    let alive = true;
    request(repo, index).then((preview) => {
      if (!alive) return;
      setLoaded({ file, preview });
      setReviewed((previous) => {
        if (!previous.has(file) || previous.get(file) === preview.hash)
          return previous;
        const updated = new Map(previous);
        updated.delete(file);
        return updated;
      });
    });
    for (const n of [index + 1, index - 1])
      if (repo.files[n]) void request(repo, n);
    return () => {
      alive = false;
    };
  }, [file, repo, index]);

  function select(next?: Repo, n = next ? savedIndex(next) : 0) {
    setRepo(next);
    setIndex(n);
  }

  function go(n: number) {
    if (n >= 0 && n < files.length && n !== index) select(repo, n);
  }

  function toggleReviewed(advance: boolean) {
    if (!file || !preview?.hash) return;
    const updated = new Map(reviewed);
    if (updated.has(file)) updated.delete(file);
    else {
      updated.set(file, preview.hash);
      if (advance) {
        const next = files.findIndex((f, i) => i > index && !updated.has(f));
        go(next === -1 ? files.findIndex((f) => !updated.has(f)) : next);
      }
    }
    setReviewed(updated);
  }

  const latest = useRef({ workspace, repo, file, reviewed });
  const pending = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    latest.current = { workspace, repo, file, reviewed };
  }, [workspace, repo, file, reviewed]);

  async function scan(
    root: string,
    { refresh = false, background = false } = {},
  ) {
    if (scanning.current) {
      if (!background) pending.current = () => void scan(root, { refresh });
      return;
    }
    scanning.current = true;
    if (!background) setBusy(true);
    try {
      const data =
        root === sample.root
          ? sample
          : await invoke<Workspace>("scan_folder", { root });
      let lastRepo: string | null = null;
      try {
        lastRepo = localStorage.getItem(`active-repo:${data.root}`);
      } catch {
        setStorageError(true);
      }
      // Navigation and review actions remain available while Git is running.
      // Reconcile against the latest selection before swapping in the new snapshot.
      for (;;) {
        const current = latest.current;
        const sameRoot = data.root === current.workspace.root && !!current.repo;
        const previousRepo = sameRoot
          ? current.repo
          : data.repos.find((r) => r.path === lastRepo);
        const { selected, position: liveIndex } = reviewPosition(
          data,
          previousRepo,
          current.file,
        );
        const continuing =
          sameRoot &&
          selected &&
          current.repo &&
          sessionKey(selected) === sessionKey(current.repo);
        const position =
          continuing || !selected ? liveIndex : savedIndex(selected);
        const active = selected?.files[position];
        const ready =
          selected && active ? await request(selected, position) : undefined;
        const nextReviewed = new Map<Change, string>();
        const sessions = data.repos.map((r) => readSession(r));
        let summary = "";
        for (const [i, r] of data.repos.entries()) {
          const saved = sessions[i];
          const previous =
            sameRoot &&
            current.workspace.repos.find(
              (old) => sessionKey(old) === sessionKey(r),
            );
          const marks = previous
            ? Object.fromEntries(
                previous.files.flatMap((f) => {
                  const hash = current.reviewed.get(f);
                  return hash ? [[changeId(r.path, f), hash]] : [];
                }),
              )
            : (saved?.marks ?? {});
          const result = await restoreMarks(r, marks, request);
          for (const [f, hash] of result.reviewed) nextReviewed.set(f, hash);
          if (!continuing && selected === r && saved && r.files.length) {
            summary =
              `${result.reviewed.size} of ${r.files.length} reviewed` +
              (result.changed
                ? ` · ${result.changed} changed or unavailable`
                : "");
          }
        }
        if (current !== latest.current) continue;
        try {
          for (const [i, r] of data.repos.entries()) {
            if (r !== selected && sessions[i])
              saveSession(r, nextReviewed, sessions[i]?.selected);
          }
        } catch {
          setStorageError(true);
        }
        if (!continuing) setSummary(summary);
        setLoaded(
          active && ready ? { file: active, preview: ready } : undefined,
        );
        setWorkspace(data);
        select(selected, position);
        setReviewed(nextReviewed);
        break;
      }
      if (!background && data.warnings.length)
        setNotice(data.warnings.join("\n"));
      if (!refresh && !data.preview)
        setRecent((paths) => rememberFolder(paths, data.root));
    } catch (e) {
      if (!background) setNotice(String(e));
    } finally {
      scanning.current = false;
      if (!background) setBusy(false);
      const next = pending.current;
      pending.current = null;
      next?.();
    }
  }

  const scanFromEffect = useEffectEvent(scan);
  useEffect(() => {
    if (!isTauri() || !workspace.root || workspace.preview) return;
    const root = workspace.root;
    let stopped = false;
    let timer: number;
    let fallback: number | undefined;
    let unsubscribe: (() => void) | undefined;
    function refresh() {
      if (stopped || latest.current.workspace.root !== root) return;
      clearTimeout(timer);
      if (scanning.current) {
        timer = window.setTimeout(refresh, 100);
        return;
      }
      void scanFromEffect(root, { refresh: true, background: true });
    }
    async function watch() {
      try {
        const off = await listen<string>("workspace-changed", ({ payload }) => {
          if (payload === root) refresh();
        });
        if (stopped) return off();
        unsubscribe = off;
        await invoke("watch_folder");
        refresh(); // Catch edits made between discovery and watcher registration.
      } catch {
        if (!stopped) fallback = window.setInterval(refresh, 2000);
      }
    }
    void watch();
    window.addEventListener("focus", refresh);
    return () => {
      stopped = true;
      unsubscribe?.();
      clearTimeout(timer);
      clearInterval(fallback);
      window.removeEventListener("focus", refresh);
    };
  }, [workspace.root, workspace.preview]);

  const initialRecent = useRef(recent[0]);
  useEffect(() => {
    if (!isTauri()) return;
    void invoke<string | null>("initial_folder")
      .then((arg) => {
        const path = arg || initialRecent.current;
        if (path && path !== sample.root) void scanFromEffect(path);
      })
      .catch((error) => setNotice(String(error)));
  }, []);

  async function choose() {
    if (!isTauri()) {
      setBrowserHelp(true);
      return;
    }
    try {
      const root = await open({
        directory: true,
        multiple: false,
        title: "Open folder to review",
      });
      if (root) await scan(root);
    } catch (error) {
      setNotice(String(error));
    }
  }

  return {
    workspace,
    repo,
    files,
    file,
    index,
    preview,
    done,
    reviewed,
    select,
    go,
    toggleReviewed,
    summary,
    storageError,
    startFresh() {
      try {
        if (repo) localStorage.removeItem(`scroll:${sessionKey(repo)}`);
      } catch {
        setStorageError(true);
      }
      const updated = new Map(reviewed);
      for (const f of files) updated.delete(f);
      setReviewed(updated);
      setIndex(0);
    },
    busy,
    notice,
    setNotice,
    browserHelp,
    setBrowserHelp,
    recent,
    setRecent,
    choose,
    openSample: () => scan(sample.root),
    scan,
  };
}
