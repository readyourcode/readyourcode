import {
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const base = `https://github.com/${process.env.GITHUB_REPOSITORY}/releases`;
if (!process.env.GITHUB_REPOSITORY)
  throw new Error("Missing GitHub repository");

if (process.argv[2] === "config") {
  const pubkey = process.env.TAURI_SIGNING_PUBLIC_KEY?.trim();
  if (!pubkey) throw new Error("Missing TAURI_SIGNING_PUBLIC_KEY");
  writeFileSync(
    process.argv[3],
    JSON.stringify({
      bundle: { createUpdaterArtifacts: true },
      plugins: {
        updater: {
          pubkey,
          requireSignedVersion: true,
          endpoints: [`${base}/latest/download/latest.json`],
        },
      },
    }),
  );
} else if (process.argv[2] === "manifest") {
  const dir = process.argv[3];
  const tag = process.env.GITHUB_REF_NAME;
  if (!tag?.startsWith("v")) throw new Error("Missing release tag");
  const files = readdirSync(dir);
  const platforms = {};
  for (const [target, extension] of Object.entries({
    "darwin-aarch64": ".app.tar.gz",
    "linux-x86_64": ".deb",
    "windows-x86_64": ".exe",
  })) {
    const matches = files.filter((file) => file.endsWith(extension));
    if (matches.length !== 1)
      throw new Error(`Expected one ${extension} installer`);
    const file = matches[0];
    const signature = readFileSync(join(dir, `${file}.sig`), "utf8").trim();
    if (!signature || !statSync(join(dir, file)).size)
      throw new Error(`Empty artifact or signature for ${target}`);
    // GitHub normalizes spaces in uploaded asset names.
    const name = file.replaceAll(" ", ".");
    if (name !== file) renameSync(join(dir, file), join(dir, name));
    platforms[target] = { signature, url: `${base}/download/${tag}/${name}` };
  }
  writeFileSync(
    join(dir, "latest.json"),
    JSON.stringify({ version: tag.slice(1), platforms }, null, 2),
  );
} else throw new Error("Expected config or manifest");
