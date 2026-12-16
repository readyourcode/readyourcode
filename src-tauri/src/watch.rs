use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::{
    path::Path,
    sync::mpsc::{RecvTimeoutError, sync_channel},
    time::Duration,
};

fn relevant(root: &Path, path: &Path) -> bool {
    let mut parts = path.strip_prefix(root).unwrap_or(path).iter();
    while let Some(part) = parts.next() {
        if part == ".git" {
            return matches!(
                parts.next().and_then(|s| s.to_str()),
                None | Some("index" | "HEAD" | "refs" | "packed-refs")
            );
        }
        if matches!(
            part.to_str(),
            Some("node_modules" | "target" | ".next" | ".venv" | ".cache" | ".turbo")
        ) {
            return false;
        }
    }
    true
}

pub struct FolderWatch {
    _native: Option<RecommendedWatcher>,
    _lifetime: std::sync::mpsc::SyncSender<()>,
}

pub fn start(root: &Path, changed: impl Fn() + Send + 'static) -> FolderWatch {
    let (tx, rx) = sync_channel(1);
    let base = root.to_owned();
    let lifetime = tx.clone();
    let native = notify::recommended_watcher(move |result: notify::Result<Event>| {
        if let Ok(event) = result
            && !event.need_rescan()
            && (matches!(event.kind, EventKind::Access(_))
                || !event.paths.iter().any(|p| relevant(&base, p)))
        {
            return;
        }
        let _ = tx.try_send(());
    })
    .and_then(|mut watcher| {
        watcher.watch(root, RecursiveMode::Recursive)?;
        Ok(watcher)
    })
    .ok();
    let polling = native.is_none();
    // Group atomic saves and Git operations, bounding the wait during continuous writes.
    std::thread::spawn(move || {
        if polling {
            // Network mounts, sandbox restrictions or watch limits can prevent registration.
            while rx.recv_timeout(Duration::from_secs(1)) != Err(RecvTimeoutError::Disconnected) {
                changed();
            }
            return;
        }
        while rx.recv().is_ok() {
            let start = std::time::Instant::now();
            while start.elapsed() < Duration::from_millis(500) {
                match rx.recv_timeout(Duration::from_millis(100)) {
                    Ok(()) => continue,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            changed();
        }
    });
    FolderWatch {
        _native: native,
        _lifetime: lifetime,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, process::Command};

    #[test]
    fn filters_build_output_and_git_noise() {
        let root = Path::new("workspace");
        for path in [
            "repo/src/main.rs",
            "repo/.git/index",
            "repo/.git/refs/heads/main",
            "repo/.git/HEAD",
        ] {
            assert!(relevant(root, &root.join(path)));
        }
        for path in [
            "repo/target/debug/app",
            "repo/.git/index.lock",
            "repo/.git/objects/ab/cd",
        ] {
            assert!(!relevant(root, &root.join(path)));
        }
    }

    #[test]
    fn watches_successive_saves_and_staging() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().canonicalize().unwrap();
        let git = |args: &[&str]| {
            assert!(
                Command::new("git")
                    .current_dir(&root)
                    .args(args)
                    .status()
                    .unwrap()
                    .success()
            );
        };
        git(&["init", "-q"]);
        let (tx, rx) = std::sync::mpsc::channel();
        let _watch = start(&root, move || {
            let _ = tx.send(());
        });
        let file = root.join("example.ts");
        let wait = || rx.recv_timeout(Duration::from_secs(4)).unwrap();
        for line in ["first", "second"] {
            fs::write(&file, line).unwrap();
            wait();
            let data = crate::git::scan(root.to_str().unwrap()).unwrap();
            let repo = &data.repos[0];
            assert!(
                crate::git::diff(&repo.path, &repo.files[0])
                    .unwrap()
                    .contains(&format!("+{line}"))
            );
        }
        git(&["add", "example.ts"]);
        wait();
        let data = crate::git::scan(root.to_str().unwrap()).unwrap();
        assert_eq!(data.repos[0].files[0].stage, "Staged");
        fs::remove_file(file).unwrap();
        wait();
    }
}
