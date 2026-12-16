import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

test("release builds check the same feed that publishes their signed assets", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ryc-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (mode, path) =>
    execFileSync(process.execPath, ["scripts/updates.mjs", mode, path], {
      stdio: "pipe",
      env: {
        ...process.env,
        GITHUB_REPOSITORY: "example/app",
        GITHUB_REF_NAME: "v1.2.3",
        TAURI_SIGNING_PUBLIC_KEY: "key",
      },
    });
  const config = join(dir, "config.json");
  run("config", config);
  const base = "https://github.com/example/app/releases";
  const updater = JSON.parse(readFileSync(config)).plugins.updater;
  assert.deepEqual(updater.endpoints, [`${base}/latest/download/latest.json`]);
  assert.equal(updater.requireSignedVersion, true);
  const targets = {
    "darwin-aarch64": "Read Your Code.app.tar.gz",
    "windows-x86_64": "setup.exe",
    "linux-x86_64": "app.deb",
  };
  for (const file of Object.values(targets))
    writeFileSync(join(dir, file), "payload");
  assert.throws(() => run("manifest", dir));
  for (const [target, file] of Object.entries(targets))
    writeFileSync(join(dir, `${file}.sig`), target);
  run("manifest", dir);
  const manifest = JSON.parse(readFileSync(join(dir, "latest.json")));
  assert.equal(manifest.version, "1.2.3");
  for (const [target, file] of Object.entries(targets)) {
    const name = file.replaceAll(" ", ".");
    assert.ok(existsSync(join(dir, name)));
    assert.deepEqual(manifest.platforms[target], {
      signature: target,
      url: `${base}/download/v1.2.3/${name}`,
    });
  }
});
