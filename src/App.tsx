import { useLocation, useNavigate } from "@tanstack/react-router";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Code2,
  Columns2,
  Copy,
  Eye,
  FileCheck2,
  FolderGit2,
  FolderOpen,
  GitBranch,
  Keyboard,
  Maximize,
  MessageSquarePlus,
  MessagesSquare,
  Minimize,
  PanelLeft,
  RefreshCw,
  Rows2,
  Settings,
  WrapText,
} from "lucide-react";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Diff } from "./Diff";
import { Files, statuses } from "./Files";
import { hasSource, previewKind } from "./media";
import {
  changeId,
  directory,
  filename,
  type Location,
  type Note,
  parsePatch,
  promptFor,
} from "./model";
import { Comments, Composer } from "./ReviewDialogs";
import { sessionKey } from "./session";
import { FileIcon, IconButton, Modal, Project } from "./ui";
import { useCheckedNotes, useReview, useStored } from "./useReview";

const shortcuts = [
  ["Previous / next file", "← →"],
  ["Scroll through code", "↑ ↓"],
  ["Mark reviewed", "R"],
  ["Add comment", "C"],
  ["Copy file prompt", "P"],
  ["Code / rendered view", "V"],
  ["Focus mode", "F"],
  ["Toggle sidebar", "B"],
  ["Filter files", "/"],
  ["Open folder", "⌘ O"],
  ["Refresh changes", "⌘ R"],
  ["Keyboard shortcuts", "?"],
  ["Close dialog / exit focus", "Esc"],
];
// The Markdown renderer is large, so load it only when a preview opens.
const MarkdownPreview = lazy(() =>
  import("./Preview").then((m) => ({ default: m.MarkdownPreview })),
);
const MediaPreview = lazy(() =>
  import("./Preview").then((m) => ({ default: m.MediaPreview })),
);
const narrow = window.matchMedia("(max-width: 760px)");

