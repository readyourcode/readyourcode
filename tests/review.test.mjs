import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeId,
  groupFiles,
  parsePatch,
  promptFor,
  replacementRanges,
  reviewPosition,
  splitRows,
} from "../src/model.ts";

test("line anchors survive multiple hunks and missing trailing newlines", () => {
  const patch = [
    "diff --git a/example b/example",
    "--- a/example",
    "+++ b/example",
    "@@ -4,2 +4,3 @@ function start()",
    " context",
    "-old",
    "+new",
    "+extra",
    "@@ -13 +14 @@",
    "-last",
    "\\ No newline at end of file",
    "+changed",
  ].join("\n");
  const { rows, plus, minus } = parsePatch(patch);
  assert.equal(plus, 3);
  assert.equal(minus, 2);
  assert.deepEqual(
    rows.filter((r) => r.kind === "del").map((r) => r.old),
    [5, 13],
  );
  assert.deepEqual(
    rows.filter((r) => r.kind === "add").map((r) => r.next),
    [5, 6, 14],
  );
  const pairs = splitRows(rows);
  assert.deepEqual(
    pairs[2].map((r) => r.code),
    ["old", "new"],
  );
  assert.equal(pairs[3][0], undefined);
  assert.equal(pairs[3][1].code, "extra");
});

test("non-text patches display Git metadata", () => {
  const patch =
    "diff --git a/pic b/pic\nindex 123..456\nBinary files a/pic and b/pic differ\n";
  assert.equal(parsePatch(patch).info, "Binary files a/pic and b/pic differ");
});

test("file prompts include an editable placeholder and batch prompts keep distinct locations", () => {
  const first = {
    path: "file.rs",
    stage: "Staged",
    repo: "/projects/a",
    text: "",
  };
  assert.match(promptFor([first]), /\[Describe what you want/);
  const second = {
    ...first,
    stage: "Unstaged",
    repo: "/projects/b",
    text: "Check the fallback",
    line: 3,
    side: "old",
    snippet: "old()",
  };
  assert.notEqual(changeId(first.repo, first), changeId(first.repo, second));
  assert.notEqual(changeId(first.repo, first), changeId(second.repo, first));
  const prompt = promptFor([{ ...first, text: "Review the call" }, second]);
  for (const fragment of [
    "Review the call",
    "Check the fallback",
    "/projects/a",
    "/projects/b",
    "L3 (before)",
    "old()",
  ]) {
    assert.ok(prompt.includes(fragment));
  }
});

test("intraline emphasis respects identifiers, insertions, Unicode and shared suffixes", () => {
  function changed(left, right) {
    const { start, tail } = replacementRanges(left, right);
    return [left, right].map((line) => line.slice(start, line.length - tail));
  }
  assert.deepEqual(changed("return userId;", "return userName;"), [
    "userId",
    "userName",
  ]);
  assert.deepEqual(
    changed("  await store.get(id)", "  return await store.get(id)"),
    ["", "return "],
  );
  assert.deepEqual(changed('key("🟦", αβ)', 'key("🟦", αγ)'), ["αβ", "αγ"]);
  assert.deepEqual(changed("a && b < 10", "a && b < 20"), ["10", "20"]);
  assert.equal(replacementRanges("    one()", "    two()"), undefined);
  assert.equal(replacementRanges("same", "same"), undefined);
  assert.equal(
    replacementRanges("old".repeat(600), "new".repeat(600)),
    undefined,
  );
});

test("folder groups preserve navigation order, filtered indices and staging", () => {
  const entries = [
    "A.md",
    "B.md",
    "app/x.ts",
    "app/x.ts",
    "app/y.ts",
    "lib/z.ts",
    "app/new.ts",
  ]
    .map((path, i) => ({
      file: { path, stage: i === 2 ? "Staged" : "Unstaged" },
      i,
    }))
    .filter(({ i }) => i !== 4);
  const groups = groupFiles(entries);
  assert.deepEqual(
    groups.map((g) => g.entries.map((e) => e.i)),
    [[0], [1], [2, 3], [5], [6]],
  );
  assert.equal(groups[2].folder, "app");
  assert.deepEqual(
    groups.flatMap((g) => g.entries),
    entries,
  );
  assert.deepEqual(groupFiles([]), []);
});

test("live refresh follows the selected change through reordering and staging", () => {
  const file = { path: "b", stage: "Unstaged" };
  const staged = { ...file, stage: "Staged" };
  const other = { ...file, path: "a" };
  const repo = { path: "/repo", files: [file] };
  const updated = { ...repo, files: [other, staged, file] };
  const data = { repos: [{ ...repo, path: "/another" }, updated] };
  assert.deepEqual(reviewPosition(data, repo, file), {
    selected: updated,
    position: 2,
  });
  updated.files.pop();
  assert.equal(reviewPosition(data, repo, file).position, 1);
  updated.files.pop();
  assert.equal(reviewPosition(data, repo, file).position, 0);
});
