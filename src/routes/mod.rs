pub mod admin_auth;
pub mod admin_events;
pub mod admin_media;
pub mod admin_oauth;
pub mod admin_storage;
pub mod guest;
pub mod guest_view;

use crate::state::AppState;
use axum::{
    Json, Router,
    body::Body,
    extract::DefaultBodyLimit,
    http::{HeaderName, HeaderValue, Method, StatusCode, Uri, header},
    response::{IntoResponse, Response},
    routing::{delete, get, post},
};
use rust_embed::Embed;
use tower_http::{
    cors::{AllowOrigin, CorsLayer},
    set_header::SetResponseHeaderLayer,
    trace::TraceLayer,
};

#[derive(Embed)]
#[folder = "web/dist"]
struct EmbeddedAssets;

pub fn build_router(state: AppState) -> Router {
    let api_router = Router::new()
        .route("/health", get(health))
        // Blind Guest Upload Routes
        .route("/e/{slug}", get(guest::get_public_event))
        .route("/e/{slug}/verify", post(guest::verify_event_code))
        .route(
            "/e/{slug}/upload",
            post(guest::upload_guest_media).layer(DefaultBodyLimit::max(2 * 1024 * 1024 * 1024)),
        )
        // Public Guest Read-Only Gallery & Download Proxy
        .route("/v/{view_token}/media", get(guest_view::list_view_media))
        .route(
            "/v/{view_token}/media/{id}/thumb",
            get(guest_view::serve_view_thumb),
        )
        .route(
            "/v/{view_token}/media/{id}/download",
            get(guest_view::download_view_media),
        )
        // Wall Feed (Admin or Wall Token)
        .route("/wall/{slug}", get(admin_events::wall_feed))
        // Media Serving (Admin or Wall Token ONLY)
        .route("/media/{id}/thumb", get(admin_media::serve_thumb))
        .route("/media/{id}/file", get(admin_media::serve_file))
        // Admin Auth
        .route("/admin/login", post(admin_auth::login))
        .route("/admin/logout", post(admin_auth::logout))
        .route("/admin/me", get(admin_auth::me))
        .route("/admin/password", post(admin_auth::change_password))
        // Admin Events
        .route(
            "/admin/events",
            get(admin_events::list_events).post(admin_events::create_event),
        )
        .route(
            "/admin/events/{id}",
            get(admin_events::get_event)
                .patch(admin_events::update_event)
                .delete(admin_events::delete_event),
        )
        .route("/admin/events/{id}/qr", get(admin_events::event_qr))
        .route("/admin/events/{id}/zip", get(admin_events::download_event_zip))
        // Admin Media
        .route("/admin/events/{id}/media", get(admin_media::list_event_media))
        .route("/admin/media/{id}/approve", post(admin_media::approve_media))
        .route("/admin/media/{id}/reject", post(admin_media::reject_media))
        .route("/admin/media/{id}/favorite", post(admin_media::toggle_favorite))
        .route("/admin/media/{id}", delete(admin_media::delete_media))
        // Admin Storage & FS Browser
        .route(
            "/admin/storage",
            get(admin_storage::list_targets).post(admin_storage::upsert_target),
        )
        .route("/admin/storage/{id}", delete(admin_storage::delete_target))
        .route("/admin/storage/{id}/test", post(admin_storage::test_saved_target))
        .route("/admin/storage/test-inline", post(admin_storage::test_inline_target))
        .route("/admin/storage/onedrive/oauth-url", post(admin_storage::onedrive_oauth_url))
        .route("/admin/storage/onedrive/exchange", post(admin_storage::onedrive_exchange))
        .route("/admin/storage/onedrive/folders", post(admin_storage::onedrive_list_folders))
        .route("/admin/storage/gdrive/oauth-url", post(admin_storage::gdrive_oauth_url))
        .route("/admin/storage/gdrive/exchange", post(admin_storage::gdrive_exchange))
        .route("/admin/storage/telegram/chats", post(admin_storage::telegram_list_chats))
        .route("/admin/fs/browse", get(admin_storage::browse_fs))
        .route("/admin/fs/mkdir", post(admin_storage::mkdir_fs))
        .route("/admin/sync/retry", post(admin_storage::retry_failed_syncs))
        // Incremental OAuth Storage Connections & Interactive Folder Picker
        .route("/storage/connections", get(admin_oauth::list_connections))
        .route("/storage/connections/{id}", delete(admin_oauth::delete_connection))
        .route("/storage/{provider}/connect", post(admin_oauth::connect_provider))
        .route("/storage/{provider}/callback", get(admin_oauth::oauth_callback))
        .route("/storage/{provider}/folders", get(admin_oauth::list_folders))
        .route("/storage/{provider}/folders/create", post(admin_oauth::create_folder))
        .route("/storage/{provider}/folders/select", post(admin_oauth::select_folders));

    let cors = build_cors(&state.config.allowed_origins);
    let csp_val = format!("frame-ancestors {}", state.config.frame_ancestors);
    let csp_header = HeaderValue::from_str(&csp_val)
        .unwrap_or_else(|_| HeaderValue::from_static("frame-ancestors 'self'"));

    Router::new()
        .nest("/api", api_router)
        .fallback(serve_spa)
        .layer(SetResponseHeaderLayer::overriding(
            HeaderName::from_static("content-security-policy"),
            csp_header,
        ))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}

