import {
  BookMarked,
  Braces,
  Check,
  ChevronDown,
  FileCode2,
  FileSliders,
  FileText,
  Folder,
  Hash,
  Plus,
  X,
} from "lucide-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from "react";
import { filename, type Repo, type Workspace } from "./model";

export function IconButton({
  label,
  onClick,
  children,
  active,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  active?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`icon-btn${active ? " active" : ""}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}

export function FileIcon({ path }: { path: string }) {
  const ext = (path.split(".").pop() ?? "").toLowerCase();
  if (ext === "tsx" || ext === "jsx")
    return (
      <svg
        width="20"
        height="20"
        viewBox="-12 -12 24 24"
        className="shrink-0"
        fill="none"
        stroke="var(--icon-react)"
        strokeWidth="1.3"
        aria-hidden="true"
      >
        {[0, 60, 120].map((deg) => (
          <ellipse key={deg} rx="11" ry="4.1" transform={`rotate(${deg})`} />
        ))}
        <circle fill="var(--icon-react)" r="1.5" />
      </svg>
    );
  if (ext === "ts" || ext === "js")
    return (
      <span aria-hidden className={`file-type ${ext}`}>
        {ext.toUpperCase()}
      </span>
    );
  if (ext === "md" || ext === "mdx")
    return <FileText size={16} className="muted" />;
  if (ext === "yaml" || ext === "yml" || ext === "toml")
    return <FileSliders size={16} className="muted" />;
  if (ext === "css")
    return <Hash color="var(--icon-css)" size={19} strokeWidth={2.5} />;
  if (ext === "json")
    return <Braces color="var(--icon-json)" size={18} strokeWidth={2.4} />;
  return <FileCode2 size={18} color="var(--icon-file)" />;
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    dialog.querySelector("textarea")?.focus();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => {
        if (e.target === ref.current) close();
      }}
      aria-label={title}
    >
      <div className="modal-inside">
        <div className="flex items-center justify-between mb-5">
          <h2>{title}</h2>
          <IconButton label="Close" onClick={close}>
            <X />
          </IconButton>
        </div>
        {children}
      </div>
    </dialog>
  );
}

export function Project({
  workspace,
  repo,
  select,
  open,
  recent,
  setRecent,
  reopen,
  busy,
}: {
  workspace: Workspace;
  repo?: Repo;
  select: (repo: Repo) => void;
  open: () => void;
  recent: string[];
  setRecent: (paths: string[]) => void;
  reopen: (path: string) => void;
  busy: boolean;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const closeMenu = useCallback(() => {
    const menu = details.current;
    if (!menu) return;
    menu.open = false;
    menu.querySelector("summary")?.focus();
  }, []);
  useEffect(() => {
    function hide(e: Event) {
      const d = details.current;
      if (d && !d.contains(e.target as Node)) d.open = false;
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape" && details.current?.open) {
        e.stopImmediatePropagation();
        closeMenu();
      }
    };
    window.addEventListener("pointerdown", hide);
    window.addEventListener("focusin", hide);
    window.addEventListener("keydown", handleEscape);
    return () => {
      window.removeEventListener("pointerdown", hide);
      window.removeEventListener("focusin", hide);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [closeMenu]);
  return (
    <details ref={details} className="relative project">
      <summary
        className="flex items-center"
        title={repo?.path ?? workspace.root}
      >
        <BookMarked size={16} />
        <strong className="truncate">
          {filename(repo?.path ?? workspace.root) || "No folder open"}
        </strong>
        {workspace.preview && <span className="sample">Sample</span>}
        <ChevronDown size={14} className="muted" />
      </summary>
      <div className="popover">
        <div className="label px-2.5 py-2 truncate" title={workspace.root}>
          {workspace.root || "No folder open"}
        </div>
        {workspace.repos.map((item) => (
          <button
            type="button"
            key={item.path}
            title={item.path}
            aria-current={repo === item ? "true" : undefined}
            onClick={() => {
              closeMenu();
              select(item);
            }}
          >
            <span className="flex-1 truncate text-left">
              {item.path === workspace.root
                ? filename(item.path)
                : item.path.slice(
                    workspace.preview ? 0 : workspace.root.length + 1,
                  )}
            </span>
            <span className="muted">{item.files.length}</span>
            {repo === item && <Check size={15} />}
          </button>
        ))}
        {recent.length > 0 && (
          <section aria-label="Recent folders" className="recent-folders">
            <div className="label flex items-center justify-between pl-2.5">
              Open Recent
              <button
                type="button"
                disabled={busy}
                onClick={() => setRecent([])}
              >
                Clear history
              </button>
            </div>
            {recent.map((path) => (
              <div className="flex items-center" key={path}>
                <button
                  type="button"
                  className="flex-1 min-w-0"
                  title={path}
                  disabled={busy}
                  aria-current={workspace.root === path ? "true" : undefined}
                  onClick={() => {
                    closeMenu();
                    reopen(path);
                  }}
                >
                  <Folder size={16} />
                  <span className="flex-1 min-w-0 text-left">
                    <span className="block truncate">
                      {filename(path) || path}
                    </span>
                    <span className="block truncate label">{path}</span>
                  </span>
                  {workspace.root === path && <Check size={15} />}
                </button>
                <IconButton
                  label={`Remove ${path} from recent folders`}
                  disabled={busy}
                  onClick={() =>
                    setRecent(recent.filter((item) => item !== path))
                  }
                >
                  <X />
                </IconButton>
              </div>
            ))}
          </section>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            closeMenu();
            open();
          }}
        >
          <Plus size={16} />
          Open folder
        </button>
      </div>
    </details>
  );
}
