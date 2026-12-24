use crate::{
    auth, crypto,
    db::MediaItemRow,
    media,
    state::AppState,
    storage,
};
use axum::{
    Json,
    extract::{Multipart, Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use tokio::io::AsyncWriteExt;

#[derive(Deserialize)]
pub struct VerifyCodeReq {
    pub access_code: String,
}

pub async fn get_public_event(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    headers: HeaderMap,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_slug(&slug) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event folder not found" })),
        )
            .into_response();
    };

    let is_expired = ev
        .expires_at
        .as_deref()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt < chrono::Utc::now())
        .unwrap_or(false);

    let unlocked = if ev.has_access_code {
        auth::verify_guest_token(&state.config.master_key, &slug, &headers)
    } else {
        true
    };

    let view_url = if ev.allow_guest_view && !ev.view_token.is_empty() {
        Some(format!("/v/{}", ev.view_token))
    } else {
        None
    };

    Json(serde_json::json!({
        "name": ev.name,
        "slug": ev.slug,
        "description": ev.description,
        "allow_videos": ev.allow_videos,
        "max_file_size_mb": ev.max_file_size_mb,
        "has_access_code": ev.has_access_code,
        "unlocked": unlocked,
        "is_active": ev.is_active,
        "is_expired": is_expired,
        "accent_color": ev.accent_color,
        "moderation_mode": ev.moderation_mode,
        "allow_guest_view": ev.allow_guest_view,
        "allow_guest_download": ev.allow_guest_download,
        "view_url": view_url,
    }))
    .into_response()
}

pub async fn verify_event_code(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Json(body): Json<VerifyCodeReq>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_slug(&slug) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event not found" })),
        )
            .into_response();
    };

    if let Some(hash) = ev.access_code_hash.as_deref() {
        if !crypto::verify_password(body.access_code.trim(), hash) {
            return (
                StatusCode::FORBIDDEN,
                Json(serde_json::json!({ "error": "Incorrect event access code" })),
            )
                .into_response();
        }
    }

    let Ok(token) = crypto::sign_token(&state.config.master_key, &format!("guest:{slug}"), 86400 * 7) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let cookie = format!(
        "safeshare_guest_{slug}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}",
        86400 * 7
    );
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(serde_json::json!({ "ok": true, "token": token })),
    )
        .into_response()
}

