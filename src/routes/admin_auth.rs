use crate::{
    auth::{ADMIN_COOKIE_NAME, AdminSession},
    crypto,
    state::AppState,
};
use axum::{
    Json,
    extract::State,
    http::{StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::Deserialize;

#[derive(Deserialize)]
pub struct LoginReq {
    pub username: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct ChangePasswordReq {
    pub current_password: String,
    pub new_password: String,
}

pub async fn login(State(state): State<AppState>, Json(body): Json<LoginReq>) -> Response {
    let Ok(Some(user)) = state.db.find_admin_by_username(body.username.trim()) else {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid username or password" })),
        )
            .into_response();
    };

    if !crypto::verify_password(&body.password, &user.password_hash) {
        return (
            StatusCode::UNAUTHORIZED,
            Json(serde_json::json!({ "error": "Invalid username or password" })),
        )
            .into_response();
    }

    let subject = format!("admin:{}:{}", user.id, user.username);
    let Ok(token) = crypto::sign_token(&state.config.master_key, &subject, 86400 * 7) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };

    let cookie = format!(
        "{ADMIN_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}",
        86400 * 7
    );
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(serde_json::json!({
            "username": user.username,
            "token": token
        })),
    )
        .into_response()
}

pub async fn logout() -> Response {
    let cookie = format!("{ADMIN_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
    (
        StatusCode::OK,
        [(header::SET_COOKIE, cookie)],
        Json(serde_json::json!({ "ok": true })),
    )
        .into_response()
}

pub async fn me(State(state): State<AppState>, session: AdminSession) -> Response {
    let stats = state.db.stats_overview().unwrap_or((0, 0, 0, 0, 0));
    Json(serde_json::json!({
        "username": session.username,
        "public_url": state.config.public_url,
        "stats": {
            "events": stats.0,
            "total_media": stats.1,
            "pending_moderation": stats.2,
            "pending_sync": stats.3,
            "total_bytes": stats.4
        }
    }))
    .into_response()
}

pub async fn change_password(
    State(state): State<AppState>,
    session: AdminSession,
    Json(body): Json<ChangePasswordReq>,
) -> Response {
    if body.new_password.len() < 8 {
        return (
            StatusCode::BAD_REQUEST,
            Json(serde_json::json!({ "error": "Password must be at least 8 characters" })),
        )
            .into_response();
    }
    let Ok(Some(user)) = state.db.find_admin_by_username(&session.username) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    if !crypto::verify_password(&body.current_password, &user.password_hash) {
        return (
            StatusCode::FORBIDDEN,
            Json(serde_json::json!({ "error": "Current password is incorrect" })),
        )
            .into_response();
    }
    let Ok(new_hash) = crypto::hash_password(&body.new_password) else {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    };
    if let Err(e) = state.db.update_admin_password(&user.id, &new_hash) {
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(serde_json::json!({ "error": format!("{e}") })),
        )
            .into_response();
    }
    Json(serde_json::json!({ "ok": true })).into_response()
}
