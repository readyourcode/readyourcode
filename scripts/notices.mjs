import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const read = (path) =>
  readFileSync(path, "utf8").replaceAll("\r\n", "\n").trim();
const run = (cmd, ...args) =>
  execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const cargo = (cmd, ...args) =>
  run(
    "cargo",
    cmd,
    "--locked",
    "--manifest-path",
    "src-tauri/Cargo.toml",
    ...args,
  );
const host = run("rustc", "-vV")
  .match(/^host: (.+)$/m)[1]
  .trim();
const target = process.env.TAURI_ENV_TARGET_TRIPLE || host;
const metadata = JSON.parse(
  cargo("metadata", "--format-version", "1", "--filter-platform", target),
);
const runtime = new Set(
  cargo(
    "tree",
    "--target",
    target,
    "--edges",
    "normal",
    "--prefix",
    "none",
    "--format",
    "{p}",
  )
    .split(/\r?\n/)
    .map((line) => line.split(" ").slice(0, 2).join(" ")),
);
const crates = metadata.packages.filter(
  (p) => p.source && runtime.has(`${p.name} v${p.version}`),
);
const notices = new Map();
const packages = new Map();
function add(id, license, source, folder, extra = []) {
  if (packages.has(id)) return;
  const texts = readdirSync(folder, { withFileTypes: true })
    .filter(
      (f) =>
        f.isFile() &&
        /^(licen[cs]e|copying|notice|copyright|ofl)([._-]|$)/i.test(f.name) &&
        !f.name.endsWith(".spdx"),
    )
    .map((f) => read(join(folder, f.name)))
    .concat(extra)
    .filter(Boolean);
  if (!texts.length)
    throw new Error(
      `Missing license text for ${id}. Review the upstream package before distribution.`,
    );
  packages.set(id, `${id}  [${license}]\n${source}`);
  for (const text of texts) {
    if (!notices.has(text)) notices.set(text, new Set());
    notices.get(text).add(id);
  }
}
const crateFile = (name, file) =>
  read(join(dirname(crates.find((p) => p.name === name).manifest_path), file));
const projectLicense = read("LICENSE");
for (const p of crates) {
  // These crates share upstream licenses that aren't in every crate archive.
  const extra = [];
  if (p.name === "alloc-stdlib")
    extra.push(crateFile("alloc-no-stdlib", "LICENSE"));
  if (p.name === "clipboard-win")
    extra.push(crateFile("error-code", "LICENSE"));
  if (p.name === "libappindicator-sys")
    extra.push(crateFile("libappindicator", "LICENSE-MIT"));
  if (p.repository === "https://github.com/wravery/webview2-rs") {
    // https://github.com/wravery/webview2-rs/blob/main/LICENSE
    extra.push(
      projectLicense.replace(
        /^Copyright .+$/m,
        "Copyright (c) 2021 Bill Avery",
      ),
    );
  }
  if (p.repository === "https://github.com/OpenByteDev/dlopen2") {
    // https://github.com/OpenByteDev/dlopen2/blob/master/LICENSE
    extra.push(
      projectLicense.replace(
        /^Copyright .+$/m,
        [
          "Copyright (c) 2017 Szymon Wieloch",
          "Copyright (C) 2019 Ahmed Masud <ahmed.masud@saf.ai>",
          "Copyright (C) 2022 OpenByte <development.openbyte@gmail.com>",
        ].join("\n"),
      ),
    );
  }
  if (p.name === "selectors") extra.push(crateFile("cssparser", "LICENSE"));
  if (p.repository?.startsWith("https://github.com/madsmtm/objc2")) {
    // https://github.com/madsmtm/objc2/blob/master/LICENSE-MIT.txt
    extra.push(
      projectLicense.replace(/^Copyright .+$/m, "Copyright 2026 Mads Marquart"),
    );
  }
  add(
    `${p.name} ${p.version}`,
    p.license,
    `https://crates.io/crates/${p.name}/${p.version}`,
    dirname(p.manifest_path),
    extra,
  );
}
function visit(pkg) {
  for (const dep of Object.values(pkg.dependencies ?? {})) {
    const p = JSON.parse(read(join(dep.path, "package.json")));
    const id = `${p.name} ${p.version}`;
    if (packages.has(id)) continue;
    const extra =
      p.name === "@tauri-apps/plugin-dialog"
        ? [crateFile("tauri-plugin-dialog", "LICENSE_MIT")]
        : [];
    add(
      id,
      p.license,
      `https://www.npmjs.com/package/${p.name}/v/${p.version}`,
      dep.path,
      extra,
    );
    visit(dep);
  }
}
visit(
  JSON.parse(
    run(
      process.execPath,
      process.env.npm_execpath,
      "list",
      "--prod",
      "--depth",
      "Infinity",
      "--json",
    ),
  )[0],
);
const sections = [
  projectLicense,
  "Third-party components",
  ...[...packages.values()].sort(),
  "License texts and notices",
];
for (const [text, ids] of notices)
  sections.push(`${[...ids].sort().join(", ")}\n\n${text}`);
writeFileSync(
  "src-tauri/notices/THIRD-PARTY.txt",
  `${sections.join("\n\n")}\n`,
);
console.log(`Collected notices for ${packages.size} dependencies on ${target}`);
