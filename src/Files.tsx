import {
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Folder,
  ListFilter,
  MessageSquare,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import {
  type Change,
  changeId,
  directory,
  filename,
  groupFiles,
  type Note,
  type Repo,
} from "./model";
import { FileIcon, IconButton } from "./ui";

export const statuses: Record<string, string> = {
  M: "Modified",
  A: "Added",
  D: "Deleted",
  T: "Type changed",
  R: "Renamed",
  C: "Copied",
  U: "Conflict",
};

function FolderGroup({
  path,
  activeIndex,
  children,
}: {
  path: string;
  activeIndex?: number;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(true);
  useLayoutEffect(() => {
    if (activeIndex !== undefined) setExpanded(true);
  }, [activeIndex]);

  return (
    <div className="folder-group">
      <button
        type="button"
        className="folder-row"
        aria-expanded={expanded}
        title={path}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <Folder size={15} />
        <span className="truncate">
          <bdi>{path}</bdi>
        </span>
      </button>
      <div hidden={!expanded} className="folder-files">
        {children}
      </div>
    </div>
  );
}

type Props = {
  repo?: Repo;
  index: number;
  done: number;
  reviewed: Map<Change, string>;
  notes: Note[];
  busy: boolean;
  refresh?: () => void;
  select: (index: number) => void;
};

export function Files({
  repo,
  index,
  done,
  reviewed,
  notes,
  busy,
  refresh,
  select,
}: Props) {
  const [filter, setFilter] = useState("");
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const files = repo?.files ?? [];
  const repoPath = repo?.path ?? "";
  const query = filter.trim().toLowerCase();
  const entries = files
    .map((file, i) => ({ file, i }))
    .filter(
      ({ file }) =>
        (!pending || !reviewed.has(file)) &&
        (!query ||
          file.path.toLowerCase().includes(query) ||
          file.stage.toLowerCase().startsWith(query)),
    );

  const paths = new Set<string>();
  const duplicates = new Set<string>();
  for (const file of files) {
    if (paths.has(file.path)) duplicates.add(file.path);
    paths.add(file.path);
  }
  const commented = new Set(notes.map((note) => changeId(note.repo, note)));

  const groups = groupFiles(entries);

  function fileButton(file: Change, i: number, grouped: boolean) {
    const id = changeId(repoPath, file);
    const seen = reviewed.has(file);
    const title = [file.path, file.stage, statuses[file.status] ?? file.status];
    if (seen) title.push("Reviewed");
    if (commented.has(id)) title.push("Has comments");
    return (
      <button
        type="button"
        className="file-entry"
        data-reviewed={seen || undefined}
        key={id}
        ref={i === index ? current : null}
        aria-current={i === index ? "true" : undefined}
        title={title.join(" · ")}
        aria-label={title.join(", ")}
        onClick={() => select(i)}
      >
        <FileIcon path={file.path} />
        <span className="file-label">
          <span className="file-name truncate">{filename(file.path)}</span>
          {duplicates.has(file.path) && (
            <span className="file-stage">{file.stage}</span>
          )}
          {!grouped && directory(file.path) && (
            <span className="file-path truncate">
              <bdi>{directory(file.path)}</bdi>
            </span>
          )}
        </span>
        {commented.has(id) && <MessageSquare size={13} className="accent" />}
        {seen && <Check size={14} className="file-check" aria-hidden="true" />}
        <span className={`status ${file.status}`}>{file.status}</span>
      </button>
    );
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: these layout changes can move the selected button outside the viewport.
  useLayoutEffect(() => {
    // A keyboard jump can reopen a collapsed folder during the same render.
    const frame = requestAnimationFrame(() =>
      current.current?.scrollIntoView({ block: "nearest" }),
    );
    return () => cancelAnimationFrame(frame);
  }, [
    index,
    pending,
    filter,
    repo?.path,
    files[index]?.path,
    files[index]?.stage,
    done,
  ]);

  return (
    <aside className="flex flex-col" aria-label="Review files">
      <div className="section-title flex items-center">
        <h2>Changed files</h2>
        <span className="badge">{entries.length}</span>
        <div className="ml-auto flex">
          <IconButton
            label="Show only unreviewed files"
            active={pending}
            onClick={() => setPending(!pending)}
          >
            <ListFilter />
          </IconButton>
          <IconButton
            label="Refresh changes (⌘R)"
            disabled={busy || !refresh}
            onClick={() => refresh?.()}
          >
            <RefreshCw className={busy ? "animate-spin" : ""} />
          </IconButton>
        </div>
      </div>
      <div className="search flex items-center">
        <Search size={15} />
        <input
          ref={input}
          id="file-filter"
          value={filter}
          aria-label="Filter files by path or stage"
          placeholder="Filter files…"
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              setFilter("");
              input.current?.blur();
            }
            if (
              e.key === "Enter" &&
              !e.nativeEvent.isComposing &&
              entries.length
            ) {
              select(entries[0].i);
              input.current?.blur();
            }
          }}
        />
        {filter ? (
          <IconButton
            label="Clear filter"
            onClick={() => {
              setFilter("");
              input.current?.focus();
            }}
          >
            <X />
          </IconButton>
        ) : (
          <kbd>/</kbd>
        )}
      </div>
      <nav
        className="files min-h-0 flex-1 overflow-y-auto"
        aria-label="Changed files"
      >
        {groups.map(({ folder, entries: items }) => {
          const first = items[0];
          if (items.length === 1) return fileButton(first.file, first.i, false);
          return (
            <FolderGroup
              key={changeId(repoPath, first.file) + (query ? "-filtered" : "")}
              path={folder}
              activeIndex={
                items.some(({ i }) => i === index) ? index : undefined
              }
            >
              {items.map(({ file, i }) => fileButton(file, i, true))}
            </FolderGroup>
          );
        })}
        {!entries.length && (
          <div className="no-files">
            {query
              ? "No matching files"
              : pending && files.length
                ? "All files reviewed"
                : "No changes"}
            {(query || pending) && (
              <button
                type="button"
                onClick={() => {
                  setFilter("");
                  setPending(false);
                }}
              >
                Clear filters
              </button>
            )}
          </div>
        )}
      </nav>
      <div className="sidebar-foot">
        <div className="flex justify-between items-center">
          <span className="flex gap-2 items-center">
            <CircleCheck
              size={15}
              className={done && done === files.length ? "positive" : ""}
            />
            Reviewed
          </span>
          <span className="tabular-nums">
            <b>{done}</b> / {files.length}
          </span>
        </div>
        {files.length > 0 && files.length <= 8 ? (
          <div className="segments flex">
            {files.map((file, i) => (
              <button
                type="button"
                key={changeId(repoPath, file)}
                title={`${file.path} · ${file.stage}`}
                aria-label={
                  "Go to " +
                  file.path +
                  ", " +
                  file.stage +
                  (reviewed.has(file) ? ", reviewed" : "")
                }
                className={reviewed.has(file) ? "seen" : ""}
                onClick={() => select(i)}
              />
            ))}
          </div>
        ) : (
          <progress
            aria-label="Files reviewed"
            value={done}
            max={files.length || 1}
          />
        )}
      </div>
    </aside>
  );
}