export default function App() {
  const review = useReview();
  const {
    workspace,
    repo,
    files,
    file,
    index,
    preview,
    reviewed,
    done,
    go,
    toggleReviewed,
    choose,
    busy,
    notice,
    setNotice,
  } = review;
  const route = useLocation({ select: (loc) => loc.pathname });
  const navigate = useNavigate();
  const page = (to: "/" | "/comments" | "/settings" | "/shortcuts") =>
    void navigate({ to, replace: true });
  const [sidebar, setSidebar] = useState(() => !narrow.matches);
  const [focus, setFocus] = useState(false);
  const focusFilter = useRef(false);
  const [notes, setNotes] = useStored<Note[]>("comments", []);
  const [draft, setDraft] = useState<Note>();
  const [settings, configure] = useStored("settings", {
    size: 14,
    wrap: true,
    advance: true,
    split: false,
    rendered: true,
  });
  const [theme, setTheme] = useStored<"dark" | "light">("theme", "dark");
  const [codeTheme, setCodeTheme] = useStored("code-theme", "auto");
  const palette = codeTheme === "auto" ? theme : codeTheme;
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        getComputedStyle(root).getPropertyValue("--canvas").trim(),
      );
    if (isTauri()) void getCurrentWindow().setTheme(theme).catch(console.error);
  }, [theme]);
  const [toast, setToast] = useState("");
  const [reviewBurst, setReviewBurst] = useState(0);
  const [manual, setManual] = useState("");
  const timer = useRef<number>(0);
  const scroller = useRef<HTMLElement>(null);
  const actions = useRef<HTMLElement>(null);
  const id = file && repo && changeId(repo.path, file);
  const workspaceNotes = useCheckedNotes(workspace, notes);
  const warnings = workspaceNotes.filter((n) => n.warning).length;
  const draftNotes = useMemo(() => (draft ? [draft] : []), [draft]);
  const [checkedDraft] = useCheckedNotes(workspace, draftNotes);
  const scrollKey = repo && `scroll:${sessionKey(repo)}`;
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node || !scrollKey || !preview?.hash || busy) return;
    try {
      const saved = JSON.parse(localStorage.getItem(scrollKey) ?? "null");
      node.scrollTop =
        saved?.id === id && saved.hash === preview.hash ? saved.top : 0;
    } catch {
      node.scrollTop = 0;
    }
    const remember = () => {
      try {
        localStorage.setItem(
          scrollKey,
          JSON.stringify({ id, hash: preview?.hash, top: node.scrollTop }),
        );
      } catch {
        /* Keep scrolling even if storage is full. */
      }
    };
    node.addEventListener("scroll", remember);
    return () => node.removeEventListener("scroll", remember);
  }, [scrollKey, id, preview?.hash, busy]);
  const showSummary = useEffectEvent(notify);
  useEffect(() => {
    if (review.summary) showSummary(review.summary);
  }, [review.summary]);
  const fileNotes = workspaceNotes.filter((n) => changeId(n.repo, n) === id);
  const { rows, plus, minus, info } = useMemo(
    () => parsePatch(preview?.patch ?? ""),
    [preview?.patch],
  );
  const isDone = !!file && reviewed.has(file);
  const kind = file && previewKind(file.path);
  const switchable = hasSource(kind);
  // Older saved settings have no `rendered` key: show the rendering by default.
  const rendered = !!kind && (!switchable || settings.rendered !== false);
  const showSource = (source: boolean) =>
    configure({ ...settings, rendered: !source });
  const isOpen = sidebar && !focus;
  const hasDialog = !!(
    draft ||
    notice ||
    manual ||
    review.browserHelp ||
    route !== "/"
  );
  const remaining = files.length - done;
  useEffect(() => {
    const resize = () => setSidebar(!narrow.matches);
    narrow.addEventListener("change", resize);
    return () => narrow.removeEventListener("change", resize);
  }, []);
  useEffect(() => {
    if (isOpen && focusFilter.current) {
      document.getElementById("file-filter")?.focus();
      focusFilter.current = false;
    }
  }, [isOpen]);
  useEffect(() => {
    if (!file) setFocus(false);
  }, [file]);

  function notify(message: string) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = window.setTimeout(() => setToast(""), 2000);
  }
  async function copy(text: string, message = "Prompt copied") {
    try {
      if (isTauri())
        await invoke("plugin:clipboard-manager|write_text", { text });
      else await navigator.clipboard.writeText(text);
      notify(message);
    } catch {
      setManual(text);
    }
  }
  function makeNote(loc: Location = {}): Note {
    if (!file || !repo) throw new Error("Select a change before commenting");
    return {
      id: crypto.getRandomValues(new Uint32Array(4)).join("-"),
      repo: repo.path,
      path: file.path,
      stage: file.stage,
      text: "",
      hash: preview?.hash,
      ...loc,
    };
  }
  function copyFile() {
    if (file) void copy(promptFor(fileNotes.length ? fileNotes : [makeNote()]));
  }
  function save(note: Note) {
    if (!note.text.trim()) return;
    note = { ...note, warning: undefined };
    setNotes(
      notes.some((n) => n.id === note.id)
        ? notes.map((n) => (n.id === note.id ? note : n))
        : [...notes, note],
    );
    setDraft(undefined);
    notify("Comment saved");
  }
  function refresh() {
    if (!workspace.root) return;
    if (workspace.preview) {
      notify("Sample changes are up to date");
      return;
    }
    void review.scan(workspace.root, { refresh: true });
  }
  function reviewFile() {
    if (!file || !preview || preview.error) return;
    toggleReviewed(settings.advance);
    if (!isDone) {
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setReviewBurst((burst) => burst + 1);
      }
      if (remaining === 1) notify("All changes reviewed");
    } else {
      setReviewBurst(0);
    }
  }
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (
        hasDialog ||
        busy ||
        e.altKey ||
        document.querySelector("details[open]")
      )
        return;
      const key = e.key.toLowerCase();
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey) {
        if (key === "o") {
          e.preventDefault();
          void choose();
        }
        if (key === "r") {
          e.preventDefault();
          refresh();
        }
        return;
      }
      if (isOpen && narrow.matches && !["escape", "b", "/", "?"].includes(key))
        return;
      if (key === "arrowleft" || key === "arrowright") {
        e.preventDefault();
        go(index + (key === "arrowright" ? 1 : -1));
        return;
      }
      if (key === "arrowup" || key === "arrowdown") {
        e.preventDefault();
        scroller.current?.scrollBy(
          0,
          (key === "arrowup" ? -1 : 1) * settings.size * 3,
        );
        return;
      }
      if (e.repeat) return;
      if (key === "c" && file && preview) setDraft(makeNote());
      if (key === "p") copyFile();
      if (key === "r") reviewFile();
      if (key === "f" && file) setFocus(!focus);
      if (key === "v" && switchable) showSource(rendered);
      if (key === "escape") {
        setFocus(false);
        if (narrow.matches) setSidebar(false);
      }
      if (key === "/") {
        e.preventDefault();
        if (isOpen) document.getElementById("file-filter")?.focus();
        else {
          focusFilter.current = true;
          setFocus(false);
          setSidebar(true);
        }
      }
      if (key === "b") {
        setFocus(false);
        setSidebar(!isOpen);
      }
      if (key === "?") page("/shortcuts");
    }
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });

  return (
    <div
      className={`shell${isOpen ? " sidebar-open" : ""}${focus ? " focused" : ""}`}
    >
      {!focus && (
        <header className="topbar flex items-center">
          <IconButton
            label="Toggle sidebar (B)"
            active={isOpen}
            onClick={() => setSidebar(!sidebar)}
          >
            <PanelLeft />
          </IconButton>
          <Project
            workspace={workspace}
            repo={repo}
            select={review.select}
            open={choose}
            recent={review.recent}
            setRecent={review.setRecent}
            reopen={review.scan}
            busy={busy}
          />
          {repo && (
            <div className="branch flex items-center" title={repo.branch}>
              <GitBranch size={15} />
              <span className="truncate">{repo.branch}</span>
            </div>
          )}
          <div className="tools ml-auto flex items-center">
            <button
              type="button"
              className="open-btn btn quiet"
              onClick={choose}
              disabled={busy}
              title="Open folder (⌘O)"
              aria-label="Open folder"
            >
              <FolderOpen />
              <span>Open folder</span>
            </button>
            <button
              type="button"
              className="btn quiet comments-btn"
              title={
                warnings ? `${warnings} comments need verification` : "Comments"
              }
              aria-label={
                `Comments (${workspaceNotes.length})` +
                (warnings ? `, ${warnings} need verification` : "")
              }
              onClick={() => page("/comments")}
            >
              <MessagesSquare />
              <span>Comments</span>
              {workspaceNotes.length > 0 && (
                <span className="badge">
                  {workspaceNotes.length}
                  {warnings ? " !" : ""}
                </span>
              )}
            </button>
            <span className="separator" />
            <IconButton
              label="Keyboard shortcuts (?)"
              onClick={() => page("/shortcuts")}
            >
              <Keyboard />
            </IconButton>
            <IconButton label="Settings" onClick={() => page("/settings")}>
              <Settings />
            </IconButton>
          </div>
        </header>
      )}
      <div className="flex min-h-0 flex-1">
        {isOpen && (
          <Files
            key={repo?.path}
            repo={repo}
            notes={workspaceNotes}
            index={index}
            done={done}
            busy={busy}
            reviewed={reviewed}
            refresh={workspace.root ? refresh : undefined}
            select={(i) => {
              go(i);
              if (narrow.matches) setSidebar(false);
            }}
          />
        )}
        <main className="flex-1 min-w-0 relative overflow-hidden">
          {busy ? (
            <output className="empty">
              <RefreshCw className="animate-spin" />
              Looking for Git changes…
            </output>
          ) : !file || !repo ? (
            <div className="empty">
              {repo ? <FileCheck2 /> : <FolderGit2 />}
              <h2>
                {repo
                  ? "Working tree clean"
                  : workspace.root
                    ? "No Git repositories found"
                    : "Open a folder to review changes"}
              </h2>
              <p>
                {repo
                  ? `No uncommitted changes in ${filename(repo.path)}.`
                  : "Choose a repository or a folder containing repositories."}
              </p>
              <div className="flex gap-3">
                {workspace.root ? (
                  <button type="button" className="btn" onClick={refresh}>
                    <RefreshCw />
                    Refresh
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn"
                    onClick={review.openSample}
                  >
                    Try sample
                  </button>
                )}
                <button type="button" className="btn primary" onClick={choose}>
                  <FolderOpen />
                  Open folder
                </button>
              </div>
            </div>
          ) : (
            <section className="reader">
              <div className="reader-head flex items-center">
                <FileIcon path={file.path} />
                <div className="crumb" title={file.path}>
                  {directory(file.path) && (
                    <span className="parents truncate">
                      {directory(file.path)
                        .split("/")
                        .map((part, i, parts) => (
                          <span key={parts.slice(0, i + 1).join("/")}>
                            {part}
                            <ChevronRight size={13} />
                          </span>
                        ))}
                    </span>
                  )}
                  <strong className="truncate">{filename(file.path)}</strong>
                </div>
                <IconButton
                  label="Copy file path"
                  onClick={() => copy(file.path, "Path copied")}
                >
                  <Copy />
                </IconButton>
                {preview && !preview.error && !(rendered && !switchable) && (
                  <div className="stats flex items-center tabular-nums">
                    <span className="positive">+{plus}</span>
                    <span className="negative">−{minus}</span>
                  </div>
                )}
                {switchable && (
                  <fieldset
                    className="modes ml-auto flex items-center"
                    aria-label="View (V)"
                  >
                    <IconButton
                      label="Show code changes (V)"
                      active={!rendered}
                      onClick={() => showSource(true)}
                    >
                      <Code2 />
                      <span>Code</span>
                    </IconButton>
                    <IconButton
                      label="Show rendered file (V)"
                      active={rendered}
                      onClick={() => showSource(false)}
                    >
                      <Eye />
                      <span>{kind === "markdown" ? "Preview" : "Image"}</span>
                    </IconButton>
                  </fieldset>
                )}
                {!rendered && (
                  <>
                    {switchable && <span className="separator" />}
                    <fieldset
                      className={`modes flex items-center${switchable ? "" : " ml-auto"}`}
                      aria-label="Diff layout"
                    >
                      <IconButton
                        label="Unified diff"
                        active={!settings.split}
                        onClick={() => configure({ ...settings, split: false })}
                      >
                        <Rows2 />
                        <span>Unified</span>
                      </IconButton>
                      <IconButton
                        label="Split diff"
                        active={settings.split}
                        onClick={() => configure({ ...settings, split: true })}
                      >
                        <Columns2 />
                        <span>Split</span>
                      </IconButton>
                    </fieldset>
                    <span className="separator" />
                    <IconButton
                      label="Wrap long lines"
                      active={settings.wrap}
                      onClick={() =>
                        configure({ ...settings, wrap: !settings.wrap })
                      }
                    >
                      <WrapText />
                    </IconButton>
                  </>
                )}
                {rendered && !switchable && <span className="ml-auto" />}
                <IconButton
                  label={focus ? "Exit focus mode (F)" : "Focus mode (F)"}
                  onClick={() => setFocus(!focus)}
                >
                  {focus ? <Minimize /> : <Maximize />}
                </IconButton>
              </div>
              <section
                key={id}
                ref={scroller}
                className="code-scroll"
                data-code={palette}
                style={{ fontSize: settings.size }}
                // biome-ignore lint/a11y/noNoninteractiveTabindex: the scrollable diff needs keyboard focus for Page Up and Page Down.
                tabIndex={0}
                aria-label={rendered ? "Rendered file" : "Git diff"}
              >
                <button
                  type="button"
                  className="skip-lines"
                  onClick={() => actions.current?.focus()}
                >
                  Skip to review actions
                </button>
                {file.oldPath && (
                  <div className="rename">Renamed from {file.oldPath}</div>
                )}
                {!preview ? (
                  <output className="empty">Reading diff…</output>
                ) : rendered && kind ? (
                  <Suspense
                    fallback={<output className="empty">Rendering…</output>}
                  >
                    {kind === "markdown" ? (
                      <MarkdownPreview
                        key={preview.hash}
                        repo={repo}
                        file={file}
                      />
                    ) : (
                      <MediaPreview
                        key={preview.hash}
                        repo={repo}
                        file={file}
                        kind={kind}
                      />
                    )}
                  </Suspense>
                ) : rows.length ? (
                  <Diff
                    rows={rows}
                    path={file.path}
                    split={settings.split}
                    wrap={settings.wrap}
                    notes={fileNotes.filter((n) => !n.warning)}
                    comment={(loc) =>
                      setDraft("id" in loc ? loc : makeNote(loc))
                    }
                  />
                ) : (
                  <div className="empty">
                    <FileCheck2 />
                    <p className="whitespace-pre-wrap">
                      {preview.error ||
                        info ||
                        "No patch available. Refresh to check for new changes."}
                    </p>
                  </div>
                )}
              </section>
              {isDone && <div className="review-glow" aria-hidden="true" />}
              <footer
                ref={actions}
                tabIndex={-1}
                className="actions flex items-center"
              >
                <nav
                  className="navigation flex items-center"
                  aria-label="File navigation"
                >
                  <IconButton
                    label="Previous file (←)"
                    disabled={index === 0}
                    onClick={() => go(index - 1)}
                  >
                    <ArrowLeft />
                  </IconButton>
                  <div
                    className="counter tabular-nums"
                    aria-live="polite"
                    aria-atomic="true"
                  >
                    <span className="sr-only">
                      {file.path}, {file.stage}, file{" "}
                    </span>
                    <strong>{index + 1}</strong> of {files.length}
                  </div>
                  <IconButton
                    label="Next file (→)"
                    disabled={index === files.length - 1}
                    onClick={() => go(index + 1)}
                  >
                    <ArrowRight />
                  </IconButton>
                </nav>
                <div className="stage-label flex items-center">
                  <span className="separator" />
                  <span className={`status ${file.status}`}>
                    {statuses[file.status] ?? file.status}
                  </span>
                  <span>{file.stage}</span>
                </div>
                <button
                  type="button"
                  className="btn quiet ml-auto"
                  disabled={!preview}
                  title="Add comment (C)"
                  aria-label="Add comment"
                  onClick={() => setDraft(makeNote())}
                >
                  <MessageSquarePlus />
                  <span>Add comment</span> <kbd>C</kbd>
                </button>
                <button
                  type="button"
                  className="btn copy-prompt"
                  onClick={copyFile}
                  aria-label="Copy prompt"
                  title="Copy a prompt for this file (P)"
                >
                  <Copy />
                  <span>
                    Copy prompt
                    {fileNotes.length > 0 && ` (${fileNotes.length})`}
                  </span>
                  <kbd>P</kbd>
                </button>
                <button
                  type="button"
                  className={`btn ${isDone ? "complete" : "primary"}`}
                  disabled={!preview || !!preview.error}
                  onClick={reviewFile}
                  title={isDone ? "Mark unreviewed (R)" : "Mark reviewed (R)"}
                  aria-pressed={isDone}
                >
                  <Check />
                  {isDone ? "Reviewed" : "Mark reviewed"} <kbd>R</kbd>
                  {reviewBurst > 0 && (
                    <span
                      key={reviewBurst}
                      className="review-sparkles"
                      aria-hidden="true"
                    >
                      <i />
                      <i />
                      <i />
                      <i />
                      <i />
                      <i onAnimationEnd={() => setReviewBurst(0)} />
                    </span>
                  )}
                </button>
              </footer>
            </section>
          )}
        </main>
      </div>
      {route === "/comments" && (
        <Comments
          items={workspaceNotes}
          edit={setDraft}
          remove={(note) => setNotes(notes.filter((n) => n.id !== note.id))}
          copy={copy}
          close={() => page("/")}
        />
      )}
      {route === "/shortcuts" && (
        <Modal title="Keyboard shortcuts" close={() => page("/")}>
          {shortcuts.map(([label, key]) => (
            <div key={key} className="option">
              <span>{label}</span>
              <kbd>{key}</kbd>
            </div>
          ))}
        </Modal>
      )}
      {route === "/settings" && (
        <Modal title="Review settings" close={() => page("/")}>
          {repo && (
            <div className="option">
              <div>
                Review progress
                <div className="muted text-xs">
                  {filename(repo.path)} · {done} of {files.length} reviewed
                </div>
              </div>
              <button
                className="btn"
                type="button"
                disabled={!files.length}
                title="Reset review marks and position for this repository. Keep comments."
                onClick={() => {
                  review.startFresh();
                  if (scroller.current) scroller.current.scrollTop = 0;

                  page("/");
                  notify("Review reset · Comments kept");
                }}
              >
                Start fresh
              </button>
            </div>
          )}
          {review.storageError && (
            <p className="note-warning">
              Could not save review progress on this device.
            </p>
          )}
          <label className="option">
            App theme
            <select
              value={theme}
              onChange={(e) =>
                setTheme(e.target.value === "light" ? "light" : "dark")
              }
            >
              <option value="dark">Dark</option>
              <option value="light">Light</option>
            </select>
          </label>
          <label className="option">
            Code theme
            <select
              value={codeTheme}
              onChange={(e) => setCodeTheme(e.target.value)}
            >
              <option value="auto">Match app</option>
              <option value="dark">Classic Dark</option>
              <option value="midnight">Midnight</option>
              <option value="light">Classic Light</option>
              <option value="paper">Paper</option>
            </select>
          </label>
          <pre
            className="theme-preview"
            data-code={palette}
            title="Code preview"
          >
            <code>
              <span className="hljs-keyword">const</span> label ={" "}
              <span className="hljs-string">"Review"</span>
              {";\n"}
              <span className="hljs-title">openFile</span>(label,{" "}
              <span className="hljs-number">42</span>);
            </code>
          </pre>
          <div className="option">
            Code size{" "}
            <div className="flex gap-3 items-center">
              <input
                aria-label="Code size"
                type="range"
                value={settings.size}
                min={11}
                max={20}
                onChange={(e) =>
                  configure({ ...settings, size: +e.target.value })
                }
              />
              {settings.size}px
            </div>
          </div>
          <label className="option">
            Wrap long lines
            <input
              type="checkbox"
              checked={settings.wrap}
              onChange={() => configure({ ...settings, wrap: !settings.wrap })}
            />
          </label>
          <label className="option">
            Advance after marking reviewed
            <input
              type="checkbox"
              checked={settings.advance}
              onChange={() =>
                configure({ ...settings, advance: !settings.advance })
              }
            />
          </label>
        </Modal>
      )}
      {draft && (
        <Composer
          draft={{
            ...draft,
            warning: checkedDraft
              ? checkedDraft.warning
              : "Unverified · Repository unavailable",
          }}
          editing={notes.some((n) => n.id === draft.id)}
          close={() => setDraft(undefined)}
          save={save}
          copy={copy}
        />
      )}
      {notice && (
        <Modal title="Folder scan" close={() => setNotice("")}>
          <p className="whitespace-pre-wrap break-words">{notice}</p>
        </Modal>
      )}
      {review.browserHelp && (
        <Modal
          title="Open a local folder"
          close={() => review.setBrowserHelp(false)}
        >
          <p>
            Launch the desktop app from the project directory to review a local
            Git folder.
          </p>
          <code className="snippet">pnpm tauri dev</code>
          <div className="modal-footer">
            <button
              type="button"
              className="btn"
              onClick={() => copy("pnpm tauri dev", "Command copied")}
            >
              <Copy />
              Copy command
            </button>
          </div>
        </Modal>
      )}
      {manual && (
        <Modal title="Copy to clipboard" close={() => setManual("")}>
          <textarea
            aria-label="Text to copy"
            readOnly
            value={manual}
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
      {toast &&
        createPortal(
          <output className="toast">
            <Check size={16} />
            {toast}
          </output>,
          document.querySelector("dialog[open]:last-of-type") ?? document.body,
        )}
    </div>
  );
}
