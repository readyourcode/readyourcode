# Releasing Read Your Code

## Before the first public release

Enable private vulnerability reporting in the repository's security settings. Restrict who can push version tags. [CI](../.github/workflows/ci.yml) runs checks on pull requests and pushes to `main`. Run **Desktop release** manually from the Actions tab to build test installers. Manual runs skip signing and release creation even when run against a tag. Only pushes of `v*` tags can create a draft release.

Both workflows use an Apple silicon macOS runner, Windows x64 and Ubuntu x64. Both check the frozen install, Biome, frontend tests, production build, Rust formatting, tests and Clippy. The [release workflow](../.github/workflows/release.yml) builds the installers and checks that each app stays running for six seconds. The Linux job also checks the sample diff in Chrome and uploads a screenshot named `sample-workspace`. The Linux and Windows jobs install the packages. The macOS job verifies the disk image and launches the app bundle.

## Signed desktop updates

Use a public GitHub repository with publicly downloadable releases. Tag builds embed the repository's GitHub Releases URL and the updater public key. Manual builds omit both.

From the project root in Bash or Zsh, run `source scripts/signing-env.sh --init` once to create a new key pair at `~/.tauri/readyourcode.key` and `~/.tauri/readyourcode.key.pub`. Type or paste a nonempty password and confirm it. Input stays hidden. On macOS, append `--clipboard` to either command to read a single-line password directly from the clipboard without prompting. Check the clipboard contents before initialization and clear it afterward. Back up the key pair and password securely. Existing installations trust this key across releases.

If you already have a key, skip initialization. Set `RYC_SIGNING_KEY_FILE` to the private key path if it lives elsewhere. Its public key must have the same path with `.pub` appended.

1. In subsequent shells, run `source scripts/signing-env.sh`. The script checks the password by signing a temporary file and exports all three variables for this shell and its child processes. Close the shell when finished.
2. In GitHub Actions settings, set the repository secret `TAURI_SIGNING_PUBLIC_KEY` to the contents of the .pub file. Set secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` to the private file contents and password. Keep private material out of Git.
3. Verify the draft includes `latest.json` and the macOS .app.tar.gz alongside the installers. Check that all three manifest URLs match uploaded assets. Publish as the latest stable release to make it discoverable.
4. For an end-to-end check, use a public test repository and two increasing versions signed with the same test key. Install the first, publish the second and confirm startup offers it. Choose **Later**, choose **Check for Updates…**, then update. Verify the new version, saved review progress and the up-to-date message on each platform.

Updater signing is separate from Apple notarization and Windows Authenticode.

## macOS signing

Follow the [Apple signing setup guide](apple-signing.md) to obtain and add these six GitHub Actions repository secrets.

| Secret | Value |
| --- | --- |
| `APPLE_CERTIFICATE` | Base64-encoded .p12 export including the private key |
| `APPLE_CERTIFICATE_PASSWORD` | Password for the .p12 export |
| `APPLE_SIGNING_IDENTITY` | Full Developer ID Application identity |
| `APPLE_ID` | Apple account email |
| `APPLE_PASSWORD` | App-specific password for notarization |
| `APPLE_TEAM_ID` | Apple Developer team ID |

Only the macOS tag build receives these values. Missing credentials, an invalid signature or an unstapled app fail the release. Local ad hoc signatures are for testing. The Windows installer is unsigned.

## Prepare a version

1. Match the version in `package.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and `src-tauri/tauri.conf.json`. Write `docs/releases/vVERSION.md`.
2. Run the [development checks](../README.md#run-checks). Run `pnpm notices` and review the generated `src-tauri/notices/THIRD-PARTY.txt`. Desktop builds regenerate it for the target platform. Review new dependencies and any licenses shared between crates in [the notice generator](../scripts/notices.mjs).
3. After the changes are reviewed, push a matching tag such as `v0.1.0`. The workflow creates a **draft** GitHub Release with a DMG, NSIS installer, Debian package and SHA-256 checksums after all three jobs pass.
4. Download each draft asset on its target platform. Verify its digest, install it and open the sample workspace in a fresh user profile. In a trusted test repository, compare a partially staged file with Git, add a line comment, copy its prompt, mark it reviewed and edit it externally. Confirm the mark clears, the old comment is flagged and the session resumes after restarting.
5. Check the release notes, signature status and checksums before publishing the draft.
