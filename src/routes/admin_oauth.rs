use crate::{
    auth::AdminSession,
    crypto,
    db::{SelectedFolder, StorageConnectionRow},
    state::AppState,
    storage::oauth,
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
    response::{IntoResponse, Redirect, Response},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct CallbackQuery {
    pub code: Option<String>,
    pub state: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize)]
pub struct FoldersQuery {
    pub connection_id: Option<String>,
    pub parent_id: Option<String>,
}

#[derive(Deserialize)]
pub struct CreateFolderReq {
    pub connection_id: String,
    pub parent_id: Option<String>,
    pub name: String,
}

#[derive(Deserialize)]
pub struct SelectFoldersReq {
    pub connection_id: String,
    pub selected_folders: Vec<SelectedFolder>,
    pub default_folder_id: Option<String>,
}

pub async fn list_connections(State(state): State<AppState>, _session: AdminSession) -> Response {
    let rows = state.db.list_storage_connections().unwrap_or_default();
    let list: Vec<_> = rows
        .into_iter()
        .map(|r| {
            let folders: Vec<SelectedFolder> =
                serde_json::from_str(&r.selected_folders_json).unwrap_or_default();
            serde_json::json!({
                "id": r.id,
                "provider": r.provider,
                "account_email": r.account_email,
                "selected_folders": folders,
                "default_folder_id": r.default_folder_id,
                "has_token": !r.refresh_token_encrypted.is_empty(),
                "created_at": r.created_at,
            })
        })
        .collect();

    Json(serde_json::json!({
        "connections": list,
        "oauth_configured": {
            "gdrive": !state.config.google_client_id.is_empty() && !state.config.google_client_secret.is_empty(),
            "onedrive": !state.config.microsoft_client_id.is_empty(),
        }
    }))
    .into_response()
}

pub async fn delete_connection(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(id): Path<String>,
) -> Response {
    if state.db.delete_storage_connection(&id).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}

pub async fn connect_provider(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(provider): Path<String>,
) -> Response {
    let nonce = crypto::random_hex(12);
    let subject = format!("oauth_state:{provider}:{nonce}");
    let Ok(state_token) = crypto::sign_token(&state.config.master_key, &subject, 600) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    match oauth::build_connect_url(&state.config, &provider, &state_token) {
        Ok(auth_url) => Json(serde_json::json!({ "auth_url": auth_url })).into_response(),
        Err(e) => (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response(),
    }
}

pub async fn oauth_callback(
    State(state): State<AppState>,
    Path(provider): Path<String>,
    Query(q): Query<CallbackQuery>,
) -> Response {
    if let Some(err) = q.error {
        return Redirect::temporary(&format!(
            "/admin/storage?oauth_error={}",
            urlencoding::encode(&err)
        ))
        .into_response();
    }
    let Some(state_tok) = q.state.as_deref() else {
        return (StatusCode::BAD_REQUEST, "Missing OAuth state").into_response();
    };
    let expected_prefix = format!("oauth_state:{provider}:");
    let valid = crypto::verify_token(&state.config.master_key, state_tok)
        .map(|s| s.starts_with(&expected_prefix))
        .unwrap_or(false);
    if !valid {
        return (StatusCode::BAD_REQUEST, "Invalid or expired OAuth state").into_response();
    }
    let Some(code) = q.code.as_deref() else {
        return (StatusCode::BAD_REQUEST, "Missing OAuth authorization code").into_response();
    };

    let (refresh_token, account_email) =
        match oauth::exchange_callback_code(&state.config, &state.http, &provider, code).await {
            Ok(v) => v,
            Err(e) => {
                return Redirect::temporary(&format!(
                    "/admin/storage?oauth_error={}",
                    urlencoding::encode(&format!("{e:#}"))
                ))
                .into_response();
            }
        };

    let Ok(enc_refresh) = crypto::encrypt_json_secret(&state.config.master_key, &refresh_token) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let existing = if !account_email.is_empty() {
        state
            .db
            .find_storage_connection_by_provider_email(&provider, &account_email)
            .ok()
            .flatten()
    } else {
        None
    };

    let conn_row = if let Some(mut prev) = existing {
        prev.refresh_token_encrypted = enc_refresh;
        prev
    } else {
        StorageConnectionRow {
            id: uuid::Uuid::new_v4().to_string(),
            provider: provider.clone(),
            account_email,
            refresh_token_encrypted: enc_refresh,
            selected_folders_json: "[]".to_string(),
            default_folder_id: String::new(),
            created_at: chrono::Utc::now().to_rfc3339(),
        }
    };

    if state.db.upsert_storage_connection(&conn_row).is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }

    Redirect::temporary(&format!(
        "/admin/storage?picker=open&provider={}&connection_id={}",
        urlencoding::encode(&provider),
        urlencoding::encode(&conn_row.id)
    ))
    .into_response()
}