pub async fn upload_guest_media(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_slug(&slug) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event folder not found" })),
        )
            .into_response();
    };

    if !ev.is_active {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "Uploads are paused for this event" })),
        )
            .into_response();
    }

    let is_expired = ev
        .expires_at
        .as_deref()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|dt| dt < chrono::Utc::now())
        .unwrap_or(false);
    if is_expired {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "This event upload link has expired" })),
        )
            .into_response();
    }

    if ev.has_access_code && !auth::verify_guest_token(&state.config.master_key, &slug, &headers) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Event access code required" })),
        )
            .into_response();
    }

    if let Some(limit) = ev.max_uploads_per_event {
        if let Ok((total, _, _)) = state.db.count_event_media(&ev.id) {
            if total >= limit {
                return (
                    StatusCode::FORBIDDEN,
                    Json(serde_json::json!({ "error": "Upload limit reached for this event" })),
                )
                    .into_response();
            }
        }
    }

    let mut guest_name = String::new();
    let mut companion_thumb: Option<Vec<u8>> = None;
    let mut uploaded_tmp: Option<(std::path::PathBuf, String, String, u64, String, Vec<u8>)> = None;

    let max_bytes = (ev.max_file_size_mb.max(1) as u64) * 1024 * 1024;

    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(e) => {
                cleanup_tmp(&uploaded_tmp);
                return (
                    StatusCode::BAD_REQUEST,
                    Json(serde_json::json!({ "error": format!("Malformed upload stream: {e}") })),
                )
                    .into_response();
            }
        };

        let field_name = field.name().unwrap_or("").to_string();
        if field_name == "guest_name" {
            if let Ok(txt) = field.text().await {
                guest_name = txt.trim().chars().take(80).collect();
            }
            continue;
        }
        if field_name == "thumbnail" {
            if let Ok(bytes) = field.bytes().await {
                if bytes.len() <= 2 * 1024 * 1024 {
                    companion_thumb = Some(bytes.to_vec());
                }
            }
            continue;
        }
        if field_name == "file" {
            let orig_name = field.file_name().unwrap_or("photo.jpg").to_string();
            let content_type = field
                .content_type()
                .unwrap_or("application/octet-stream")
                .to_string();

            let tmp_name = format!("tmp_{}", uuid::Uuid::new_v4());
            let tmp_path = state.config.stage_dir().join(tmp_name);
            let mut file = match tokio::fs::File::create(&tmp_path).await {
                Ok(f) => f,
                Err(e) => {
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(serde_json::json!({ "error": format!("Temp file error: {e}") })),
                    )
                        .into_response();
                }
            };

            let mut hasher = Sha256::new();
            let mut total_size: u64 = 0;
            let mut head = Vec::with_capacity(64);
            let mut field = field;

            while let Some(chunk_res) = field.chunk().await.transpose() {
                let chunk = match chunk_res {
                    Ok(c) => c,
                    Err(e) => {
                        let _ = tokio::fs::remove_file(&tmp_path).await;
                        return (
                            StatusCode::BAD_REQUEST,
                            Json(serde_json::json!({ "error": format!("Upload interrupted: {e}") })),
                        )
                            .into_response();
                    }
                };
                total_size += chunk.len() as u64;
                if total_size > max_bytes {
                    let _ = tokio::fs::remove_file(&tmp_path).await;
                    return (
                        StatusCode::PAYLOAD_TOO_LARGE,
                        Json(serde_json::json!({
                            "error": format!("File exceeds {} MB event limit", ev.max_file_size_mb)
                        })),
                    )
                        .into_response();
                }
                if head.len() < 64 {
                    let take = (64 - head.len()).min(chunk.len());
                    head.extend_from_slice(&chunk[..take]);
                }
                hasher.update(&chunk);
                if let Err(e) = file.write_all(&chunk).await {
                    let _ = tokio::fs::remove_file(&tmp_path).await;
                    return (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        Json(serde_json::json!({ "error": format!("Disk write error: {e}") })),
                    )
                        .into_response();
                }
            }
            let _ = file.flush().await;
            let sha_hex = hex::encode(hasher.finalize());
            uploaded_tmp = Some((tmp_path, orig_name, content_type, total_size, sha_hex, head));
        }
    }

    let Some((tmp_path, orig_name, content_type, size_bytes, sha_hex, head)) = uploaded_tmp else {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "No file provided in upload" })),
        )
            .into_response();
    };

    if size_bytes == 0 {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Empty file rejected" })),
        )
            .into_response();
    }

    let Some((mime_type, media_kind)) = media::classify_media(&orig_name, &content_type, &head) else {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return (
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Json(serde_json::json!({ "error": "Unsupported file type (images & videos only)" })),
        )
            .into_response();
    };

    if media_kind == "video" && !ev.allow_videos {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "Video uploads are disabled for this event" })),
        )
            .into_response();
    }

    let is_dup = state
        .db
        .has_duplicate_hash(&ev.id, &sha_hex)
        .unwrap_or(false);
    if is_dup && ev.duplicate_mode == "reject" {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return (
            StatusCode::OK,
            Json(serde_json::json!({
                "status": "duplicate",
                "filename": orig_name,
                "message": "Duplicate photo skipped"
            })),
        )
            .into_response();
    }

    let media_id = uuid::Uuid::new_v4().to_string();
    let safe_orig = storage::sanitize_filename(&orig_name);
    let ts_prefix = chrono::Utc::now().format("%Y%m%d_%H%M%S").to_string();
    let short_id = &media_id[..8];
    let stored_filename = format!("{ts_prefix}_{short_id}_{safe_orig}");

    let event_stage_dir = state
        .config
        .stage_dir()
        .join(storage::sanitize_folder_name(&ev.folder_name));
    if let Err(e) = tokio::fs::create_dir_all(&event_stage_dir).await {
        let _ = tokio::fs::remove_file(&tmp_path).await;
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("Stage directory error: {e}") })),
        )
            .into_response();
    }
    let staged_path = event_stage_dir.join(&stored_filename);
    if let Err(e) = tokio::fs::rename(&tmp_path, &staged_path).await {
        let _ = tokio::fs::copy(&tmp_path, &staged_path).await;
        let _ = tokio::fs::remove_file(&tmp_path).await;
        if !staged_path.exists() {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": format!("Failed staging upload: {e}") })),
            )
                .into_response();
        }
    }

    let thumb_path = state.config.thumbs_dir().join(format!("{media_id}.webp"));
    let staged_clone = staged_path.clone();
    let thumb_clone = thumb_path.clone();
    let kind_clone = media_kind.clone();
    let mime_clone = mime_type.clone();
    let (width, height, thumb_saved) = tokio::task::spawn_blocking(move || {
        media::generate_thumbnail(
            &staged_clone,
            &thumb_clone,
            &kind_clone,
            &mime_clone,
            companion_thumb.as_deref(),
        )
    })
    .await
    .unwrap_or((None, None, None));

    let initial_status = if ev.moderation_mode == "require_approval" {
        "pending"
    } else {
        "approved"
    };

    let item = MediaItemRow {
        id: media_id.clone(),
        event_id: ev.id.clone(),
        original_filename: safe_orig.clone(),
        stored_filename,
        mime_type,
        media_kind,
        size_bytes: size_bytes as i64,
        sha256_hash: sha_hex,
        guest_name,
        width,
        height,
        local_stage_path: Some(staged_path.to_string_lossy().to_string()),
        thumbnail_path: thumb_saved,
        status: initial_status.to_string(),
        is_favorite: false,
        is_duplicate: is_dup,
        sync_status: "pending".to_string(),
        remote_file_id: None,
        remote_web_url: None,
        sync_error: None,
        created_at: chrono::Utc::now().to_rfc3339(),
    };

    if let Err(e) = state.db.insert_media_item(&item) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("Database error: {e}") })),
        )
            .into_response();
    }

    if initial_status == "approved" {
        if let Err(e) = media::deliver_or_enqueue_media(&state, &ev, &item).await {
            let _ = state.db.update_media_sync(
                &item.id,
                "failed",
                None,
                None,
                Some(&format!("{e:#}")),
                false,
            );
        }
    }

    // Blind response: NEVER return other guests' photos or folder paths
    (
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": item.id,
            "filename": safe_orig,
            "status": if is_dup { "uploaded_duplicate" } else { "uploaded" },
            "moderation_status": initial_status
        })),
    )
        .into_response()
}

fn cleanup_tmp(uploaded: &Option<(std::path::PathBuf, String, String, u64, String, Vec<u8>)>) {
    if let Some((p, _, _, _, _, _)) = uploaded {
        let _ = std::fs::remove_file(p);
    }
}
