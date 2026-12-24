use crate::{media, state::AppState};
use axum::{
    Json,
    extract::{Path, State},
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};

pub async fn list_view_media(
    State(state): State<AppState>,
    Path(view_token): Path<String>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_view_token(&view_token) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Gallery not found" })),
        )
            .into_response();
    };

    if !ev.allow_guest_view {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "Guest gallery viewing is disabled for this event" })),
        )
            .into_response();
    }

    let items = state
        .db
        .list_media_for_event(&ev.id, Some("approved"), false)
        .unwrap_or_default();

    let mapped: Vec<_> = items
        .into_iter()
        .map(|m| {
            let thumb_url = format!("/api/v/{view_token}/media/{}/thumb", m.id);
            let download_url = if ev.allow_guest_download {
                Some(format!("/api/v/{view_token}/media/{}/download", m.id))
            } else {
                None
            };
            serde_json::json!({
                "id": m.id,
                "original_filename": m.original_filename,
                "media_kind": m.media_kind,
                "size_bytes": m.size_bytes,
                "guest_name": m.guest_name,
                "has_thumb": m.thumbnail_path.is_some(),
                "created_at": m.created_at,
                "thumb_url": thumb_url,
                "download_url": download_url,
            })
        })
        .collect();

    Json(serde_json::json!({
        "event": {
            "name": ev.name,
            "slug": ev.slug,
            "description": ev.description,
            "accent_color": ev.accent_color,
            "allow_guest_download": ev.allow_guest_download,
            "is_active": ev.is_active,
            "upload_url": format!("/e/{}", ev.slug),
        },
        "items": mapped
    }))
    .into_response()
}

pub async fn serve_view_thumb(
    State(state): State<AppState>,
    Path((view_token, media_id)): Path<(String, String)>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_view_token(&view_token) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !ev.allow_guest_view {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Ok(Some(item)) = state.db.get_media_item(&media_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if item.event_id != ev.id || item.status != "approved" {
        return StatusCode::NOT_FOUND.into_response();
    }

    // Serve strictly from cached thumbnail on disk (never hits GDrive/OneDrive APIs per thumbnail)
    if let Some(tp) = item.thumbnail_path.as_deref() {
        if let Ok(bytes) = tokio::fs::read(tp).await {
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "image/webp".to_string()),
                    (header::CACHE_CONTROL, "public, max-age=86400".to_string()),
                ],
                bytes,
            )
                .into_response();
        }
    }
    StatusCode::NOT_FOUND.into_response()
}

pub async fn download_view_media(
    State(state): State<AppState>,
    Path((view_token, media_id)): Path<(String, String)>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_view_token(&view_token) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if !ev.allow_guest_view || !ev.allow_guest_download {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "Downloads are disabled for guests" })),
        )
            .into_response();
    }
    let Ok(Some(item)) = state.db.get_media_item(&media_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    if item.event_id != ev.id || item.status != "approved" {
        return StatusCode::NOT_FOUND.into_response();
    }

    match media::fetch_media_bytes(&state, &ev, &item).await {
        Ok(bytes) => (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, item.mime_type),
                (
                    header::CONTENT_DISPOSITION,
                    format!("attachment; filename=\"{}\"", item.original_filename),
                ),
            ],
            bytes,
        )
            .into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("Download failed: {e}") })),
        )
            .into_response(),
    }
}