async fn health() -> impl IntoResponse {
    Json(serde_json::json!({ "ok": true, "service": "picpool" }))
}

fn build_cors(origins: &[String]) -> CorsLayer {
    let allow_origin = if origins.is_empty() || origins.iter().any(|o| o == "*") {
        AllowOrigin::any()
    } else {
        let parsed: Vec<HeaderValue> = origins
            .iter()
            .filter_map(|o| HeaderValue::from_str(o).ok())
            .collect();
        AllowOrigin::list(parsed)
    };
    CorsLayer::new()
        .allow_origin(allow_origin)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::CONTENT_TYPE,
            header::AUTHORIZATION,
            HeaderName::from_static("x-event-token"),
        ])
}

async fn serve_spa(uri: Uri) -> Response {
    let path = uri.path().trim_start_matches('/');
    if !path.is_empty() {
        if let Some(file) = EmbeddedAssets::get(path) {
            let mime = mime_guess::from_path(path).first_or_octet_stream();
            return (
                StatusCode::OK,
                [(header::CONTENT_TYPE, mime.as_ref().to_string())],
                Body::from(file.data),
            )
                .into_response();
        }
    }

    if let Some(index) = EmbeddedAssets::get("index.html") {
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "text/html; charset=utf-8".to_string())],
            Body::from(index.data),
        )
            .into_response();
    }

    (StatusCode::NOT_FOUND, "Frontend assets not built").into_response()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::AppConfig, crypto, db::Db};
    use axum::http::Request;
    use std::sync::Arc;
    use tokio::sync::Notify;
    use tower::ServiceExt;

    fn test_state(data_dir: &std::path::Path) -> AppState {
        std::fs::create_dir_all(data_dir.join("stage")).unwrap();
        std::fs::create_dir_all(data_dir.join("thumbs")).unwrap();
        std::fs::create_dir_all(data_dir.join("uploads")).unwrap();
        let cfg = AppConfig {
            host: "127.0.0.1".into(),
            port: 0,
            data_dir: data_dir.to_path_buf(),
            public_url: "http://localhost:8080".into(),
            oauth_redirect_base_url: "http://localhost:8080".into(),
            admin_username: "admin".into(),
            admin_password: "secret-password".into(),
            master_key: [9u8; 32],
            allowed_origins: vec!["*".into()],
            frame_ancestors: "'self'".into(),
            webhook_url: None,
            google_client_id: String::new(),
            google_client_secret: String::new(),
            google_drive_scope: "https://www.googleapis.com/auth/drive".into(),
            microsoft_client_id: String::new(),
            microsoft_client_secret: String::new(),
            microsoft_tenant_id: "common".into(),
        };
        let db = Db::open(&cfg.db_path()).unwrap();
        let hash = crypto::hash_password(&cfg.admin_password).unwrap();
        db.ensure_default_admin(&cfg.admin_username, &hash).unwrap();
        AppState {
            config: cfg,
            db,
            sync_notify: Arc::new(Notify::new()),
            http: reqwest::Client::new(),
        }
    }

    fn build_multipart_upload(boundary: &str, guest: &str, filename: &str, bytes: &[u8]) -> Vec<u8> {
        let mut body = Vec::new();
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"guest_name\"\r\n\r\n{guest}\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(
            format!(
                "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{filename}\"\r\nContent-Type: image/png\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(bytes);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
        body
    }

    #[tokio::test]
    async fn blind_upload_privacy_moderation_gating_and_safe_delete() {
        let tmp = tempfile::tempdir().unwrap();
        let onedrive_sim = tmp.path().join("OneDriveSim");
        std::fs::create_dir_all(&onedrive_sim).unwrap();

        let state = test_state(&tmp.path().join("data"));
        let app = build_router(state.clone());

        // 1. Admin logs in
        let login_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/login")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"username":"admin","password":"secret-password"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(login_res.status(), StatusCode::OK);
        let login_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(login_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let admin_tok = login_json["token"].as_str().unwrap().to_string();

        // 2. Admin adds OneDrive local folder target
        let st_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/storage")
                    .header("content-type", "application/json")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::from(
                        serde_json::json!({
                            "name": "OneDrive Local",
                            "is_default": true,
                            "config": {
                                "kind": "local_onedrive",
                                "root_path": onedrive_sim.to_string_lossy()
                            }
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(st_res.status(), StatusCode::OK);

        // 3. Create event requiring approval
        let ev_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/events")
                    .header("content-type", "application/json")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::from(
                        serde_json::json!({
                            "name": "Gala 2026",
                            "folder_name": "Gala_2026",
                            "moderation_mode": "require_approval",
                            "keep_local_cache": false
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ev_res.status(), StatusCode::CREATED);
        let ev_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(ev_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let event_id = ev_json["event"]["id"].as_str().unwrap().to_string();
        let slug = ev_json["event"]["slug"].as_str().unwrap().to_string();

        // 4. Tiny valid 1x1 PNG
        let mut png_bytes = Vec::new();
        image::DynamicImage::new_rgb8(2, 2)
            .write_to(&mut std::io::Cursor::new(&mut png_bytes), image::ImageFormat::Png)
            .unwrap();

        let boundary = "BOUNDARY123";
        let up_body = build_multipart_upload(boundary, "Alice", "snap.png", &png_bytes);
        let up_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/e/{slug}/upload"))
                    .header("content-type", format!("multipart/form-data; boundary={boundary}"))
                    .body(Body::from(up_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(up_res.status(), StatusCode::CREATED);
        let up_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(up_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let media_id = up_json["id"].as_str().unwrap().to_string();
        assert_eq!(up_json["moderation_status"], "pending");

        // Verify pending file has NOT entered OneDrive folder yet!
        let event_folder = onedrive_sim.join("Gala_2026");
        let files_before: Vec<_> = std::fs::read_dir(&event_folder).unwrap().collect();
        assert_eq!(files_before.len(), 0);

        // 5. Guest cannot view admin media list or media file
        let unauth_list = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/admin/events/{event_id}/media"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_list.status(), StatusCode::UNAUTHORIZED);

        let unauth_file = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/media/{media_id}/file"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_file.status(), StatusCode::UNAUTHORIZED);

        // 6. Admin approves -> file lands directly inside OneDrive_Sim/Gala_2026/
        let app_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/admin/media/{media_id}/approve"))
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(app_res.status(), StatusCode::OK);

        let files_after: Vec<_> = std::fs::read_dir(&event_folder).unwrap().collect();
        assert_eq!(files_after.len(), 1);

        // 7. Admin ZIP export still succeeds even with keep_local_cache=false
        let zip_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/admin/events/{event_id}/zip?scope=approved"))
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(zip_res.status(), StatusCode::OK);
        let zip_bytes = axum::body::to_bytes(zip_res.into_body(), 1024 * 1024).await.unwrap();
        let archive = zip::ZipArchive::new(std::io::Cursor::new(zip_bytes)).unwrap();
        assert_eq!(archive.len(), 1);

        // 8. Safe delete keeps OneDrive file by default
        let del_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/api/admin/media/{media_id}"))
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(del_res.status(), StatusCode::OK);
        assert_eq!(std::fs::read_dir(&event_folder).unwrap().count(), 1);
    }

    #[tokio::test]
    async fn guest_view_download_gating_and_no_delete_permission() {
        let tmp = tempfile::tempdir().unwrap();
        let state = test_state(&tmp.path().join("data"));
        let app = build_router(state.clone());

        let login_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/login")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"username":"admin","password":"secret-password"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        let login_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(login_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let admin_tok = login_json["token"].as_str().unwrap().to_string();

        // Create event with default blind mode (allow_guest_view = false)
        let ev_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/events")
                    .header("content-type", "application/json")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::from(
                        serde_json::json!({
                            "name": "Picnic",
                            "folder_name": "Picnic",
                            "moderation_mode": "auto_approve"
                        })
                        .to_string(),
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(ev_res.status(), StatusCode::CREATED);
        let ev_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(ev_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let event_id = ev_json["event"]["id"].as_str().unwrap().to_string();
        let slug = ev_json["event"]["slug"].as_str().unwrap().to_string();
        let view_token = ev_json["event"]["view_token"].as_str().unwrap().to_string();
        assert_eq!(ev_json["event"]["allow_guest_view"], false);
        assert_eq!(ev_json["event"]["allow_guest_download"], false);

        // Upload an auto-approved photo
        let mut png_bytes = Vec::new();
        image::DynamicImage::new_rgb8(2, 2)
            .write_to(&mut std::io::Cursor::new(&mut png_bytes), image::ImageFormat::Png)
            .unwrap();
        let boundary = "BOUNDARY_VIEW";
        let up_body = build_multipart_upload(boundary, "Bob", "pic.png", &png_bytes);
        let up_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(format!("/api/e/{slug}/upload"))
                    .header("content-type", format!("multipart/form-data; boundary={boundary}"))
                    .body(Body::from(up_body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(up_res.status(), StatusCode::CREATED);
        let up_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(up_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let media_id = up_json["id"].as_str().unwrap().to_string();

        // While allow_guest_view=false, /api/v/{view_token}/media returns 403
        let blocked_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v/{view_token}/media"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(blocked_res.status(), StatusCode::FORBIDDEN);

        // Enable guest view only (download remains disabled)
        let patch_view = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PATCH")
                    .uri(format!("/api/admin/events/{event_id}"))
                    .header("content-type", "application/json")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::from(r#"{"allow_guest_view":true,"allow_guest_download":false}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch_view.status(), StatusCode::OK);

        let view_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v/{view_token}/media"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(view_res.status(), StatusCode::OK);
        let view_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(view_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        assert_eq!(view_json["items"].as_array().unwrap().len(), 1);
        assert!(view_json["items"][0]["download_url"].is_null());

        // Download returns 403 while allow_guest_download=false
        let dl_blocked = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v/{view_token}/media/{media_id}/download"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(dl_blocked.status(), StatusCode::FORBIDDEN);

        // Enable guest download
        let patch_dl = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("PATCH")
                    .uri(format!("/api/admin/events/{event_id}"))
                    .header("content-type", "application/json")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::from(r#"{"allow_guest_download":true}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(patch_dl.status(), StatusCode::OK);

        let dl_ok = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri(format!("/api/v/{view_token}/media/{media_id}/download"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(dl_ok.status(), StatusCode::OK);

        // Unauthenticated DELETE remains 401
        let unauth_del = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("DELETE")
                    .uri(format!("/api/admin/media/{media_id}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(unauth_del.status(), StatusCode::UNAUTHORIZED);
    }

    #[tokio::test]
    async fn storage_connections_never_leak_encrypted_tokens() {
        let tmp = tempfile::tempdir().unwrap();
        let state = test_state(&tmp.path().join("data"));
        let conn = crate::db::StorageConnectionRow {
            id: "conn-1".into(),
            provider: "gdrive".into(),
            account_email: "host@example.com".into(),
            refresh_token_encrypted: "super-secret-encrypted-blob".into(),
            selected_folders_json: serde_json::to_string(&vec![crate::db::SelectedFolder {
                id: "fld-1".into(),
                name: "Events".into(),
                path: "/Events".into(),
            }])
            .unwrap(),
            default_folder_id: "fld-1".into(),
            created_at: "2026-01-01T00:00:00Z".into(),
        };
        state.db.upsert_storage_connection(&conn).unwrap();

        let app = build_router(state);
        let login_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/admin/login")
                    .header("content-type", "application/json")
                    .body(Body::from(r#"{"username":"admin","password":"secret-password"}"#))
                    .unwrap(),
            )
            .await
            .unwrap();
        let login_json: serde_json::Value = serde_json::from_slice(
            &axum::body::to_bytes(login_res.into_body(), 1024 * 64).await.unwrap(),
        )
        .unwrap();
        let admin_tok = login_json["token"].as_str().unwrap().to_string();

        let list_res = app
            .clone()
            .oneshot(
                Request::builder()
                    .uri("/api/storage/connections")
                    .header("authorization", format!("Bearer {admin_tok}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(list_res.status(), StatusCode::OK);
        let raw = String::from_utf8(
            axum::body::to_bytes(list_res.into_body(), 1024 * 64)
                .await
                .unwrap()
                .to_vec(),
        )
        .unwrap();
        assert!(!raw.contains("super-secret-encrypted-blob"));
        assert!(!raw.contains("refresh_token_encrypted"));
        assert!(raw.contains("host@example.com"));
    }
}
