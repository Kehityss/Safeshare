use crate::{
    auth::AdminSession,
    crypto,
    db::EventRow,
    media,
    state::AppState,
    storage,
};
use axum::{
    Json,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
};
use image::{ImageBuffer, Rgb};
use qrcode::{Color, QrCode};
use serde::Deserialize;
use std::io::Write;
use tokio_util::io::ReaderStream;

#[derive(Deserialize)]
pub struct CreateEventReq {
    pub name: String,
    pub slug: Option<String>,
    pub folder_name: Option<String>,
    pub description: Option<String>,
    pub storage_target_id: Option<String>,
    pub storage_connection_id: Option<String>,
    pub destination_folder_id: Option<String>,
    pub destination_folder_name: Option<String>,
    pub access_code: Option<String>,
    pub moderation_mode: Option<String>,
    pub duplicate_mode: Option<String>,
    pub allow_videos: Option<bool>,
    pub max_file_size_mb: Option<i64>,
    pub max_uploads_per_event: Option<i64>,
    pub expires_at: Option<String>,
    pub keep_local_cache: Option<bool>,
    pub allow_guest_view: Option<bool>,
    pub allow_guest_download: Option<bool>,
    pub accent_color: Option<String>,
    pub webhook_url: Option<String>,
}

#[derive(Deserialize)]
pub struct UpdateEventReq {
    pub name: Option<String>,
    pub folder_name: Option<String>,
    pub description: Option<String>,
    pub storage_target_id: Option<String>,
    pub clear_storage_target: Option<bool>,
    pub storage_connection_id: Option<String>,
    pub clear_storage_connection: Option<bool>,
    pub destination_folder_id: Option<String>,
    pub destination_folder_name: Option<String>,
    pub access_code: Option<String>,
    pub clear_access_code: Option<bool>,
    pub moderation_mode: Option<String>,
    pub duplicate_mode: Option<String>,
    pub allow_videos: Option<bool>,
    pub max_file_size_mb: Option<i64>,
    pub max_uploads_per_event: Option<i64>,
    pub clear_max_uploads: Option<bool>,
    pub expires_at: Option<String>,
    pub clear_expires_at: Option<bool>,
    pub keep_local_cache: Option<bool>,
    pub allow_guest_view: Option<bool>,
    pub allow_guest_download: Option<bool>,
    pub accent_color: Option<String>,
    pub is_active: Option<bool>,
    pub webhook_url: Option<String>,
}

#[derive(Deserialize)]
pub struct DeleteEventQuery {
    pub delete_remote: Option<bool>,
}

#[derive(Deserialize)]
pub struct QrQuery {
    pub format: Option<String>,
    pub color: Option<String>,
}

#[derive(Deserialize)]
pub struct ZipQuery {
    pub scope: Option<String>,
}

#[derive(Deserialize)]
pub struct WallQuery {
    pub token: Option<String>,
}

fn serialize_event_with_stats(state: &AppState, ev: &EventRow) -> serde_json::Value {
    let (total, pending, bytes) = state.db.count_event_media(&ev.id).unwrap_or((0, 0, 0));
    let target_name = if let Some(cid) = ev.storage_connection_id.as_deref() {
        state.db.get_storage_connection(cid).ok().flatten().map(|c| {
            let label = ev
                .destination_folder_name
                .as_deref()
                .filter(|s| !s.is_empty())
                .unwrap_or(&c.account_email);
            serde_json::json!({ "id": c.id, "name": label, "kind": c.provider })
        })
    } else {
        ev.storage_target_id
            .as_deref()
            .and_then(|id| state.db.get_storage_target(id).ok().flatten())
            .or_else(|| state.db.get_default_storage_target().ok().flatten())
            .map(|t| serde_json::json!({ "id": t.id, "name": t.name, "kind": t.kind }))
    };

    let base = state.config.public_url.trim_end_matches('/');
    serde_json::json!({
        "id": ev.id,
        "name": ev.name,
        "slug": ev.slug,
        "folder_name": ev.folder_name,
        "description": ev.description,
        "storage_target_id": ev.storage_target_id,
        "storage_connection_id": ev.storage_connection_id,
        "destination_folder_id": ev.destination_folder_id,
        "destination_folder_name": ev.destination_folder_name,
        "resolved_storage": target_name,
        "has_access_code": ev.has_access_code,
        "moderation_mode": ev.moderation_mode,
        "duplicate_mode": ev.duplicate_mode,
        "allow_videos": ev.allow_videos,
        "max_file_size_mb": ev.max_file_size_mb,
        "max_uploads_per_event": ev.max_uploads_per_event,
        "expires_at": ev.expires_at,
        "keep_local_cache": ev.keep_local_cache,
        "allow_guest_view": ev.allow_guest_view,
        "allow_guest_download": ev.allow_guest_download,
        "view_token": ev.view_token,
        "wall_token": ev.wall_token,
        "accent_color": ev.accent_color,
        "is_active": ev.is_active,
        "webhook_url": ev.webhook_url,
        "created_at": ev.created_at,
        "share_url": format!("{base}/e/{}", ev.slug),
        "view_url": format!("{base}/v/{}", ev.view_token),
        "wall_url": format!("{base}/wall/{}?token={}", ev.slug, ev.wall_token),
        "stats": {
            "total_media": total,
            "pending_media": pending,
            "total_bytes": bytes
        }
    })
}

