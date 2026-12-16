import { Check, Copy, MessagesSquare, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { filename, locationLabel, type Note, promptFor } from "./model";
import { IconButton, Modal } from "./ui";

type CopyPrompt = (text: string, message?: string) => void;
export function Comments({
  items,
  edit,
  remove,
  copy,
  close,
}: {
  items: Note[];
  edit: (note: Note) => void;
  remove: (note: Note) => void;
  copy: CopyPrompt;
  close: () => void;
}) {
  return (
    <Modal title={`Comments (${items.length})`} close={close}>
      {!items.length ? (
        <div className="blank-notes">
          <MessagesSquare size={30} />
          <h3>No comments yet</h3>
          <p>
            Click a line number to add a comment, or press C to comment on a
            file.
          </p>
        </div>
      ) : (
        <div className="notes">
          {items.map((note) => (
            <div key={note.id} className="note">
              <div className="flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <strong className="block truncate" title={note.path}>
                    {filename(note.path)} · {locationLabel(note)}
                  </strong>
                  <div
                    className="muted truncate text-xs mt-1"
                    title={note.repo}
                  >
                    {filename(note.repo)} · {note.stage}
                  </div>
                </div>
                <IconButton
                  label="Copy comment prompt"
                  onClick={() => copy(promptFor([note]))}
                >
                  <Copy />
                </IconButton>
                <IconButton label="Edit comment" onClick={() => edit(note)}>
                  <Pencil />
                </IconButton>
                <IconButton label="Delete comment" onClick={() => remove(note)}>
                  <Trash2 />
                </IconButton>
              </div>
              {note.warning && <p className="note-warning">{note.warning}</p>}
              {note.snippet && <code className="snippet">{note.snippet}</code>}
              <p className="whitespace-pre-wrap mt-2">{note.text}</p>
            </div>
          ))}
        </div>
      )}
      <div className="modal-footer">
        <button
          type="button"
          className="btn primary"
          disabled={!items.length}
          onClick={() =>
            copy(promptFor(items), "All comments copied as one prompt")
          }
        >
          <Copy />
          Copy all as one prompt
        </button>
      </div>
    </Modal>
  );
}

export function Composer({
  draft,
  editing,
  close,
  save,
  copy,
}: {
  draft: Note;
  editing: boolean;
  close: () => void;
  save: (note: Note) => void;
  copy: CopyPrompt;
}) {
  const [text, setText] = useState(draft.text);
  const current = { ...draft, text };
  return (
    <Modal title={editing ? "Edit comment" : "Add comment"} close={close}>
      <p className="muted break-all">
        {draft.path} · {locationLabel(draft)}
      </p>
      {draft.warning && <p className="note-warning">{draft.warning}</p>}
      {draft.snippet && <code className="snippet">{draft.snippet}</code>}
      <textarea
        value={text}
        placeholder="What should your coding agent look into?"
        aria-label="Comment"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") save(current);
        }}
      />
      <div className="modal-footer">
        <button
          type="button"
          className="btn"
          onClick={() => copy(promptFor([current]))}
        >
          <Copy />
          Copy prompt
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={!text.trim()}
          onClick={() => save(current)}
        >
          <Check />
          Save comment
        </button>
      </div>
    </Modal>
  );
}
