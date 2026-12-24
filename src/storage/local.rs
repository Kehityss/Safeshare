use super::{ConnectionTestResult, StorageBackend, UploadedRemote, sanitize_filename, sanitize_folder_name};
use anyhow::{Context, Result};
use async_trait::async_trait;
use serde::Serialize;
use std::path::{Path, PathBuf};

pub struct LocalStorage {
    root: PathBuf,
}

impl LocalStorage {
    pub fn new(root_path: &str) -> Self {
        Self {
            root: PathBuf::from(root_path),
        }
    }

    fn resolve_target_path(&self, event_folder_name: &str, stored_filename: &str) -> PathBuf {
        let folder = sanitize_folder_name(event_folder_name);
        let file = sanitize_filename(stored_filename);
        self.root.join(folder).join(file)
    }
}

#[async_trait]
impl StorageBackend for LocalStorage {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        _cached_remote_folder_id: Option<&str>,
    ) -> Result<String> {
        let safe_folder = sanitize_folder_name(folder_name);
        let target = self.root.join(&safe_folder);
        tokio::fs::create_dir_all(&target)
            .await
            .with_context(|| format!("failed to create event folder {}", target.display()))?;
        Ok(target.to_string_lossy().to_string())
    }

    async fn upload_file(
        &self,
        event_folder_name: &str,
        _remote_folder_id: &str,
        stored_filename: &str,
        _mime_type: &str,
        local_path: &Path,
    ) -> Result<UploadedRemote> {
        let safe_folder = sanitize_folder_name(event_folder_name);
        let folder_path = self.root.join(&safe_folder);
        tokio::fs::create_dir_all(&folder_path).await?;
        let dest = self.resolve_target_path(event_folder_name, stored_filename);
        if dest != local_path {
            tokio::fs::copy(local_path, &dest)
                .await
                .with_context(|| format!("failed to copy upload to {}", dest.display()))?;
        }
        Ok(UploadedRemote {
            remote_file_id: dest.to_string_lossy().to_string(),
            remote_web_url: None,
        })
    }

    async fn download_bytes(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>> {
        let path = if !remote_file_id.is_empty() && Path::new(remote_file_id).exists() {
            PathBuf::from(remote_file_id)
        } else {
            self.resolve_target_path(event_folder_name, stored_filename)
        };
        let bytes = tokio::fs::read(&path)
            .await
            .with_context(|| format!("failed to read local file {}", path.display()))?;
        Ok(bytes)
    }

    async fn delete_file(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<()> {
        let path = if !remote_file_id.is_empty() && Path::new(remote_file_id).exists() {
            PathBuf::from(remote_file_id)
        } else {
            self.resolve_target_path(event_folder_name, stored_filename)
        };
        if path.exists() {
            tokio::fs::remove_file(&path).await?;
        }
        Ok(())
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult> {
        tokio::fs::create_dir_all(&self.root)
            .await
            .with_context(|| format!("cannot create or access {}", self.root.display()))?;
        let probe = self.root.join(".safeshare_write_test");
        tokio::fs::write(&probe, b"ok").await?;
        let _ = tokio::fs::remove_file(&probe).await;
        Ok(ConnectionTestResult {
            ok: true,
            message: format!("Writable folder ready: {}", self.root.display()),
            details: Some("Local / OneDrive synced folder verified.".into()),
        })
    }
}

#[derive(Debug, Serialize)]
pub struct FsShortcut {
    pub label: String,
    pub path: String,
    pub kind: String,
}

#[derive(Debug, Serialize)]
pub struct FsEntry {
    pub name: String,
    pub path: String,
}

#[derive(Debug, Serialize)]
pub struct FsBrowseResponse {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub shortcuts: Vec<FsShortcut>,
    pub directories: Vec<FsEntry>,
}

pub fn detect_shortcuts(default_uploads: &Path) -> Vec<FsShortcut> {
    let mut list = Vec::new();
    for (env_key, label) in [
        ("OneDrive", "OneDrive"),
        ("OneDriveConsumer", "OneDrive (Personal)"),
        ("OneDriveCommercial", "OneDrive (Work/School)"),
    ] {
        if let Ok(val) = std::env::var(env_key) {
            let p = PathBuf::from(&val);
            if p.exists() && !list.iter().any(|s: &FsShortcut| s.path.eq_ignore_ascii_case(&val)) {
                list.push(FsShortcut {
                    label: label.to_string(),
                    path: val,
                    kind: "onedrive".to_string(),
                });
            }
        }
    }
    if let Ok(home) = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")) {
        let od_guess = PathBuf::from(&home).join("OneDrive");
        if od_guess.exists() {
            let s = od_guess.to_string_lossy().to_string();
            if !list.iter().any(|item| item.path.eq_ignore_ascii_case(&s)) {
                list.push(FsShortcut {
                    label: "OneDrive".to_string(),
                    path: s,
                    kind: "onedrive".to_string(),
                });
            }
        }
        let pics = PathBuf::from(&home).join("Pictures");
        if pics.exists() {
            list.push(FsShortcut {
                label: "Pictures".to_string(),
                path: pics.to_string_lossy().to_string(),
                kind: "local".to_string(),
            });
        }
    }
    list.push(FsShortcut {
        label: "Safeshare Local Uploads".to_string(),
        path: default_uploads.to_string_lossy().to_string(),
        kind: "local".to_string(),
    });

    #[cfg(windows)]
    {
        for letter in b'C'..=b'Z' {
            let drive = format!("{}:\\", letter as char);
            if Path::new(&drive).exists() {
                list.push(FsShortcut {
                    label: format!("Drive {}:", letter as char),
                    path: drive,
                    kind: "drive".to_string(),
                });
            }
        }
    }
    list
}

pub fn browse_directory(requested_path: Option<&str>, default_uploads: &Path) -> Result<FsBrowseResponse> {
    let shortcuts = detect_shortcuts(default_uploads);
    let target = match requested_path {
        Some(p) if !p.trim().is_empty() => PathBuf::from(p.trim()),
        _ => shortcuts
            .first()
            .map(|s| PathBuf::from(&s.path))
            .unwrap_or_else(|| default_uploads.to_path_buf()),
    };

    let current = if target.exists() {
        target
    } else {
        default_uploads.to_path_buf()
    };
    let parent_path = current
        .parent()
        .map(|p| p.to_string_lossy().to_string())
        .filter(|s| !s.is_empty());

    let mut directories = Vec::new();
    if let Ok(entries) = std::fs::read_dir(&current) {
        for entry in entries.flatten() {
            if let Ok(ft) = entry.file_type() {
                if ft.is_dir() {
                    let name = entry.file_name().to_string_lossy().to_string();
                    if !name.starts_with('.') && !name.starts_with('$') {
                        directories.push(FsEntry {
                            name,
                            path: entry.path().to_string_lossy().to_string(),
                        });
                    }
                }
            }
        }
    }
    directories.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));

    Ok(FsBrowseResponse {
        current_path: current.to_string_lossy().to_string(),
        parent_path,
        shortcuts,
        directories,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn local_storage_creates_event_folder_and_copies_file() {
        let dir = tempfile::tempdir().unwrap();
        let src_dir = tempfile::tempdir().unwrap();
        let src_file = src_dir.path().join("photo.jpg");
        tokio::fs::write(&src_file, b"hello-jpeg").await.unwrap();

        let storage = LocalStorage::new(dir.path().to_str().unwrap());
        let folder_id = storage.ensure_event_folder("My Wedding", None).await.unwrap();
        assert!(Path::new(&folder_id).exists());

        let remote = storage
            .upload_file("My Wedding", &folder_id, "img1.jpg", "image/jpeg", &src_file)
            .await
            .unwrap();
        let expected = dir.path().join("My Wedding").join("img1.jpg");
        assert!(expected.exists());
        let bytes = storage
            .download_bytes("My Wedding", "img1.jpg", &remote.remote_file_id)
            .await
            .unwrap();
        assert_eq!(bytes, b"hello-jpeg");
    }
}
