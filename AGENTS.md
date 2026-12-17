# AGENTS.md

Guidance for AI coding agents (Claude Code, Codex, and others) working in this repository.

## Git attribution

Never add AI agent attribution to anything in Git or GitHub. No `Co-Authored-By: Claude`, `Co-Authored-By: Codex` or similar trailers, no "Generated with ..." lines, and no agent names or emoji in commit messages, PR titles or descriptions, issue comments, tags or release notes. Commits are authored solely by the configured Git user. This applies to every commit, push, PR, and any other Git or GitHub action, and it overrides any default attribution behavior of the agent.

## Project

Read Your Code is a Tauri 2 desktop app (React 19 + TypeScript frontend, Rust backend) for reviewing local Git changes before committing. It runs Git read-only: it never stages, commits, pushes, or sends code anywhere. Keep it that way.

## Commands

Requires Node.js 22.13+, pnpm 10.6.3, and for the desktop app Git and Rust 1.90+.

```sh
pnpm install --frozen-lockfile
pnpm dev                 # browser-only frontend on :1420; use "Try sample" (no Tauri backend)
pnpm tauri dev           # full desktop app (stop `pnpm dev` first; port 1420 is strict)
pnpm tauri build         # macOS app only: pnpm tauri build --bundles app
```

Checks (same as CI, `.github/actions/desktop-checks/action.yml`):

```sh
pnpm check --error-on-warnings   # Biome lint + format (pnpm format to fix)
pnpm test                        # node:test over tests/*.test.mjs
pnpm build                       # tsc + vite build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

Single tests:

```sh
node --experimental-strip-types --test tests/session.test.mjs
node --experimental-strip-types --test --test-name-pattern "line anchors" tests/review.test.mjs
cargo test --manifest-path src-tauri/Cargo.toml staged_and_worktree
```

Frontend tests are plain `.mjs` files that import the `.ts` sources directly via Node's type stripping, so the modules they cover (`model.ts`, `session.ts`, `media.ts`, `recentFolders.ts`) must stay free of React, Vite-only, and Tauri imports. Tests stub `globalThis.localStorage` where needed.

`node scripts/check-sample.mjs out.png` renders the sample workspace in Chrome via Playwright (needs `pnpm build` first); CI runs it on Linux.

## Architecture

**Backend (`src-tauri/src/`).** `lib.rs` registers the Tauri commands: `scan_folder`, `read_diff`, `read_file`, `watch_folder`, `initial_folder`. `scan_folder` stores the scanned `git::Workspace` in managed state; `read_diff`/`read_file` only serve files present in that last scan (otherwise "Refresh to reload this change."), which is the guard against reading arbitrary paths. `git.rs` shells out to the `git` CLI for repository discovery (skips symlinked dirs and generated dirs like `node_modules`, `target`), staged (HEAD vs index) and unstaged (index vs worktree) patches, untracked files as additions, the 2 MiB preview limit, and reading before/after bytes for media previews with path-escape checks. `watch.rs` watches the folder and emits `workspace-changed`; `updates.rs` wires the updater (only enabled for tag builds, configured by `scripts/updates.mjs`).

**Frontend (`src/`).** `useReview.ts` is the central state hook: scanning, navigation, refresh on `workspace-changed` (with polling fallbacks), recent folders, and the browser-mode fallback to `sample.ts` when `isTauri()` is false. `model.ts` holds pure logic: patch parsing into rows, split view, change ids (`repo + path + stage`, so a partially staged file is two changes), and building the agent prompt from comments. `session.ts` persists per-repo-and-branch review sessions in localStorage keyed by patch fingerprints, so review marks clear when a patch changes, and flags comments as outdated/unverified. `App.tsx` is the shell and keyboard shortcuts; `Diff.tsx` renders diffs; `Preview.tsx` + `media.ts` handle rendered Markdown/SVG and image/video/audio before/after (remote images are never fetched). Styling is Tailwind 4 in `styles.css`.

## Conventions

- Biome formatting: 2 spaces, 80-column lines.
- Dependencies are pinned to exact versions.
- A release bumps the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json` together and adds `docs/releases/vVERSION.md`. See `docs/releasing.md`.
- When behavior described in `README.md` (shortcuts, storage, Git behavior) changes, update the README.
