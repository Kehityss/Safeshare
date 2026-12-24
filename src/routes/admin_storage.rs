use crate::{
    auth::AdminSession,
    crypto,
    db::StorageTargetRow,
    state::AppState,
    storage::{self, StorageConfig},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct UpsertStorageReq {
    pub id: Option<String>,
    pub name: String,
    pub is_default: Option<bool>,
    pub config: StorageConfig,
}

#[derive(Deserialize)]
pub struct BrowseQuery {
    pub path: Option<String>,
}

#[derive(Deserialize)]
pub struct MkdirReq {
    pub parent_path: String,
    pub folder_name: String,
}

#[derive(Deserialize)]
pub struct OAuthUrlReq {
    pub client_id: String,
    pub tenant_id: Option<String>,
    pub redirect_uri: String,
}

#[derive(Deserialize)]
pub struct OAuthExchangeReq {
    pub client_id: String,
    pub tenant_id: Option<String>,
    pub client_secret: Option<String>,
    pub code: String,
    pub redirect_uri: String,
}

#[derive(Deserialize)]
pub struct OneDriveFoldersReq {
    pub target_id: Option<String>,
    pub config: Option<StorageConfig>,
    pub parent_id: Option<String>,
}

#[derive(Deserialize)]
pub struct RetrySyncReq {
    pub event_id: Option<String>,
}

#[derive(Deserialize)]
pub struct TelegramChatsReq {
    pub target_id: Option<String>,
    pub bot_token: Option<String>,
    pub api_base_url: Option<String>,
}

pub async fn list_targets(State(state): State<AppState>, _session: AdminSession) -> Response {
    let Ok(rows) = state.db.list_storage_targets() else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let targets: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let summary: serde_json::Value =
                serde_json::from_str(&r.public_summary_json).unwrap_or(serde_json::json!({}));
            serde_json::json!({
                "id": r.id,
                "name": r.name,
                "kind": r.kind,
                "is_default": r.is_default,
                "summary": summary,
                "created_at": r.created_at,
                "updated_at": r.updated_at,
            })
        })
        .collect();
    Json(serde_json::json!({ "targets": targets })).into_response()
}

pub async fn upsert_target(
    State(state): State<AppState>,
    _session: AdminSession,
    Json(mut body): Json<UpsertStorageReq>,
) -> Response {
    if body.name.trim().is_empty() {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Storage target name is required" })),
        )
            .into_response();
    }

    let now = chrono::Utc::now().to_rfc3339();
    let existing = body
        .id
        .as_deref()
        .and_then(|id| state.db.get_storage_target(id).ok().flatten());

    if let Some(prev) = &existing {
        if let Ok(prev_json) = crypto::decrypt_json_secret(&state.config.master_key, &prev.config_json_enc) {
            if let Ok(prev_cfg) = serde_json::from_str::<StorageConfig>(&prev_json) {
                merge_preserved_secrets(&mut body.config, &prev_cfg);
            }
        }
    }

    let id = existing
        .as_ref()
        .map(|r| r.id.clone())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let created_at = existing
        .as_ref()
        .map(|r| r.created_at.clone())
        .unwrap_or_else(|| now.clone());

    let cfg_json = match serde_json::to_string(&body.config) {
        Ok(s) => s,
        Err(e) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({ "error": format!("{e}") })),
            )
                .into_response();
        }
    };
    let enc = match crypto::encrypt_json_secret(&state.config.master_key, &cfg_json) {
        Ok(e) => e,
        Err(e) => {
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(serde_json::json!({ "error": format!("{e}") })),
            )
                .into_response();
        }
    };

    let summary = body.config.public_summary();
    let row = StorageTargetRow {
        id: id.clone(),
        name: body.name.trim().to_string(),
        kind: body.config.kind_str().to_string(),
        is_default: body.is_default.unwrap_or(false),
        config_json_enc: enc,
        public_summary_json: summary.to_string(),
        created_at,
        updated_at: now,
    };

    if let Err(e) = state.db.upsert_storage_target(&row) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }

    Json(serde_json::json!({
        "target": {
            "id": row.id,
            "name": row.name,
            "kind": row.kind,
            "is_default": row.is_default,
            "summary": summary
        }
    }))
    .into_response()
}

