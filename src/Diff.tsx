import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import json from "highlight.js/lib/languages/json";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { ChevronDown, ChevronRight, MessageSquare, Plus } from "lucide-react";
import {
  type CSSProperties,
  memo,
  type ReactNode,
  useMemo,
  useState,
} from "react";
import {
  type Location,
  type Note,
  type Row,
  replacementRanges,
  splitRows,
} from "./model";

for (const [name, lang] of Object.entries({
  typescript,
  json,
  css,
  python,
  rust,
  xml,
  bash,
  go,
  sql,
  yaml,
  cpp,
  java,
})) {
  hljs.registerLanguage(name, lang);
}
hljs.registerAliases(["js", "jsx", "mjs", "cjs"], {
  languageName: "typescript",
});

type Replacement = ReturnType<typeof replacementRanges>;

// Keep only text and syntax classes from the highlighter. React escapes the
// source text, including HTML in the patch. Count decoded characters for marks.
function highlightedCode(html: string, start: number, end: number) {
  const template = document.createElement("template");
  template.innerHTML = html;
  let offset = 0;
  function render(node: ChildNode): ReactNode {
    const key = offset;
    if (node instanceof Element) {
      return (
        <span key={key} className={node.className}>
          {Array.from(node.childNodes, render)}
        </span>
      );
    }
    const text = node.textContent ?? "";
    const from = Math.max(0, start - offset);
    const to = Math.min(text.length, end - offset);
    offset += text.length;
    if (to <= from) return text;
    return (
      <span key={key}>
        {text.slice(0, from)}
        <mark>{text.slice(from, to)}</mark>
        {text.slice(to)}
      </span>
    );
  }
  return Array.from(template.content.childNodes, render);
}

export const Code = memo(function Code({
  code,
  lang,
  change,
  max = 1500,
}: {
  code: string;
  lang: string;
  change?: Replacement;
  max?: number;
}) {
  const start = change?.start ?? 0;
  const end = change ? code.length - change.tail : 0;
  if (!hljs.getLanguage(lang) || code.length > max) {
    return (
      <code>
        {end > start ? (
          <>
            {code.slice(0, start)}
            <mark>{code.slice(start, end)}</mark>
            {code.slice(end)}
          </>
        ) : (
          code
        )}
      </code>
    );
  }
  const html = hljs.highlight(code, {
    language: lang,
    ignoreIllegals: true,
  }).value;
  return <code>{highlightedCode(html, start, end)}</code>;
});

type Props = {
  rows: Row[];
  path: string;
  split: boolean;
  wrap: boolean;
  notes: Note[];
  comment: (loc: Location | Note) => void;
};

export function Diff({ rows, path, split, wrap, notes, comment }: Props) {
  const [limit, setLimit] = useState(400);
  const [folds, setFolds] = useState<Row[]>([]);
  const lang = (path.split(".").pop() ?? "").toLowerCase();
  const { pairs, changes } = useMemo(() => {
    const visible = rows.slice(0, limit);
    const aligned = splitRows(visible);
    const changes = new Map<Row, Replacement>();
    for (const [before, after] of aligned) {
      if (before?.kind !== "del" || after?.kind !== "add") continue;
      const range = replacementRanges(before.code, after.code);
      if (range) {
        changes.set(before, range);
        changes.set(after, range);
      }
    }
    return {
      pairs: split ? aligned : visible.map((row): [Row] => [row]),
      changes,
    };
  }, [rows, split, limit]);

  function cell(row?: Row, left = false) {
    if (!row) return <div className="line blank" />;
    if (row.kind === "info") return <div className="line info">{row.code}</div>;
    const side = (split && left) || row.next === undefined ? "old" : "new";
    const line = side === "old" ? row.old : row.next;
    const note =
      notes.find((n) => n.side === side && n.line === line) ??
      (!split && row.kind === "context"
        ? notes.find((n) => n.side === "old" && n.line === row.old)
        : undefined);
    const add = () =>
      comment(note ?? { line, side, snippet: row.code.trim().slice(0, 300) });
    const label =
      (note ? "Edit comment on " : "Comment on ") +
      ((note?.side ?? side) === "old" ? "old " : "") +
      "line " +
      (note?.line ?? line);
    return (
      <div className={`line ${row.kind}`} data-line={side + line}>
        <button
          type="button"
          className={`gutter${note ? " noted" : ""}`}
          onClick={add}
          title={note?.text || label}
          aria-label={label}
        >
          <span className="marker">
            {note ? (
              <MessageSquare size={13} fill="currentColor" />
            ) : (
              <Plus size={14} />
            )}
          </span>
          {(!split || left) && <span>{row.old}</span>}
          {(!split || !left) && <span>{row.next}</span>}
        </button>
        <span className="sign">
          {row.kind === "add" ? "+" : row.kind === "del" ? "−" : ""}
        </span>
        <Code code={row.code} lang={lang} change={changes.get(row)} />
      </div>
    );
  }

  const digits = pairs
    .reduce(
      (max, [a, b]) => Math.max(max, a?.old ?? 0, a?.next ?? 0, b?.next ?? 0),
      0,
    )
    .toString().length;
  let folded = false;
  return (
    <div
      style={{ "--digits": `${digits + 1}ch` } as CSSProperties}
      className={`patch${split ? " split" : ""}${wrap ? " wrap" : ""}`}
    >
      {pairs.map(([row, right]) => {
        if (row?.kind === "hunk") {
          folded = folds.includes(row);
          const headerEnd = row.code.indexOf("@@", 2) + 2;
          return (
            <button
              type="button"
              key={row.patchLine}
              className="hunk"
              aria-expanded={!folded}
              title="Toggle this hunk"
              onClick={() =>
                setFolds(
                  folds.includes(row)
                    ? folds.filter((f) => f !== row)
                    : [...folds, row],
                )
              }
            >
              <span>
                {folded ? (
                  <ChevronRight size={15} />
                ) : (
                  <ChevronDown size={15} />
                )}
              </span>
              <code>
                <span>{row.code.slice(0, headerEnd)}</span>
                {row.code.slice(headerEnd)}
              </code>
            </button>
          );
        }
        if (folded) return null;
        return (
          <div className="diff-row" key={row?.patchLine ?? right?.patchLine}>
            {cell(row, true)}
            {split && cell(right)}
          </div>
        );
      })}
      {limit < rows.length && (
        <button
          type="button"
          className="btn my-4 ml-6"
          onClick={() => setLimit(limit + 400)}
        >
          Show more lines ({rows.length - limit} remaining)
        </button>
      )}
    </div>
  );
}
