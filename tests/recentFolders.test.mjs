import assert from "node:assert/strict";
import { test } from "node:test";
import { readRecentFolders, rememberFolder } from "../src/recentFolders.ts";

function read(saved) {
  const storage = new Map([
    ["last-folder", "/old"],
    ["recent-folders", saved],
  ]);
  return readRecentFolders({ getItem: (key) => storage.get(key) ?? null });
}

test("migrates the previous folder once and respects cleared history", () => {
  assert.deepEqual(read(), ["/old"]);
  assert.deepEqual(read("[]"), []);
});

test("ignores malformed history and duplicate paths", () => {
  assert.deepEqual(read("{"), []);
  assert.deepEqual(read('[null, "", "/a", 1, "/a", "/b"]'), ["/a", "/b"]);
});

test("reopening moves a folder to the front and preserves same-name folders", () => {
  const paths = ["/a/app", "/b/app", "/other"];
  assert.deepEqual(rememberFolder(paths, "/b/app"), [
    "/b/app",
    "/a/app",
    "/other",
  ]);
});

test("only the ten most recently opened folders persist", () => {
  const paths = Array.from({ length: 12 }, (_, i) => `/${i}`);
  const recent = paths.reduce(rememberFolder, []);
  assert.deepEqual(recent, paths.slice(-10).reverse());
  assert.deepEqual(read(JSON.stringify(recent)), recent);
});
