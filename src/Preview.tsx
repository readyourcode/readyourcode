import { invoke } from "@tauri-apps/api/core";
import { ImageOff } from "lucide-react";
import {
  type ComponentProps,
  createContext,
  type MouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import remarkGfm from "remark-gfm";
import { Code } from "./Diff";
import {
  formatBytes,
  mimeType,
  type PreviewKind,
  patchText,
  resolveAsset,
  type Side,
  sides,
} from "./media";
import type { Change, Repo } from "./model";

type Source = { repo: Repo; file: Change };

async function readFile(
  { repo, file }: Source,
  side: Side,
  asset?: string,
): Promise<Blob> {
  const type = mimeType(asset ?? file.path);
  // Sample changes carry their patch instead of a repository on disk.
  if (file.patch !== undefined) {
    if (asset) throw new Error("Open a local folder to load this image.");
    return new Blob([patchText(file.patch, side)], { type });
  }
  const bytes = await invoke<ArrayBuffer>("read_file", {
    repo: repo.path,
    path: file.path,
    stage: file.stage,
    side,
    asset,
  });
  return new Blob([bytes], { type });
}

function useBlob(source: Source, side: Side, asset?: string) {
  const [state, setState] = useState<{
    blob?: Blob;
    url?: string;
    error?: string;
  }>({});
  const { repo, file } = source;
  useEffect(() => {
    let alive = true;
    let url: string | undefined;
    setState({});
    readFile({ repo, file }, side, asset).then(
      (blob) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        setState({ blob, url });
      },
      (error) => alive && setState({ error: String(error) }),
    );
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [repo, file, side, asset]);
  return state;
}

const label = (side: Side) => (side === "old" ? "Before" : "After");

function Versions({
  available,
  side,
  choose,
}: {
  available: Side[];
  side: Side;
  choose: (side: Side) => void;
}) {
  if (available.length < 2) return null;
  return (
    <fieldset className="modes versions flex" aria-label="Version">
      {available.map((s) => (
        <button
          key={s}
          type="button"
          className={`icon-btn${s === side ? " active" : ""}`}
          aria-pressed={s === side}
          onClick={() => choose(s)}
        >
          {label(s)}
        </button>
      ))}
    </fieldset>
  );
}

/* Markdown */

const Context = createContext<{ source: Source; side: Side } | null>(null);

function LocalImage({
  asset,
  ...props
}: ComponentProps<"img"> & { asset: string }) {
  const context = useContext(Context);
  if (!context) throw new Error("Markdown image outside a preview");
  const { url, error } = useBlob(context.source, context.side, asset);
  if (error) return <Missing text={props.alt || asset} reason={error} />;
  return url ? <img {...props} src={url} alt={props.alt ?? ""} /> : null;
}

function Missing({ text, reason }: { text: string; reason: string }) {
  return (
    <span className="md-missing" title={reason}>
      <ImageOff size={14} />
      {text}
    </span>
  );
}

const components: Components = {
  img({ node: _, src, ...props }) {
    if (typeof src !== "string") return null;
    if (/^data:image\//i.test(src)) return <img {...props} src={src} alt="" />;
    // Remote images stay unloaded so previews never contact other servers.
    if (/^(https?:)?\/\//i.test(src))
      return (
        <Missing
          text={props.alt || "Remote image"}
          reason={`Remote images are not loaded: ${src}`}
        />
      );
    return <ImageResolver src={src} {...props} />;
  },
  a({ node: _, href, children, title }) {
    function follow(e: MouseEvent) {
      // Never navigate the app window away from the review.
      e.preventDefault();
      if (!href?.startsWith("#")) return;
      const id = decodeURIComponent(href.slice(1));
      (
        document.getElementById(`user-content-${id}`) ??
        document.getElementById(id)
      )?.scrollIntoView({ block: "start" });
    }
    return (
      <a href={href} title={title ?? href} onClick={follow}>
        {children}
      </a>
    );
  },
  code({ node: _, className, children }) {
    const lang = /language-([\w+-]+)/.exec(className ?? "")?.[1];
    if (!lang) return <code className={className}>{children}</code>;
    return (
      <Code
        code={String(children).replace(/\n$/, "")}
        lang={lang.toLowerCase()}
        max={50_000}
      />
    );
  },
};

function ImageResolver({ src, ...props }: ComponentProps<"img">) {
  const context = useContext(Context);
  const asset =
    context && typeof src === "string"
      ? resolveAsset(context.source.file.path, src)
      : undefined;
  if (!asset)
    return (
      <Missing
        text={props.alt || String(src)}
        reason="Only images inside the repository can be shown."
      />
    );
  return <LocalImage asset={asset} {...props} />;
}

export function MarkdownPreview({ repo, file }: Source) {
  const available = sides(file);
  const [side, setSide] = useState<Side>(available.at(-1) ?? "new");
  const [text, setText] = useState<{ value?: string; error?: string }>({});
  useEffect(() => {
    let alive = true;
    setText({});
    readFile({ repo, file }, side)
      .then((blob) => blob.text())
      .then(
        (value) => alive && setText({ value }),
        (error) => alive && setText({ error: String(error) }),
      );
    return () => {
      alive = false;
    };
  }, [repo, file, side]);
  return (
    <div className="rendered">
      <Versions available={available} side={side} choose={setSide} />
      {text.error ? (
        <p className="media-error">{text.error}</p>
      ) : text.value === undefined ? (
        <output className="muted">Rendering…</output>
      ) : (
        <article className="markdown">
          <Context value={{ source: { repo, file }, side }}>
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeRaw, rehypeSanitize]}
              components={components}
            >
              {text.value}
            </Markdown>
          </Context>
        </article>
      )}
    </div>
  );
}

/* Images, video and audio */

function duration(seconds: number) {
  if (!Number.isFinite(seconds)) return "";
  const s = Math.round(seconds);
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  const [h, m, sec] = parts;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

function MediaPanel({
  source,
  side,
  kind,
  compare,
}: {
  source: Source;
  side: Side;
  kind: PreviewKind;
  compare: boolean;
}) {
  const { url, blob, error } = useBlob(source, side);
  const [details, setDetails] = useState("");
  const [failed, setFailed] = useState(false);
  const [actual, setActual] = useState(false);
  const path =
    side === "old" ? (source.file.oldPath ?? source.file.path) : undefined;
  let body: ReactNode;
  if (error || failed)
    body = (
      <p className="media-error">
        {error ?? "This format cannot be played in this window."}
      </p>
    );
  else if (!url) body = <output className="muted">Loading…</output>;
  else if (kind === "video")
    body = (
      // biome-ignore lint/a11y/useMediaCaption: reviewed files have no caption tracks.
      <video
        src={url}
        controls
        preload="metadata"
        onError={() => setFailed(true)}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          setDetails(
            `${v.videoWidth}×${v.videoHeight} · ${duration(v.duration)}`,
          );
        }}
      />
    );
  else if (kind === "audio")
    body = (
      // biome-ignore lint/a11y/useMediaCaption: reviewed files have no caption tracks.
      <audio
        src={url}
        controls
        preload="metadata"
        onError={() => setFailed(true)}
        onLoadedMetadata={(e) => setDetails(duration(e.currentTarget.duration))}
      />
    );
  else
    body = (
      <button
        type="button"
        className={`media-image${actual ? " actual" : ""}`}
        title={actual ? "Fit to window" : "Show actual size"}
        onClick={() => setActual(!actual)}
      >
        <img
          src={url}
          alt={`${label(side)} version of ${source.file.path}`}
          onError={() => setFailed(true)}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth)
              setDetails(`${img.naturalWidth}×${img.naturalHeight}`);
          }}
        />
      </button>
    );
  return (
    <figure className={`media-panel ${side}`}>
      <figcaption className="flex items-center">
        <strong className={side === "old" ? "negative" : "positive"}>
          {compare ? label(side) : side === "old" ? "Deleted" : "Added"}
        </strong>
        {path && path !== source.file.path && (
          <span className="truncate">{path}</span>
        )}
        <span className="ml-auto tabular-nums">
          {[details, blob && formatBytes(blob.size)]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </figcaption>
      <div className={`media-stage ${kind}`}>{body}</div>
    </figure>
  );
}

export function MediaPreview({
  repo,
  file,
  kind,
}: Source & { kind: PreviewKind }) {
  const available = sides(file);
  return (
    <div className={`media${available.length > 1 ? " compare" : ""}`}>
      {available.map((side) => (
        <MediaPanel
          key={side}
          source={{ repo, file }}
          side={side}
          kind={kind}
          compare={available.length > 1}
        />
      ))}
    </div>
  );
}