pub async fn list_events(State(state): State<AppState>, _session: AdminSession) -> Response {
    let Ok(events) = state.db.list_events() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let items: Vec<_> = events
        .iter()
        .map(|ev| serialize_event_with_stats(&state, ev))
        .collect();
    Json(serde_json::json!({ "events": items })).into_response()
}

pub async fn get_event(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_id(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event not found" })),
        )
            .into_response();
    };
    Json(serde_json::json!({ "event": serialize_event_with_stats(&state, &ev) })).into_response()
}

pub async fn create_event(
    State(state): State<AppState>,
    _session: AdminSession,
    Json(body): Json<CreateEventReq>,
) -> Response {
    let name = body.name.trim();
    if name.is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Event name is required" })),
        )
            .into_response();
    }

    let mut slug = storage::sanitize_slug(body.slug.as_deref().unwrap_or(name));
    if state.db.get_event_by_slug(&slug).ok().flatten().is_some() {
        slug = format!("{slug}-{}", &crypto::random_hex(2));
    }
    let folder_name = storage::sanitize_folder_name(body.folder_name.as_deref().unwrap_or(name));

    let access_code_hash = body
        .access_code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|code| crypto::hash_password(code).ok());

    let ev = EventRow {
        id: uuid::Uuid::new_v4().to_string(),
        name: name.to_string(),
        slug,
        folder_name,
        description: body.description.unwrap_or_default().trim().to_string(),
        storage_target_id: body.storage_target_id.filter(|s| !s.trim().is_empty()),
        storage_connection_id: body.storage_connection_id.filter(|s| !s.trim().is_empty()),
        destination_folder_id: body.destination_folder_id.filter(|s| !s.trim().is_empty()),
        destination_folder_name: body.destination_folder_name.filter(|s| !s.trim().is_empty()),
        has_access_code: access_code_hash.is_some(),
        access_code_hash,
        moderation_mode: body
            .moderation_mode
            .filter(|m| m == "auto_approve" || m == "require_approval")
            .unwrap_or_else(|| "auto_approve".into()),
        duplicate_mode: body
            .duplicate_mode
            .filter(|m| m == "flag" || m == "reject")
            .unwrap_or_else(|| "flag".into()),
        allow_videos: body.allow_videos.unwrap_or(true),
        max_file_size_mb: body.max_file_size_mb.unwrap_or(100).clamp(1, 2048),
        max_uploads_per_event: body.max_uploads_per_event.filter(|n| *n > 0),
        expires_at: body.expires_at.filter(|s| !s.trim().is_empty()),
        keep_local_cache: body.keep_local_cache.unwrap_or(true),
        allow_guest_view: body.allow_guest_view.unwrap_or(false),
        allow_guest_download: body.allow_guest_download.unwrap_or(false),
        view_token: crypto::random_hex(16),
        wall_token: crypto::random_hex(16),
        accent_color: body
            .accent_color
            .filter(|c| c.starts_with('#') && c.len() == 7)
            .unwrap_or_else(|| "#007AFF".into()),
        is_active: true,
        webhook_url: body.webhook_url.filter(|s| !s.trim().is_empty()),
        remote_folder_id: None,
        created_at: chrono::Utc::now().to_rfc3339(),
    };

    if let Err(e) = state.db.insert_event(&ev) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("Failed to create event: {e}") })),
        )
            .into_response();
    }

    // Eagerly create the event folder inside local/OneDrive or cloud backend if ready
    if let Ok(Some((_, _, cfg))) = media::resolve_storage_target_for_event(&state, &ev) {
        if let Ok(backend) = storage::build_backend(&cfg) {
            if let Ok(fid) = backend.ensure_event_folder(&ev.folder_name, None).await {
                let _ = state.db.set_event_remote_folder_id(&ev.id, &fid);
            }
        }
    } else {
        let fallback = storage::local::LocalStorage::new(
            &state.config.default_uploads_dir().to_string_lossy(),
        );
        let _ = storage::StorageBackend::ensure_event_folder(&fallback, &ev.folder_name, None).await;
    }

    (
        StatusCode::CREATED,
        Json(serde_json::json!({ "event": serialize_event_with_stats(&state, &ev) })),
    )
        .into_response()
}

