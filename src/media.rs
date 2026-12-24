use crate::{
    crypto,
    db::{EventRow, MediaItemRow},
    state::AppState,
    storage::{self, StorageBackend, StorageConfig},
};
use anyhow::{Context, Result, anyhow};
use image::ImageFormat;
use std::path::{Path, PathBuf};
use tracing::{info, warn};

pub fn classify_media(filename: &str, header_mime: &str, head_bytes: &[u8]) -> Option<(String, String)> {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    // Magic-byte sniff first for safety
    if head_bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        return Some(("image/jpeg".into(), "image".into()));
    }
    if head_bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]) {
        return Some(("image/png".into(), "image".into()));
    }
    if head_bytes.len() >= 12 && &head_bytes[0..4] == b"RIFF" && &head_bytes[8..12] == b"WEBP" {
        return Some(("image/webp".into(), "image".into()));
    }
    if head_bytes.starts_with(b"GIF87a") || head_bytes.starts_with(b"GIF89a") {
        return Some(("image/gif".into(), "image".into()));
    }
    // ISO Base Media File Format (HEIC / HEIF / MP4 / MOV)
    if head_bytes.len() >= 12 && &head_bytes[4..8] == b"ftyp" {
        let brand = &head_bytes[8..12];
        if matches!(brand, b"heic" | b"heix" | b"hevc" | b"hevx" | b"mif1" | b"msf1") {
            return Some(("image/heic".into(), "image".into()));
        }
        if matches!(brand, b"qt  ") || ext == "mov" {
            return Some(("video/quicktime".into(), "video".into()));
        }
        return Some(("video/mp4".into(), "video".into()));
    }
    if head_bytes.starts_with(&[0x1A, 0x45, 0xDF, 0xA3]) || ext == "webm" {
        return Some(("video/webm".into(), "video".into()));
    }

    match ext.as_str() {
        "jpg" | "jpeg" => Some(("image/jpeg".into(), "image".into())),
        "png" => Some(("image/png".into(), "image".into())),
        "webp" => Some(("image/webp".into(), "image".into())),
        "gif" => Some(("image/gif".into(), "image".into())),
        "heic" | "heif" => Some(("image/heic".into(), "image".into())),
        "mp4" | "m4v" => Some(("video/mp4".into(), "video".into())),
        "mov" => Some(("video/quicktime".into(), "video".into())),
        "webm" => Some(("video/webm".into(), "video".into())),
        _ => {
            if header_mime.starts_with("image/") {
                Some((header_mime.to_string(), "image".into()))
            } else if header_mime.starts_with("video/") {
                Some((header_mime.to_string(), "video".into()))
            } else {
                None
            }
        }
    }
}

pub fn generate_thumbnail(
    src_path: &Path,
    thumb_path: &Path,
    media_kind: &str,
    mime_type: &str,
    companion_thumb_bytes: Option<&[u8]>,
) -> (Option<i64>, Option<i64>, Option<String>) {
    if let Some(bytes) = companion_thumb_bytes {
        if !bytes.is_empty() {
            if let Ok(img) = image::load_from_memory(bytes) {
                let thumb = img.thumbnail(640, 640);
                if thumb.save_with_format(thumb_path, ImageFormat::WebP).is_ok() {
                    return (
                        Some(img.width() as i64),
                        Some(img.height() as i64),
                        Some(thumb_path.to_string_lossy().to_string()),
                    );
                }
            }
        }
    }

    if media_kind == "image" && mime_type != "image/heic" && mime_type != "image/heif" {
        if let Ok(img) = image::open(src_path) {
            let w = img.width() as i64;
            let h = img.height() as i64;
            let thumb = img.thumbnail(640, 640);
            if thumb.save_with_format(thumb_path, ImageFormat::WebP).is_ok() {
                return (Some(w), Some(h), Some(thumb_path.to_string_lossy().to_string()));
            }
            return (Some(w), Some(h), None);
        }
    }

    if media_kind == "video" {
        // Optional ffmpeg poster frame if ffmpeg is present on PATH
        let tmp_jpg = thumb_path.with_extension("jpg");
        let status = std::process::Command::new("ffmpeg")
            .args([
                "-y",
                "-ss",
                "00:00:01",
                "-i",
                &src_path.to_string_lossy(),
                "-vframes",
                "1",
                "-vf",
                "scale=640:-1",
                &tmp_jpg.to_string_lossy(),
            ])
            .output();
        if let Ok(out) = status {
            if out.status.success() && tmp_jpg.exists() {
                if let Ok(img) = image::open(&tmp_jpg) {
                    let _ = std::fs::remove_file(&tmp_jpg);
                    if img.save_with_format(thumb_path, ImageFormat::WebP).is_ok() {
                        return (
                            Some(img.width() as i64),
                            Some(img.height() as i64),
                            Some(thumb_path.to_string_lossy().to_string()),
                        );
                    }
                }
                let _ = std::fs::remove_file(&tmp_jpg);
            }
        }
    }

    (None, None, None)
}

pub fn resolve_storage_target_for_event(
    state: &AppState,
    event: &EventRow,
) -> Result<Option<(String, String, StorageConfig)>> {
    let row = if let Some(tid) = event.storage_target_id.as_deref() {
        state.db.get_storage_target(tid)?
    } else {
        state.db.get_default_storage_target()?
    };

    if let Some(target) = row {
        let dec = crypto::decrypt_json_secret(&state.config.master_key, &target.config_json_enc)?;
        let cfg: StorageConfig = serde_json::from_str(&dec)?;
        Ok(Some((target.id, target.kind, cfg)))
    } else {
        Ok(None)
    }
}