fn merge_preserved_secrets(next: &mut StorageConfig, prev: &StorageConfig) {
    match (next, prev) {
        (
            StorageConfig::OnedriveGraph {
                client_secret,
                refresh_token,
                ..
            },
            StorageConfig::OnedriveGraph {
                client_secret: prev_secret,
                refresh_token: prev_refresh,
                ..
            },
        ) => {
            if client_secret.trim().is_empty() {
                *client_secret = prev_secret.clone();
            }
            if refresh_token.trim().is_empty() {
                *refresh_token = prev_refresh.clone();
            }
        }
        (
            StorageConfig::Gdrive {
                service_account_json,
                client_secret,
                refresh_token,
                ..
            },
            StorageConfig::Gdrive {
                service_account_json: prev_sa,
                client_secret: prev_secret,
                refresh_token: prev_refresh,
                ..
            },
        ) => {
            if service_account_json.trim().is_empty() {
                *service_account_json = prev_sa.clone();
            }
            if client_secret.trim().is_empty() {
                *client_secret = prev_secret.clone();
            }
            if refresh_token.trim().is_empty() {
                *refresh_token = prev_refresh.clone();
            }
        }
        (
            StorageConfig::S3 { secret_key, .. },
            StorageConfig::S3 {
                secret_key: prev_sk,
                ..
            },
        ) => {
            if secret_key.trim().is_empty() {
                *secret_key = prev_sk.clone();
            }
        }
        (
            StorageConfig::Telegram { bot_token, .. },
            StorageConfig::Telegram {
                bot_token: prev_tok,
                ..
            },
        ) => {
            if bot_token.trim().is_empty() {
                *bot_token = prev_tok.clone();
            }
        }
        _ => {}
    }
}