pub async fn update_event(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Json(body): Json<UpdateEventReq>,
) -> Response {
    let Ok(Some(mut ev)) = state.db.get_event_by_id(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event not found" })),
        )
            .into_response();
    };

    if let Some(name) = body.name.filter(|s| !s.trim().is_empty()) {
        ev.name = name.trim().to_string();
    }
    if let Some(folder) = body.folder_name.filter(|s| !s.trim().is_empty()) {
        let sanitized = storage::sanitize_folder_name(&folder);
        if sanitized != ev.folder_name {
            ev.folder_name = sanitized;
            ev.remote_folder_id = None;
        }
    }
    if let Some(desc) = body.description {
        ev.description = desc.trim().to_string();
    }
    if body.clear_storage_target.unwrap_or(false) {
        ev.storage_target_id = None;
        ev.remote_folder_id = None;
    } else if let Some(tid) = body.storage_target_id {
        let next = if tid.trim().is_empty() { None } else { Some(tid) };
        if next != ev.storage_target_id {
            ev.storage_target_id = next;
            ev.remote_folder_id = None;
        }
    }
    if body.clear_storage_connection.unwrap_or(false) {
        ev.storage_connection_id = None;
        ev.destination_folder_id = None;
        ev.destination_folder_name = None;
        ev.remote_folder_id = None;
    } else if let Some(cid) = body.storage_connection_id {
        let next = if cid.trim().is_empty() { None } else { Some(cid) };
        if next != ev.storage_connection_id {
            ev.storage_connection_id = next;
            ev.remote_folder_id = None;
        }
    }
    if let Some(fid) = body.destination_folder_id {
        let next = if fid.trim().is_empty() { None } else { Some(fid) };
        if next != ev.destination_folder_id {
            ev.destination_folder_id = next;
            ev.remote_folder_id = None;
        }
    }
    if let Some(fname) = body.destination_folder_name {
        ev.destination_folder_name = if fname.trim().is_empty() { None } else { Some(fname) };
    }
    if let Some(agv) = body.allow_guest_view {
        ev.allow_guest_view = agv;
    }
    if let Some(agd) = body.allow_guest_download {
        ev.allow_guest_download = agd;
    }
    if body.clear_access_code.unwrap_or(false) {
        ev.access_code_hash = None;
        ev.has_access_code = false;
    } else if let Some(code) = body.access_code.filter(|s| !s.trim().is_empty()) {
        ev.access_code_hash = crypto::hash_password(code.trim()).ok();
        ev.has_access_code = ev.access_code_hash.is_some();
    }
    if let Some(mm) = body.moderation_mode.filter(|m| m == "auto_approve" || m == "require_approval") {
        ev.moderation_mode = mm;
    }
    if let Some(dm) = body.duplicate_mode.filter(|m| m == "flag" || m == "reject") {
        ev.duplicate_mode = dm;
    }
    if let Some(av) = body.allow_videos {
        ev.allow_videos = av;
    }
    if let Some(mb) = body.max_file_size_mb {
        ev.max_file_size_mb = mb.clamp(1, 2048);
    }
    if body.clear_max_uploads.unwrap_or(false) {
        ev.max_uploads_per_event = None;
    } else if let Some(max_up) = body.max_uploads_per_event {
        ev.max_uploads_per_event = if max_up > 0 { Some(max_up) } else { None };
    }
    if body.clear_expires_at.unwrap_or(false) {
        ev.expires_at = None;
    } else if let Some(exp) = body.expires_at {
        ev.expires_at = if exp.trim().is_empty() { None } else { Some(exp) };
    }
    if let Some(klc) = body.keep_local_cache {
        ev.keep_local_cache = klc;
    }
    if let Some(ac) = body.accent_color.filter(|c| c.starts_with('#') && c.len() == 7) {
        ev.accent_color = ac;
    }
    if let Some(active) = body.is_active {
        ev.is_active = active;
    }
    if let Some(wh) = body.webhook_url {
        ev.webhook_url = if wh.trim().is_empty() { None } else { Some(wh.trim().to_string()) };
    }

    if let Err(e) = state.db.update_event(&ev) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }

    Json(serde_json::json!({ "event": serialize_event_with_stats(&state, &ev) })).into_response()
}

