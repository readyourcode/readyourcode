use serde::Serialize;
use std::{
    fs,
    io::Read,
    path::Path,
    process::{Command, Stdio},
};
use walkdir::WalkDir;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Change {
    pub path: String,
    old_path: Option<String>,
    status: char,
    pub stage: &'static str,
}

#[derive(Serialize)]
pub struct Repository {
    pub path: String,
    branch: String,
    pub files: Vec<Change>,
}

#[derive(Serialize)]
pub struct Workspace {
    pub root: String,
    pub repos: Vec<Repository>,
    warnings: Vec<String>,
}

fn git(dir: &Path) -> Command {
    let mut command = Command::new("git");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    command
        .current_dir(dir)
        .env("GIT_TERMINAL_PROMPT", "0")
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_LITERAL_PATHSPECS", "1")
        .env("LC_ALL", "C")
        .args([
            "-c",
            "core.fsmonitor=false",
            "-c",
            "color.ui=false",
            "-c",
            "diff.suppressBlankEmpty=false",
        ]);
    command
}

fn output(dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let result = git(dir)
        .args(args)
        .output()
        .map_err(|e| format!("Could not run Git: {e}"))?;
    if !result.status.success() {
        return Err(String::from_utf8_lossy(&result.stderr).trim().into());
    }
    Ok(result.stdout)
}

fn repository(dir: &Path) -> Result<Repository, String> {
    let bytes = output(
        dir,
        &[
            "status",
            "--porcelain=v1",
            "-z",
            "--untracked-files=all",
            "--renames",
            "--ignore-submodules=dirty",
        ],
    )?;
    let status = std::str::from_utf8(&bytes).map_err(|_| "Git returned a non-UTF-8 file name")?;
    let mut entries = status.split_terminator('\0');
    let mut files = Vec::new();
    while let Some(entry) = entries.next() {
        let path = entry.get(3..).ok_or("Invalid Git status")?;
        // An untracked nested repository gets its own review.
        if path.ends_with('/') {
            continue;
        }
        let xy = &entry[..2];
        let old_path = if xy.contains(['R', 'C']) {
            Some(entries.next().ok_or("Missing rename source")?.to_owned())
        } else {
            None
        };
        let mut add = |stage, status, old_path| {
            files.push(Change {
                path: path.into(),
                old_path,
                stage,
                status,
            })
        };
        if xy == "??" {
            add("Untracked", 'A', None);
        } else if xy.contains('U') || matches!(xy, "DD" | "AA") {
            add("Conflict", 'U', None);
        } else {
            for (stage, code) in ["Staged", "Unstaged"].into_iter().zip(xy.chars()) {
                if code != ' ' {
                    add(
                        stage,
                        code,
                        if matches!(code, 'R' | 'C') {
                            old_path.clone()
                        } else {
                            None
                        },
                    );
                }
            }
        }
    }
    let branch = output(dir, &["symbolic-ref", "--short", "HEAD"])
        .or_else(|_| output(dir, &["rev-parse", "--short", "HEAD"]))?;
    Ok(Repository {
        path: dir.to_str().ok_or("Invalid folder name")?.into(),
        branch: String::from_utf8_lossy(&branch).trim().into(),
        files,
    })
}

pub fn scan(root: &str) -> Result<Workspace, String> {
    let dir = Path::new(root).canonicalize().map_err(|e| e.to_string())?;
    if !dir.is_dir() {
        return Err("Choose a folder to review.".into());
    }
    let mut repos = Vec::new();
    let mut warnings = Vec::new();
    let walker = WalkDir::new(&dir)
        .sort_by_file_name()
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || (e.file_type().is_dir()
                    && !matches!(
                        e.file_name().to_str(),
                        Some(
                            ".git"
                                | "node_modules"
                                | "target"
                                | ".next"
                                | ".venv"
                                | ".cache"
                                | ".turbo"
                        )
                    ))
        });
    for entry in walker {
        let item = match entry {
            Ok(e) => e,
            Err(e) => {
                warnings.push(e.to_string());
                continue;
            }
        };
        let path = item.path();
        if !path.join(".git").exists() {
            continue;
        }
        match repository(path) {
            Ok(repo) => repos.push(repo),
            Err(e) => warnings.push(format!("{}: {e}", path.display())),
        }
    }
    if repos.is_empty() && !warnings.is_empty() {
        return Err(warnings.remove(0));
    }
    Ok(Workspace {
        root: dir.to_string_lossy().into_owned(),
        repos,
        warnings,
    })
}

