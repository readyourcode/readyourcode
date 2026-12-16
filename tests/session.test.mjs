import assert from "node:assert/strict";
import { test } from "node:test";
import { changeId, promptFor } from "../src/model.ts";
import {
  checkNotes,
  fingerprint,
  readSession,
  restoreMarks,
  saveSession,
  sessionKey,
} from "../src/session.ts";

const staged = { path: "app.ts", stage: "Staged" };
const unstaged = { ...staged, stage: "Unstaged" };
const repo = { path: "/project", branch: "main", files: [staged, unstaged] };
const patch = "@@ -3 +7 @@\n-before()\n+after()";

test("sessions restore matching patches by path and stage after reordering without saving source", async (t) => {
  const storage = new Map();
  globalThis.localStorage = {
    getItem: (key) => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
  };
  t.after(() => {
    delete globalThis.localStorage;
  });
  const hash = await fingerprint(patch);
  const selected = changeId(repo.path, unstaged);
  saveSession(
    repo,
    new Map([
      [staged, hash],
      [unstaged, hash],
    ]),
    selected,
  );
  assert.ok(!storage.get(sessionKey(repo)).includes("after()"));
  assert.equal(readSession({ ...repo, branch: "other" }), undefined);
  assert.equal(readSession({ ...repo, path: "/other" }), undefined);
  const saved = readSession(repo);
  assert.equal(saved.selected, selected);
  const reopened = { ...repo, files: [{ ...unstaged }, { ...staged }] };
  const restored = await restoreMarks(reopened, saved.marks, async (_, i) => ({
    hash: await fingerprint(i ? patch : `${patch}\n+edit`),
  }));
  assert.deepEqual([...restored.reviewed.keys()], [reopened.files[1]]);
  assert.equal(restored.changed, 1);
  const unavailable = await restoreMarks(repo, saved.marks, async () => ({
    error: "missing",
  }));
  assert.equal(unavailable.reviewed.size, 0);
  saveSession(repo, new Map());
  assert.deepEqual(readSession(repo).marks, {});
  storage.set(sessionKey(repo), "{");
  assert.equal(readSession(repo), undefined);
});

test("line checks respect side, line and excerpt, even when other lines change", () => {
  const original = {
    ...unstaged,
    repo: repo.path,
    text: "Check",
    line: 3,
    side: "old",
    snippet: "before()",
  };
  const added = { ...original, line: 7, side: "new", snippet: "after()" };
  const preview = { patch: `${patch}\n+more()`, hash: "changed" };
  const result = checkNotes(
    [
      original,
      added,
      { ...original, side: "new" },
      { ...added, line: 8 },
      { ...added, snippet: "other()" },
    ],
    preview,
  );
  assert.ok(result.slice(0, 2).every((note) => !note.warning));
  assert.ok(
    result.slice(2).every((note) => note.warning.startsWith("Outdated")),
  );
  assert.match(promptFor(result), /Outdated/);
  assert.equal(checkNotes([result[2]], undefined)[0].snippet, original.snippet);
});

test("file comments distinguish edits, missing diffs and unverifiable history", () => {
  const note = { ...staged, hash: "first" };
  const check = (preview) => checkNotes([note], preview)[0].warning;
  assert.equal(check({ hash: "first", patch }), undefined);
  assert.match(check({ hash: "second", patch }), /Outdated/);
  assert.match(check(undefined), /Outdated/);
  assert.match(check({ error: "unreadable" }), /Unverified/);
  assert.match(
    checkNotes([staged], { patch, hash: "new" })[0].warning,
    /Unverified/,
  );
});