pub async fn delete_event(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Query(q): Query<DeleteEventQuery>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_id(&id) else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": "Event not found" })),
        )
            .into_response();
    };
    let items = state
        .db
        .list_media_for_event(&ev.id, Some("all"), false)
        .unwrap_or_default();

    let delete_remote = q.delete_remote.unwrap_or(false);
    for item in &items {
        if delete_remote {
            let _ = media::delete_remote_media_if_requested(&state, &ev, item).await;
        }
        if let Some(stage) = item.local_stage_path.as_deref() {
            let _ = tokio::fs::remove_file(stage).await;
        }
        if let Some(thumb) = item.thumbnail_path.as_deref() {
            let _ = tokio::fs::remove_file(thumb).await;
        }
    }

    if let Err(e) = state.db.delete_event(&ev.id) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }

    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn event_qr(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Query(q): Query<QrQuery>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_id(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let share_url = format!(
        "{}/e/{}",
        state.config.public_url.trim_end_matches('/'),
        ev.slug
    );
    let Ok(code) = QrCode::new(share_url.as_bytes()) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let format = q.format.as_deref().unwrap_or("svg").to_ascii_lowercase();
    if format == "png" {
        let fg = parse_hex_rgb(q.color.as_deref().unwrap_or(&ev.accent_color))
            .unwrap_or([15, 23, 42]);
        let width = code.width();
        let quiet = 4usize;
        let scale = 16usize;
        let img_dim = ((width + quiet * 2) * scale) as u32;
        let mut img: ImageBuffer<Rgb<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(img_dim, img_dim, Rgb([255, 255, 255]));
        for y in 0..width {
            for x in 0..width {
                if code[(x, y)] == Color::Dark {
                    for dy in 0..scale {
                        for dx in 0..scale {
                            let px = ((x + quiet) * scale + dx) as u32;
                            let py = ((y + quiet) * scale + dy) as u32;
                            img.put_pixel(px, py, Rgb(fg));
                        }
                    }
                }
            }
        }
        let mut png_bytes = Vec::new();
        if image::DynamicImage::ImageRgb8(img)
            .write_to(
                &mut std::io::Cursor::new(&mut png_bytes),
                image::ImageFormat::Png,
            )
            .is_err()
        {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
        return (
            StatusCode::OK,
            [
                (header::CONTENT_TYPE, "image/png".to_string()),
                (
                    header::CONTENT_DISPOSITION,
                    format!("inline; filename=\"{}-qr.png\"", ev.slug),
                ),
            ],
            png_bytes,
        )
            .into_response();
    }

    let dark_hex = q.color.as_deref().unwrap_or("#0F172A");
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(320, 320)
        .dark_color(qrcode::render::svg::Color(dark_hex))
        .light_color(qrcode::render::svg::Color("#FFFFFF"))
        .build();
    (
        StatusCode::OK,
        [(header::CONTENT_TYPE, "image/svg+xml".to_string())],
        svg,
    )
        .into_response()
}

pub async fn download_event_zip(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
    Query(q): Query<ZipQuery>,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_id(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let scope = q.scope.as_deref().unwrap_or("approved");
    let (status_filter, favorites_only) = match scope {
        "favorites" => (Some("approved"), true),
        "all" => (Some("all"), false),
        _ => (Some("approved"), false),
    };
    let items = state
        .db
        .list_media_for_event(&ev.id, status_filter, favorites_only)
        .unwrap_or_default();

    let tmp_zip_path = state
        .config
        .stage_dir()
        .join(format!("zip_{}_{}.zip", ev.slug, uuid::Uuid::new_v4()));
    let zip_file = match std::fs::File::create(&tmp_zip_path) {
        Ok(f) => f,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": format!("ZIP create error: {e}") })),
            )
                .into_response();
        }
    };
    let mut writer = zip::ZipWriter::new(zip_file);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Stored);

    for item in items {
        if let Ok(bytes) = media::fetch_media_bytes(&state, &ev, &item).await {
            let entry_name = format!("{}/{}", ev.folder_name, item.stored_filename);
            if writer.start_file(entry_name, options).is_ok() {
                let _ = writer.write_all(&bytes);
            }
        }
    }
    if writer.finish().is_err() {
        let _ = std::fs::remove_file(&tmp_zip_path);
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    let tokio_file = match tokio::fs::File::open(&tmp_zip_path).await {
        Ok(f) => f,
        Err(_) => return StatusCode::INTERNAL_SERVER_ERROR.into_response(),
    };
    let path_for_cleanup = tmp_zip_path.clone();
    let stream = ReaderStream::new(tokio_file);
    // Clean up temp zip shortly after stream begins/completes
    tokio::spawn(async move {
        tokio::time::sleep(std::time::Duration::from_secs(300)).await;
        let _ = tokio::fs::remove_file(&path_for_cleanup).await;
    });

    (
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/zip".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{}.zip\"", ev.folder_name),
            ),
        ],
        Body::from_stream(stream),
    )
        .into_response()
}

