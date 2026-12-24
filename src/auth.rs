use crate::{crypto, state::AppState};
use axum::{
    extract::FromRequestParts,
    http::{HeaderMap, StatusCode, header, request::Parts},
    response::{IntoResponse, Response},
};

pub const ADMIN_COOKIE_NAME: &str = "safeshare_admin";

#[derive(Debug, Clone)]
pub struct AdminSession {
    pub username: String,
    #[allow(dead_code)]
    pub user_id: String,
}

impl FromRequestParts<AppState> for AdminSession {
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = extract_admin_token(&parts.headers).ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                axum::Json(serde_json::json!({ "error": "Admin authentication required" })),
            )
                .into_response()
        })?;

        let subject = crypto::verify_token(&state.config.master_key, &token).ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                axum::Json(serde_json::json!({ "error": "Session expired or invalid" })),
            )
                .into_response()
        })?;

        let rest = subject.strip_prefix("admin:").ok_or_else(|| {
            (
                StatusCode::UNAUTHORIZED,
                axum::Json(serde_json::json!({ "error": "Invalid session token" })),
            )
                .into_response()
        })?;
        let (user_id, username) = rest.split_once(':').unwrap_or((rest, "admin"));

        Ok(AdminSession {
            user_id: user_id.to_string(),
            username: username.to_string(),
        })
    }
}

pub fn extract_admin_token(headers: &HeaderMap) -> Option<String> {
    if let Some(auth) = headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()) {
        if let Some(bearer) = auth.strip_prefix("Bearer ") {
            if !bearer.trim().is_empty() {
                return Some(bearer.trim().to_string());
            }
        }
    }
    extract_cookie(headers, ADMIN_COOKIE_NAME)
}

pub fn extract_cookie(headers: &HeaderMap, name: &str) -> Option<String> {
    let cookie_header = headers.get(header::COOKIE)?.to_str().ok()?;
    for part in cookie_header.split(';') {
        let trimmed = part.trim();
        if let Some((k, v)) = trimmed.split_once('=') {
            if k.trim() == name {
                return Some(v.trim().to_string());
            }
        }
    }
    None
}

pub fn verify_guest_token(
    master_key: &[u8; 32],
    slug: &str,
    headers: &HeaderMap,
) -> bool {
    let expected_subject = format!("guest:{slug}");
    if let Some(tok) = headers.get("x-event-token").and_then(|v| v.to_str().ok()) {
        if crypto::verify_token(master_key, tok.trim()).as_deref() == Some(&expected_subject) {
            return true;
        }
    }
    let cookie_name = format!("safeshare_guest_{slug}");
    if let Some(tok) = extract_cookie(headers, &cookie_name) {
        if crypto::verify_token(master_key, &tok).as_deref() == Some(&expected_subject) {
            return true;
        }
    }
    false
}