pub async fn deliver_or_enqueue_media(
    state: &AppState,
    event: &EventRow,
    media: &MediaItemRow,
) -> Result<()> {
    if media.status != "approved" {
        return Ok(());
    }

    let resolved = resolve_storage_target_for_event(state, event)?;
    let (target_id, kind, cfg) = match resolved {
        Some(v) => v,
        None => {
            // Built-in local fallback: ./data/uploads/<EventFolder>/<stored_filename>
            let backend = storage::local::LocalStorage::new(
                &state.config.default_uploads_dir().to_string_lossy(),
            );
            let folder_id = backend
                .ensure_event_folder(&event.folder_name, None)
                .await?;
            let stage_path = media
                .local_stage_path
                .as_deref()
                .ok_or_else(|| anyhow!("staged file missing"))?;
            let uploaded = backend
                .upload_file(
                    &event.folder_name,
                    &folder_id,
                    &media.stored_filename,
                    &media.mime_type,
                    Path::new(stage_path),
                )
                .await?;
            if !event.keep_local_cache {
                let _ = tokio::fs::remove_file(stage_path).await;
            }
            state.db.update_media_sync(
                &media.id,
                "synced",
                Some(&uploaded.remote_file_id),
                None,
                None,
                !event.keep_local_cache,
            )?;
            trigger_webhook_if_configured(state, event, media);
            return Ok(());
        }
    };

    if kind == "local_onedrive" {
        let backend = storage::build_backend(&cfg)?;
        let folder_id = backend
            .ensure_event_folder(&event.folder_name, None)
            .await?;
        let stage_path = media
            .local_stage_path
            .as_deref()
            .ok_or_else(|| anyhow!("staged file missing"))?;
        let uploaded = backend
            .upload_file(
                &event.folder_name,
                &folder_id,
                &media.stored_filename,
                &media.mime_type,
                Path::new(stage_path),
            )
            .await?;
        if !event.keep_local_cache {
            let _ = tokio::fs::remove_file(stage_path).await;
        }
        state.db.update_media_sync(
            &media.id,
            "synced",
            Some(&uploaded.remote_file_id),
            None,
            None,
            !event.keep_local_cache,
        )?;
        info!("copied media {} directly to {}", media.id, uploaded.remote_file_id);
        trigger_webhook_if_configured(state, event, media);
        return Ok(());
    }

    // Cloud backends: enqueue background sync job so guest upload returns immediately
    state
        .db
        .enqueue_sync_job(&media.id, &event.id, &target_id)?;
    state.sync_notify.notify_one();
    trigger_webhook_if_configured(state, event, media);
    Ok(())
}

pub async fn fetch_media_bytes(
    state: &AppState,
    event: &EventRow,
    media: &MediaItemRow,
) -> Result<Vec<u8>> {
    if let Some(local) = media.local_stage_path.as_deref() {
        let p = PathBuf::from(local);
        if p.exists() {
            return tokio::fs::read(&p)
                .await
                .with_context(|| format!("failed reading cached media {}", p.display()));
        }
    }

    let remote_id = media.remote_file_id.as_deref().unwrap_or("");
    if let Some((_, _, cfg)) = resolve_storage_target_for_event(state, event)? {
        let backend = storage::build_backend(&cfg)?;
        return backend
            .download_bytes(&event.folder_name, &media.stored_filename, remote_id)
            .await;
    }

    let fallback = storage::local::LocalStorage::new(
        &state.config.default_uploads_dir().to_string_lossy(),
    );
    fallback
        .download_bytes(&event.folder_name, &media.stored_filename, remote_id)
        .await
}

pub async fn delete_remote_media_if_requested(
    state: &AppState,
    event: &EventRow,
    media: &MediaItemRow,
) -> Result<()> {
    let remote_id = media.remote_file_id.as_deref().unwrap_or("");
    if remote_id.is_empty() {
        return Ok(());
    }
    if let Some((_, _, cfg)) = resolve_storage_target_for_event(state, event)? {
        let backend = storage::build_backend(&cfg)?;
        backend
            .delete_file(&event.folder_name, &media.stored_filename, remote_id)
            .await?;
    } else {
        let fallback = storage::local::LocalStorage::new(
            &state.config.default_uploads_dir().to_string_lossy(),
        );
        fallback
            .delete_file(&event.folder_name, &media.stored_filename, remote_id)
            .await?;
    }
    Ok(())
}

fn trigger_webhook_if_configured(state: &AppState, event: &EventRow, media: &MediaItemRow) {
    let url = event
        .webhook_url
        .clone()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| state.config.webhook_url.clone());
    let Some(webhook_url) = url else {
        return;
    };
    let client = state.http.clone();
    let payload = serde_json::json!({
        "event_id": event.id,
        "event_name": event.name,
        "event_slug": event.slug,
        "folder_name": event.folder_name,
        "media_id": media.id,
        "filename": media.original_filename,
        "stored_filename": media.stored_filename,
        "media_kind": media.media_kind,
        "size_bytes": media.size_bytes,
        "guest_name": media.guest_name,
        "created_at": media.created_at,
    });
    tokio::spawn(async move {
        if let Err(e) = client.post(&webhook_url).json(&payload).send().await {
            warn!("webhook notification failed: {e}");
        }
    });
}