pub async fn wall_feed(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(q): Query<WallQuery>,
    headers: HeaderMap,
) -> Response {
    let Ok(Some(ev)) = state.db.get_event_by_slug(&slug) else {
        return StatusCode::NOT_FOUND.into_response();
    };

    let has_admin = crate::auth::extract_admin_token(&headers)
        .and_then(|t| crypto::verify_token(&state.config.master_key, &t))
        .map(|s| s.starts_with("admin:"))
        .unwrap_or(false);
    let token_valid = q
        .token
        .as_deref()
        .map(|t| t == ev.wall_token)
        .unwrap_or(false);

    if !has_admin && !token_valid {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Valid wall token or admin session required" })),
        )
            .into_response();
    }

    let items = state
        .db
        .list_media_for_event(&ev.id, Some("approved"), false)
        .unwrap_or_default();
    let tok_q = q.token.as_deref().unwrap_or(&ev.wall_token);
    let slides: Vec<_> = items
        .into_iter()
        .map(|m| {
            serde_json::json!({
                "id": m.id,
                "filename": m.original_filename,
                "media_kind": m.media_kind,
                "guest_name": m.guest_name,
                "created_at": m.created_at,
                "thumb_url": format!("/api/media/{}/thumb?wall_token={}", m.id, tok_q),
                "file_url": format!("/api/media/{}/file?wall_token={}", m.id, tok_q),
            })
        })
        .collect();

    Json(serde_json::json!({
        "event": {
            "name": ev.name,
            "slug": ev.slug,
            "accent_color": ev.accent_color,
            "share_url": format!("{}/e/{}", state.config.public_url.trim_end_matches('/'), ev.slug),
        },
        "items": slides
    }))
    .into_response()
}

fn parse_hex_rgb(hex_str: &str) -> Option<[u8; 3]> {
    let s = hex_str.trim().strip_prefix('#')?;
    if s.len() != 6 {
        return None;
    }
    let r = u8::from_str_radix(&s[0..2], 16).ok()?;
    let g = u8::from_str_radix(&s[2..4], 16).ok()?;
    let b = u8::from_str_radix(&s[4..6], 16).ok()?;
    Some([r, g, b])
}
