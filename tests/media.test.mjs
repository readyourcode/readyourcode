import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatBytes,
  hasSource,
  mimeType,
  patchText,
  previewKind,
  resolveAsset,
  sides,
} from "../src/media.ts";

test("detects previewable files by extension", () => {
  assert.equal(previewKind("docs/README.MD"), "markdown");
  assert.equal(previewKind("logo.svg"), "svg");
  assert.equal(previewKind("a/b.photo.JPEG"), "image");
  assert.equal(previewKind("clip.mov"), "video");
  assert.equal(previewKind("beep.wav"), "audio");
  assert.equal(previewKind("main.rs"), undefined);
  assert.equal(previewKind("Makefile"), undefined);
  assert.equal(mimeType("x.mp3"), "audio/mpeg");
  assert.ok(hasSource("markdown") && hasSource("svg") && !hasSource("image"));
});

test("lists the versions a change has", () => {
  assert.deepEqual(sides({ status: "A" }), ["new"]);
  assert.deepEqual(sides({ status: "D" }), ["old"]);
  assert.deepEqual(sides({ status: "M" }), ["old", "new"]);
  assert.deepEqual(sides({ status: "R" }), ["old", "new"]);
});

test("resolves Markdown images inside the repository only", () => {
  const file = "docs/guide/README.md";
  assert.equal(resolveAsset(file, "img/a.png"), "docs/guide/img/a.png");
  assert.equal(resolveAsset(file, "./a.png?raw=1"), "docs/guide/a.png");
  assert.equal(resolveAsset(file, "../../logo%20big.png"), "logo big.png");
  assert.equal(resolveAsset(file, "/assets/x.png"), "assets/x.png");
  assert.equal(resolveAsset("README.md", "../x.png"), undefined);
  assert.equal(resolveAsset(file, "https://example.com/x.png"), undefined);
  assert.equal(resolveAsset(file, "//example.com/x.png"), undefined);
  assert.equal(resolveAsset(file, "data:image/png;base64,AA"), undefined);
  assert.equal(resolveAsset(file, "%E0%A4%A"), undefined);
});

test("rebuilds each side from a patch", () => {
  const patch = "@@ -1,2 +1,2 @@\n keep\n-old\n+new";
  assert.equal(patchText(patch, "old"), "keep\nold");
  assert.equal(patchText(patch, "new"), "keep\nnew");
});

test("formats file sizes", () => {
  assert.equal(formatBytes(512), "512 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(20 * 1024 * 1024), "20 MB");
});