pub async fn delete_target(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    if state.db.delete_storage_target(&id).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn test_saved_target(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    let Ok(Some(row)) = state.db.get_storage_target(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(dec) = crypto::decrypt_json_secret(&state.config.master_key, &row.config_json_enc) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let Ok(cfg) = serde_json::from_str::<StorageConfig>(&dec) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    run_connection_test(&cfg).await
}

pub async fn test_inline_target(
    _session: AdminSession,
    Json(cfg): Json<StorageConfig>,
) -> Response {
    run_connection_test(&cfg).await
}

async fn run_connection_test(cfg: &StorageConfig) -> Response {
    let backend = match storage::build_backend(cfg) {
        Ok(b) => b,
        Err(e) => {
            return Json(serde_json::json!({
                "ok": false,
                "message": format!("{e:#}"),
                "details": null
            }))
            .into_response();
        }
    };
    match backend.test_connection().await {
        Ok(res) => Json(res).into_response(),
        Err(e) => Json(serde_json::json!({
            "ok": false,
            "message": format!("{e:#}"),
            "details": null
        }))
        .into_response(),
    }
}

pub async fn browse_fs(
    State(state): State<AppState>,
    _session: AdminSession,
    Query(q): Query<BrowseQuery>,
) -> Response {
    match storage::local::browse_directory(
        q.path.as_deref(),
        &state.config.default_uploads_dir(),
    ) {
        Ok(resp) => Json(resp).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response(),
    }
}

pub async fn mkdir_fs(_session: AdminSession, Json(body): Json<MkdirReq>) -> Response {
    let safe = storage::sanitize_folder_name(&body.folder_name);
    let target = std::path::PathBuf::from(body.parent_path.trim()).join(&safe);
    if let Err(e) = tokio::fs::create_dir_all(&target).await {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }
    Json(serde_json::json!({
        "ok": true,
        "path": target.to_string_lossy().to_string(),
        "name": safe
    }))
    .into_response()
}

pub async fn onedrive_oauth_url(_session: AdminSession, Json(body): Json<OAuthUrlReq>) -> Response {
    let state_tok = crypto::random_hex(12);
    let url = storage::onedrive::build_oauth_authorize_url(
        &body.client_id,
        body.tenant_id.as_deref().unwrap_or("common"),
        &body.redirect_uri,
        &state_tok,
    );
    Json(serde_json::json!({ "url": url, "state": state_tok })).into_response()
}

pub async fn onedrive_exchange(_session: AdminSession, Json(body): Json<OAuthExchangeReq>) -> Response {
    match storage::onedrive::exchange_oauth_code(
        &body.client_id,
        body.tenant_id.as_deref().unwrap_or("common"),
        body.client_secret.as_deref().unwrap_or(""),
        &body.code,
        &body.redirect_uri,
    )
    .await
    {
        Ok(refresh_token) => Json(serde_json::json!({ "refresh_token": refresh_token })).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}

pub async fn onedrive_list_folders(
    State(state): State<AppState>,
    _session: AdminSession,
    Json(body): Json<OneDriveFoldersReq>,
) -> Response {
    let cfg = if let Some(c) = body.config {
        c
    } else if let Some(tid) = body.target_id.as_deref() {
        let Ok(Some(row)) = state.db.get_storage_target(tid) else {
            return StatusCode::NOT_FOUND.into_response();
        };
        let Ok(dec) = crypto::decrypt_json_secret(&state.config.master_key, &row.config_json_enc) else {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        };
        let Ok(parsed) = serde_json::from_str::<StorageConfig>(&dec) else {
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        };
        parsed
    } else {
        return StatusCode::BAD_REQUEST.into_response();
    };

    let Ok(drv) = storage::onedrive::OneDriveGraphStorage::new(cfg) else {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Invalid OneDrive config" })),
        )
            .into_response();
    };

    match drv.list_child_folders(body.parent_id.as_deref()).await {
        Ok(folders) => {
            let items: Vec<_> = folders
                .into_iter()
                .map(|(id, name)| serde_json::json!({ "id": id, "name": name }))
                .collect();
            Json(serde_json::json!({ "folders": items })).into_response()
        }
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}

pub async fn gdrive_oauth_url(_session: AdminSession, Json(body): Json<OAuthUrlReq>) -> Response {
    let state_tok = crypto::random_hex(12);
    let url = storage::gdrive::build_oauth_authorize_url(
        &body.client_id,
        &body.redirect_uri,
        &state_tok,
    );
    Json(serde_json::json!({ "url": url, "state": state_tok })).into_response()
}

pub async fn gdrive_exchange(_session: AdminSession, Json(body): Json<OAuthExchangeReq>) -> Response {
    match storage::gdrive::exchange_oauth_code(
        &body.client_id,
        body.client_secret.as_deref().unwrap_or(""),
        &body.code,
        &body.redirect_uri,
    )
    .await
    {
        Ok(refresh_token) => Json(serde_json::json!({ "refresh_token": refresh_token })).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}

pub async fn retry_failed_syncs(
    State(state): State<AppState>,
    _session: AdminSession,
    Json(body): Json<RetrySyncReq>,
) -> Response {
    let count = state
        .db
        .requeue_failed_jobs(body.event_id.as_deref())
        .unwrap_or(0);
    state.sync_notify.notify_one();
    Json(serde_json::json!({ "requeued": count })).into_response()
}

pub async fn telegram_list_chats(
    State(state): State<AppState>,
    _session: AdminSession,
    Json(body): Json<TelegramChatsReq>,
) -> Response {
    let mut token = body.bot_token.unwrap_or_default();
    let mut base_url = body.api_base_url.unwrap_or_default();

    if token.trim().is_empty() {
        if let Some(tid) = body.target_id.as_deref() {
            if let Ok(Some(row)) = state.db.get_storage_target(tid) {
                if let Ok(dec) = crypto::decrypt_json_secret(&state.config.master_key, &row.config_json_enc) {
                    if let Ok(StorageConfig::Telegram { bot_token, api_base_url, .. }) = serde_json::from_str(&dec) {
                        token = bot_token;
                        if base_url.trim().is_empty() {
                            base_url = api_base_url;
                        }
                    }
                }
            }
        }
    }

    match storage::telegram::detect_recent_chats(&token, Some(&base_url)).await {
        Ok((bot_username, chats)) => Json(serde_json::json!({
            "bot_username": bot_username,
            "chats": chats
        }))
        .into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}