pub async fn list_folders(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(provider): Path<String>,
    Query(q): Query<FoldersQuery>,
) -> Response {
    let conn = if let Some(cid) = q.connection_id.as_deref() {
        state.db.get_storage_connection(cid).ok().flatten()
    } else {
        state
            .db
            .list_storage_connections()
            .ok()
            .and_then(|v| v.into_iter().find(|c| c.provider == provider))
    };
    let Some(conn) = conn else {
        return (
            StatusCode::NOT_FOUND,
            Json(serde_json::json!({ "error": format!("No connected {provider} account found") })),
        )
            .into_response();
    };

    let Ok(refresh_token) =
        crypto::decrypt_json_secret(&state.config.master_key, &conn.refresh_token_encrypted)
    else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let access_token = match oauth::mint_access_token(&state.config, &state.http, &provider, &refresh_token).await {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "error": format!("{e:#}") })),
            )
                .into_response();
        }
    };

    match oauth::list_remote_folders(&state.http, &provider, &access_token, q.parent_id.as_deref()).await {
        Ok(folders) => Json(serde_json::json!({
            "connection_id": conn.id,
            "account_email": conn.account_email,
            "folders": folders
        }))
        .into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}

pub async fn create_folder(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(provider): Path<String>,
    Json(body): Json<CreateFolderReq>,
) -> Response {
    let Ok(Some(conn)) = state.db.get_storage_connection(&body.connection_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Ok(refresh_token) =
        crypto::decrypt_json_secret(&state.config.master_key, &conn.refresh_token_encrypted)
    else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    let access_token = match oauth::mint_access_token(&state.config, &state.http, &provider, &refresh_token).await {
        Ok(t) => t,
        Err(e) => {
            return (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({ "error": format!("{e:#}") })),
            )
                .into_response();
        }
    };
    match oauth::create_remote_folder(&state.http, &provider, &access_token, body.parent_id.as_deref(), &body.name).await {
        Ok(folder) => Json(serde_json::json!({ "folder": folder })).into_response(),
        Err(e) => (
            StatusCode::BAD_GATEWAY,
            Json(serde_json::json!({ "error": format!("{e:#}") })),
        )
            .into_response(),
    }
}

pub async fn select_folders(
    State(state): State<AppState>,
    _session: AdminSession,
    Path(_provider): Path<String>,
    Json(body): Json<SelectFoldersReq>,
) -> Response {
    let Ok(Some(_conn)) = state.db.get_storage_connection(&body.connection_id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let json = serde_json::to_string(&body.selected_folders).unwrap_or_else(|_| "[]".into());
    let default_id = body
        .default_folder_id
        .filter(|s| !s.trim().is_empty())
        .or_else(|| body.selected_folders.first().map(|f| f.id.clone()))
        .unwrap_or_default();

    if state
        .db
        .update_connection_folders(&body.connection_id, &json, &default_id)
        .is_err()
    {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    Json(serde_json::json!({
        "ok": true,
        "selected_folders": body.selected_folders,
        "default_folder_id": default_id
    }))
    .into_response()
}
