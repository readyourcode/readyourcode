<p align="center">
  <img src="src-tauri/icons/128x128.png" width="88" height="88" alt="">
</p>

<h1 align="center">Read Your Code</h1>

<p align="center">
  A desktop app for reviewing local Git changes before you commit.
</p>

<p align="center">
  <a href="#quickstart">Quickstart</a> ·
  <a href="#review-changes">Review changes</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#development">Development</a> ·
  <a href="LICENSE">MIT License</a>
</p>

Read Your Code shows one diff at a time. Mark a change as reviewed, keep editing in your editor, and come back to a list of what still needs attention. If a patch changes, its checkmark clears automatically.

Leave comments on individual lines or entire files, then copy them into a prompt for your coding agent. The app runs Git locally and never stages, commits, pushes, or sends your code to an AI service.

![Read Your Code showing the unified diff for session.ts, marked as reviewed with seven files remaining](docs/review.png)

## Quickstart

To try the sample workspace in a browser, install Node.js 22.13+ and pnpm 10.6.3, then run these commands from the project root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the URL printed by Vite. Choose **Try sample** to load sample diffs you can review and annotate.

### Open a local repository

The desktop app also requires Git, Rust 1.90+, and the [Tauri 2 prerequisites for your platform](https://v2.tauri.app/start/prerequisites/). Stop the preview server if it's running, then launch the app.

```sh
pnpm tauri dev
```

Choose **Open folder** and select a trusted Git repository or a parent folder containing several repositories. Use the repository menu to switch between them. The app reopens your most recent folder on launch.

## Desktop updates

Official releases check GitHub Releases at startup. On macOS, choose **Read Your Code → Check for Updates…**. On Windows and Linux, choose **Check for Updates…** directly from the menu bar. The request contains no workspace paths, code or comments. Choose **Later** to keep working or **Update and Restart** to download and verify the signed package before installation. Your system may ask for administrator permission.

If your current version lacks the updater, install the first updater-enabled release manually once. Local builds and branch test installers skip update checks by default.

## Review changes

1. **Find a change.** Press `/` to filter by path or staging state, then press `Enter` to open the first match. A partially staged file appears twice so you can review what will go into the next commit separately from your later edits.
2. **Read the diff.** Switch between unified and split views, click a hunk header to collapse it, or press `F` to enter focus mode.
   Markdown files open as a rendered preview; press `V` or use **Code / Preview** to switch to the diff (SVG files work the same way). Images, video and audio show their before and after versions side by side. Relative images in Markdown load from the repository; remote images are never fetched.
3. **Mark it reviewed.** Press `R` to check off the change and advance. You can turn off automatic navigation in **Settings** or filter the sidebar to show only unreviewed changes.

Reopen a folder to resume the last repository and change. Review marks and reading position are saved separately for each repository and branch. The app restores checkmarks and scroll position only for matching patches. A brief summary shows how many changes are still reviewed. Choose **Settings → Start fresh** to clear marks and return to the first change on the current branch. Your comments stay intact.

The desktop app watches for edits and refreshes automatically. If native watching fails, the desktop watcher checks every second. If the app cannot start the watcher, the frontend refreshes every two seconds.

### Share feedback with a coding agent

Click a line number to comment on that line, or press `C` to comment on the whole file. Save with `⌘ Enter` on macOS or `Ctrl Enter` on Windows and Linux.

Press `P` to copy feedback for the current change. To include comments across repositories, open **Comments** and choose **Copy all as one prompt**.

For example, a comment on the sample workspace’s session cleanup code produces this entry in the prompt.

```text
1. src/lib/auth/session.ts — unstaged, L25
Repository: acme-web
Code at review time: "await store.delete(sessionId)"
Comment: If cleanup fails, should an expired session still return null?
```

Comments retain the original line number and excerpt. An **!** on Comments means feedback needs verification. **Outdated** appears when a change disappears, a line’s excerpt no longer matches its original side and number, or a file-level comment refers to a different patch. **Unverified** means the app cannot confirm a match, including for older file comments with no saved fingerprint. Warnings travel with copied prompts. Outdated comments remain in Comments instead of appearing on an unrelated line. Review the paths and code excerpts before sharing a prompt.

## Keyboard shortcuts

Use `Ctrl` in place of `⌘` on Windows and Linux.

| Action | Shortcut |
| --- | --- |
| Open a folder | `⌘ O` |
| Refresh changes | `⌘ R` |
| Previous or next change | `←` / `→` |
| Scroll through the diff | `↑` / `↓` |
| Filter files | `/` |
| Toggle reviewed status | `R` |
| Comment on a file | `C` |
| Save a comment | `⌘ Enter` |
| Copy a prompt for the current change | `P` |
| Switch between code and rendered view (Markdown, SVG) | `V` |
| Toggle focus mode | `F` |
| Toggle the sidebar | `B` |
| Close a dialog or exit focus mode | `Esc` |
| Show shortcuts | `?` |

## Local data and Git behavior

- **Storage.** The app saves comments, settings, review progress, and up to 10 recent folder paths in local webview storage. Review sessions store paths, branch names, patch fingerprints, and scroll offsets. Clearing recent folders leaves review sessions and comments intact. Use **Open Recent → Clear history** to remove the folder list without closing the current review.
- **Repository discovery.** The app looks for a `.git` file or directory. It skips directory symlinks and common generated directories such as `node_modules`, `target`, and `.next`. You can open a skipped directory directly.
- **Diff previews.** Staged changes compare `HEAD` with the index. Unstaged changes compare the index with the working tree. Untracked files appear as additions. The reader expects UTF-8 paths, limits each patch and untracked file preview to 2 MiB, and shows Git metadata for binary changes.

## Development

The desktop app uses Tauri 2 with a React and TypeScript frontend. Start with [the review state](src/useReview.ts) for navigation and refresh behavior, [the diff renderer](src/Diff.tsx) for code display, or [the Rust Git module](src-tauri/src/git.rs) for repository discovery and patch loading.

### Run checks

```sh
pnpm check --error-on-warnings
pnpm test
pnpm build
cargo fmt --manifest-path src-tauri/Cargo.toml --check
cargo test --locked --manifest-path src-tauri/Cargo.toml
cargo clippy --locked --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
```

### Build the desktop app

```sh
pnpm tauri build
```

On macOS, run `pnpm tauri build --bundles app` to build just the application bundle in `src-tauri/target/release/bundle/macos/`. The native executable accepts an absolute folder path as its first argument.

Desktop builds generate platform-specific third-party notices and include them in the app resources. See the [release guide](docs/releasing.md) for packaging, signing and verification, and the [0.1.0 release notes](docs/releases/v0.1.0.md) for the first release.

## Contributing

Please [report security issues privately](SECURITY.md).

For bug reports, include your operating system, Git version, and the steps to reproduce the issue. A small example showing which edits were staged is especially helpful for diff issues. Remove private paths and code before sharing.

For pull requests, describe the behavior change and how you tested it. Include a screenshot for visual changes or a regression test for a parsing fix.

## License

[MIT](LICENSE) © 2026 Dan Zabrotski
