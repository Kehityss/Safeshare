use crate::{
    auth::{AdminSession, extract_admin_token},
    crypto, media,
    state::AppState,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct ListMediaQuery {
    pub status: Option<String>,
    pub favorites: Option<bool>,
}

#[derive(Deserialize)]
pub struct DeleteMediaQuery {
    pub delete_remote: Option<bool>,
}

#[derive(Deserialize)]
pub struct MediaAccessQuery {
    pub wall_token: Option<String>,
}

pub async fn list_event_media(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(event_id): Path<String>,
    Query(q): Query<ListMediaQuery>,
) -> Response {
    let Ok(items) = state.db.list_media_for_event(
        &event_id,
        q.status.as_deref(),
        q.favorites.unwrap_or(false),
    ) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let mapped: Vec<_> = items
        .into_iter()
        .map(|m| {
            serde_json::json!({
                "id": m.id,
                "event_id": m.event_id,
                "original_filename": m.original_filename,
                "stored_filename": m.stored_filename,
                "mime_type": m.mime_type,
                "media_kind": m.media_kind,
                "size_bytes": m.size_bytes,
                "sha256_hash": m.sha256_hash,
                "guest_name": m.guest_name,
                "width": m.width,
                "height": m.height,
                "has_thumb": m.thumbnail_path.is_some(),
                "has_local_cache": m.local_stage_path.as_deref().map(|p| std::path::Path::new(p).exists()).unwrap_or(false),
                "status": m.status,
                "is_favorite": m.is_favorite,
                "is_duplicate": m.is_duplicate,
                "sync_status": m.sync_status,
                "remote_file_id": m.remote_file_id,
                "remote_web_url": m.remote_web_url,
                "sync_error": m.sync_error,
                "created_at": m.created_at,
                "thumb_url": format!("/api/media/{}/thumb", m.id),
                "file_url": format!("/api/media/{}/file", m.id),
            })
        })
        .collect();
    Json(serde_json::json!({ "items": mapped })).into_response()
}

pub async fn approve_media(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    let Ok(Some(mut item)) = state.db.get_media_item(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(Some(ev)) = state.db.get_event_by_id(&item.event_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if let Err(e) = state.db.update_media_status(&id, "approved") {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }
    item.status = "approved".to_string();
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
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn reject_media(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    if state.db.update_media_status(&id, "rejected").is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

#[derive(Deserialize)]
pub struct FavoriteReq {
    pub is_favorite: bool,
}

pub async fn toggle_favorite(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Json(body): Json<FavoriteReq>,
) -> Response {
    if state.db.set_media_favorite(&id, body.is_favorite).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({ "ok": true, "is_favorite": body.is_favorite })).into_response()
}

pub async fn delete_media(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Query(q): Query<DeleteMediaQuery>,
) -> Response {
    let Ok(Some(item)) = state.db.get_media_item(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if q.delete_remote.unwrap_or(false) {
        if let Ok(Some(ev)) = state.db.get_event_by_id(&item.event_id) {
            let _ = media::delete_remote_media_if_requested(&state, &ev, &item).await;
        }
    }
    if let Some(stage) = item.local_stage_path.as_deref() {
        let _ = tokio::fs::remove_file(stage).await;
    }
    if let Some(thumb) = item.thumbnail_path.as_deref() {
        let _ = tokio::fs::remove_file(thumb).await;
    }
    if state.db.delete_media_item(&id).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

async fn authorize_media_access(
    state: &AppState,
    headers: &HeaderMap,
    q: &MediaAccessQuery,
    media_status: &str,
    event_wall_token: &str,
) -> bool {
    if let Some(tok) = extract_admin_token(headers) {
        if let Some(sub) = crypto::verify_token(&state.config.master_key, &tok) {
            if sub.starts_with("admin:") {
                return true;
            }
        }
    }
    if media_status == "approved" {
        if let Some(wt) = q.wall_token.as_deref() {
            if wt == event_wall_token {
                return true;
            }
        }
    }
    false
}

pub async fn serve_thumb(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<MediaAccessQuery>,
    headers: HeaderMap,
) -> Response {
    let Ok(Some(item)) = state.db.get_media_item(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(Some(ev)) = state.db.get_event_by_id(&item.event_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !authorize_media_access(&state, &headers, &q, &item.status, &ev.wall_token).await {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    if let Some(tp) = item.thumbnail_path.as_deref() {
        if let Ok(bytes) = tokio::fs::read(tp).await {
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "image/webp".to_string()),
                    (header::CACHE_CONTROL, "private, max-age=86400".to_string()),
                ],
                bytes,
            )
                .into_response();
        }
    }
    StatusCode::NOT_FOUND.into_response()
}

pub async fn serve_file(
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<MediaAccessQuery>,
    headers: HeaderMap,
) -> Response {
    let Ok(Some(item)) = state.db.get_media_item(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(Some(ev)) = state.db.get_event_by_id(&item.event_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !authorize_media_access(&state, &headers, &q, &item.status, &ev.wall_token).await {
        return StatusCode::UNAUTHORIZED.into_response();
    }

    match media::fetch_media_bytes(&state, &ev, &item).await {
        Ok(bytes) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, item.mime_type.clone()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("inline; filename=\"{}\"", item.original_filename),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("Unable to load file: {e}") })),
        )
            .into_response(),
    }
}