const MAX_PATCH: u64 = 2 * 1024 * 1024;

pub fn diff(root: &str, file: &Change) -> Result<String, String> {
    let dir = Path::new(root);
    let mut cmd = git(dir);
    cmd.args([
        "diff",
        "--no-color",
        "--no-ext-diff",
        "--no-textconv",
        "--unified=5",
        "--src-prefix=a/",
        "--dst-prefix=b/",
        "--submodule=short",
    ]);
    let new_file = file.stage == "Untracked";
    if new_file {
        let path = dir.join(&file.path);
        let meta = fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
        if !meta.is_file() && !meta.is_symlink() {
            return Err("Cannot preview this file type.".into());
        }
        if meta.len() > MAX_PATCH {
            return Err("File exceeds the 2 MiB preview limit.".into());
        }
        cmd.args(["--no-index", "--", "/dev/null"]);
    } else {
        match file.stage {
            "Staged" => {
                cmd.args(["--cached", "--find-renames"]);
            }
            "Conflict" => {
                cmd.arg("--ours");
            }
            _ => {}
        }
        cmd.arg("--");
        if let Some(old) = &file.old_path {
            cmd.arg(old);
        }
    }
    let mut child = cmd
        .arg(&file.path)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    // Drain both pipes concurrently so a verbose Git warning cannot stall a review.
    let mut stderr = child.stderr.take().unwrap();
    let errors = std::thread::spawn(move || {
        let mut buffer = Vec::new();
        let _ = stderr.read_to_end(&mut buffer);
        String::from_utf8_lossy(&buffer).trim().to_owned()
    });
    let mut bytes = Vec::new();
    let read = child
        .stdout
        .take()
        .unwrap()
        .take(MAX_PATCH + 1)
        .read_to_end(&mut bytes);
    if read.is_err() || bytes.len() as u64 > MAX_PATCH {
        let _ = child.kill();
        let _ = child.wait();
        return Err("Could not show this diff. Previews are limited to 2 MiB.".into());
    }
    let status = child.wait().map_err(|e| e.to_string())?;
    let error = errors.join().unwrap_or_default();
    if !(status.success() || new_file && status.code() == Some(1)) {
        return Err(if error.is_empty() {
            format!("Git exited with {status}")
        } else {
            error
        });
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn init(path: &Path) {
        fs::create_dir_all(path).unwrap();
        output(path, &["init", "-b", "main"]).unwrap();
        output(path, &["config", "user.name", "Test"]).unwrap();
        output(path, &["config", "user.email", "test@example.org"]).unwrap();
    }

    fn commit(dir: &Path) {
        output(dir, &["add", "."]).unwrap();
        output(
            dir,
            &["-c", "commit.gpgsign=false", "commit", "-m", "Initial"],
        )
        .unwrap();
    }

    #[test]
    fn discovers_siblings_and_embedded_repositories() {
        let tmp = tempdir().unwrap();
        let parent = tmp.path().join("project");
        for path in [
            &parent,
            &parent.join("packages/child"),
            &tmp.path().join("sibling"),
        ] {
            init(path);
            fs::write(path.join("new.txt"), "hello").unwrap();
        }
        let all = scan(tmp.path().to_str().unwrap()).unwrap();
        assert_eq!(all.repos.len(), 3);
        for repo in all.repos {
            assert_eq!(repo.branch, "main");
            assert_eq!(repo.files.len(), 1);
            assert_eq!(repo.files[0].path, "new.txt");
            assert!(diff(&repo.path, &repo.files[0]).unwrap().contains("+hello"));
        }
        assert_eq!(scan(parent.to_str().unwrap()).unwrap().repos.len(), 2);
    }

    #[test]
    fn detects_linked_worktrees_and_a_clean_repository() {
        let tmp = tempdir().unwrap();
        let original = tmp.path().join("original");
        init(&original);
        fs::write(original.join("a"), "original\n").unwrap();
        commit(&original);
        output(&original, &["worktree", "add", "--detach", "../linked"]).unwrap();
        fs::write(tmp.path().join("linked/a"), "worktree\n").unwrap();
        let data = scan(tmp.path().to_str().unwrap()).unwrap();
        assert_eq!(data.repos.len(), 2);
        let linked = &data.repos[0];
        assert!(linked.path.ends_with("linked"));
        assert!(
            diff(&linked.path, &linked.files[0])
                .unwrap()
                .contains("+worktree")
        );
        assert!(data.repos[1].files.is_empty());
    }

    #[test]
    fn staged_addition_before_first_commit_and_large_file_limit() {
        let tmp = tempdir().unwrap();
        let dir = tmp.path();
        init(dir);
        fs::write(dir.join("a"), "first\n").unwrap();
        output(dir, &["add", "a"]).unwrap();
        fs::File::create(dir.join("large"))
            .unwrap()
            .set_len(MAX_PATCH + 1)
            .unwrap();
        let repo = repository(dir).unwrap();
        assert_eq!(repo.files.len(), 2);
        assert!(diff(&repo.path, &repo.files[0]).unwrap().contains("+first"));
        assert!(
            diff(&repo.path, &repo.files[1])
                .unwrap_err()
                .contains("2 MiB")
        );
    }

    #[test]
    fn staged_and_worktree_diffs_are_separate() {
        let tmp = tempdir().unwrap();
        let dir = tmp.path();
        init(dir);
        let file = dir.join("test [1].ts");
        fs::write(&file, "base\n").unwrap();
        commit(dir);
        fs::write(&file, "staged\n").unwrap();
        output(dir, &["add", "."]).unwrap();
        fs::write(&file, "draft\n").unwrap();
        let repo = repository(dir).unwrap();
        assert_eq!(repo.files.len(), 2);
        assert!(
            diff(&repo.path, &repo.files[0])
                .unwrap()
                .contains("-base\n+staged")
        );
        assert!(
            diff(&repo.path, &repo.files[1])
                .unwrap()
                .contains("-staged\n+draft")
        );
    }

    #[test]
    fn handles_renames_deletions_binary_and_ignored_files() {
        let tmp = tempdir().unwrap();
        let dir = tmp.path();
        init(dir);
        fs::write(dir.join(".gitignore"), "skip").unwrap();
        fs::write(dir.join("a"), "removed\n").unwrap();
        fs::write(dir.join("b"), "renamed\n").unwrap();
        commit(dir);
        fs::remove_file(dir.join("a")).unwrap();
        output(dir, &["mv", "b", "b renamed"]).unwrap();
        fs::write(dir.join("skip"), "ignored").unwrap();
        fs::write(dir.join("new"), [0, 1, 2]).unwrap();
        let repo = repository(dir).unwrap();
        assert_eq!(repo.files.len(), 3);
        for file in &repo.files {
            let patch = diff(&repo.path, file).unwrap();
            match file.status {
                'D' => assert!(patch.contains("-removed")),
                'R' => assert!(patch.contains("rename from b")),
                'A' => assert!(patch.contains("Binary files")),
                _ => panic!("Unexpected file {}", file.path),
            }
        }
    }
}
