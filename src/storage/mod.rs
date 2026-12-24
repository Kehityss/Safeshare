pub mod gdrive;
pub mod local;
pub mod oauth;
pub mod onedrive;
pub mod s3;
pub mod telegram;

use anyhow::Result;
use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StorageConfig {
    LocalOnedrive {
        root_path: String,
    },
    OnedriveGraph {
        client_id: String,
        tenant_id: String,
        #[serde(default)]
        client_secret: String,
        #[serde(default)]
        refresh_token: String,
        #[serde(default)]
        drive_user_id: String,
        #[serde(default)]
        root_folder_id: String,
        #[serde(default)]
        root_folder_path: String,
    },
    Gdrive {
        #[serde(default = "default_gdrive_mode")]
        auth_mode: String, // "service_account" | "oauth"
        #[serde(default)]
        service_account_json: String,
        #[serde(default)]
        client_id: String,
        #[serde(default)]
        client_secret: String,
        #[serde(default)]
        refresh_token: String,
        parent_folder_id: String,
    },
    S3 {
        endpoint: String,
        bucket: String,
        region: String,
        access_key: String,
        secret_key: String,
        #[serde(default)]
        prefix: String,
        #[serde(default)]
        force_path_style: bool,
    },
    Telegram {
        bot_token: String,
        chat_id: String,
        #[serde(default)]
        topic_thread_id: String,
        #[serde(default)]
        api_base_url: String,
    },
}

fn default_gdrive_mode() -> String {
    "service_account".to_string()
}

impl StorageConfig {
    pub fn kind_str(&self) -> &'static str {
        match self {
            StorageConfig::LocalOnedrive { .. } => "local_onedrive",
            StorageConfig::OnedriveGraph { .. } => "onedrive_graph",
            StorageConfig::Gdrive { .. } => "gdrive",
            StorageConfig::S3 { .. } => "s3",
            StorageConfig::Telegram { .. } => "telegram",
        }
    }

    pub fn public_summary(&self) -> serde_json::Value {
        match self {
            StorageConfig::LocalOnedrive { root_path } => serde_json::json!({
                "kind": "local_onedrive",
                "root_path": root_path,
                "has_credentials": true
            }),
            StorageConfig::OnedriveGraph {
                client_id,
                tenant_id,
                client_secret,
                refresh_token,
                drive_user_id,
                root_folder_id,
                root_folder_path,
            } => serde_json::json!({
                "kind": "onedrive_graph",
                "client_id": client_id,
                "tenant_id": tenant_id,
                "drive_user_id": drive_user_id,
                "root_folder_id": root_folder_id,
                "root_folder_path": root_folder_path,
                "has_client_secret": !client_secret.is_empty(),
                "has_refresh_token": !refresh_token.is_empty(),
                "has_credentials": !client_id.is_empty() && (!refresh_token.is_empty() || !client_secret.is_empty()),
            }),
            StorageConfig::Gdrive {
                auth_mode,
                service_account_json,
                client_id,
                client_secret,
                refresh_token,
                parent_folder_id,
            } => {
                let sa_email = serde_json::from_str::<serde_json::Value>(service_account_json)
                    .ok()
                    .and_then(|v| v.get("client_email").and_then(|s| s.as_str()).map(String::from));
                serde_json::json!({
                    "kind": "gdrive",
                    "auth_mode": auth_mode,
                    "parent_folder_id": parent_folder_id,
                    "service_account_email": sa_email,
                    "client_id": client_id,
                    "has_service_account_json": !service_account_json.trim().is_empty(),
                    "has_client_secret": !client_secret.is_empty(),
                    "has_refresh_token": !refresh_token.is_empty(),
                    "has_credentials": if auth_mode == "service_account" {
                        !service_account_json.trim().is_empty()
                    } else {
                        !client_id.is_empty() && !client_secret.is_empty() && !refresh_token.is_empty()
                    }
                })
            }
            StorageConfig::S3 {
                endpoint,
                bucket,
                region,
                access_key,
                secret_key,
                prefix,
                force_path_style,
            } => serde_json::json!({
                "kind": "s3",
                "endpoint": endpoint,
                "bucket": bucket,
                "region": region,
                "access_key_masked": mask_tail(access_key),
                "prefix": prefix,
                "force_path_style": force_path_style,
                "has_credentials": !access_key.is_empty() && !secret_key.is_empty(),
            }),
            StorageConfig::Telegram {
                bot_token,
                chat_id,
                topic_thread_id,
                api_base_url,
            } => serde_json::json!({
                "kind": "telegram",
                "chat_id": chat_id,
                "topic_thread_id": topic_thread_id,
                "api_base_url": api_base_url,
                "bot_token_masked": mask_tail(bot_token),
                "has_bot_token": !bot_token.trim().is_empty(),
                "has_credentials": !bot_token.trim().is_empty() && !chat_id.trim().is_empty(),
            }),
        }
    }
}

fn mask_tail(s: &str) -> String {
    if s.len() <= 4 {
        "****".to_string()
    } else {
        format!("****{}", &s[s.len() - 4..])
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct UploadedRemote {
    pub remote_file_id: String,
    pub remote_web_url: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ConnectionTestResult {
    pub ok: bool,
    pub message: String,
    pub details: Option<String>,
}

#[async_trait]
pub trait StorageBackend: Send + Sync {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        cached_remote_folder_id: Option<&str>,
    ) -> Result<String>;

    async fn upload_file(
        &self,
        event_folder_name: &str,
        remote_folder_id: &str,
        stored_filename: &str,
        mime_type: &str,
        local_path: &Path,
    ) -> Result<UploadedRemote>;

    async fn download_bytes(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>>;

    async fn delete_file(
        &self,
        event_folder_name: &str,
        stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<()>;

    async fn test_connection(&self) -> Result<ConnectionTestResult>;
}

pub fn build_backend(config: &StorageConfig) -> Result<Box<dyn StorageBackend>> {
    match config {
        StorageConfig::LocalOnedrive { root_path } => {
            Ok(Box::new(local::LocalStorage::new(root_path)))
        }
        StorageConfig::OnedriveGraph { .. } => {
            Ok(Box::new(onedrive::OneDriveGraphStorage::new(config.clone())?))
        }
        StorageConfig::Gdrive { .. } => {
            Ok(Box::new(gdrive::GoogleDriveStorage::new(config.clone())?))
        }
        StorageConfig::S3 { .. } => Ok(Box::new(s3::S3Storage::new(config.clone())?)),
        StorageConfig::Telegram { .. } => {
            Ok(Box::new(telegram::TelegramStorage::new(config.clone())?))
        }
    }
}

const RESERVED_WINDOWS: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

pub fn sanitize_folder_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, ' ' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim().to_string();
    let candidate = if trimmed.is_empty() {
        "Event_Folder".to_string()
    } else {
        trimmed.chars().take(80).collect()
    };
    let upper = candidate.to_ascii_uppercase();
    if RESERVED_WINDOWS.contains(&upper.as_str()) {
        format!("Event_{candidate}")
    } else {
        candidate
    }
}

pub fn sanitize_filename(raw: &str) -> String {
    let base = Path::new(raw)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("upload.bin");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.').to_string();
    let candidate = if trimmed.is_empty() {
        "upload.bin".to_string()
    } else {
        trimmed.chars().take(120).collect()
    };
    let stem = Path::new(&candidate)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_ascii_uppercase();
    if RESERVED_WINDOWS.contains(&stem.as_str()) {
        format!("file_{candidate}")
    } else {
        candidate
    }
}

pub fn sanitize_slug(raw: &str) -> String {
    let s: String = raw
        .to_ascii_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let collapsed = s
        .split('-')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    if collapsed.is_empty() {
        format!("event-{}", &crate::crypto::random_hex(3))
    } else {
        collapsed.chars().take(60).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitizes_traversal_and_reserved_names() {
        assert_eq!(sanitize_folder_name("../../etc/passwd"), "______etc_passwd");
        assert_eq!(sanitize_folder_name("CON"), "Event_CON");
        assert_eq!(sanitize_folder_name("   "), "Event_Folder");
        assert_eq!(sanitize_folder_name("Sarah & Mark Wedding!"), "Sarah _ Mark Wedding_");
        assert_eq!(sanitize_filename("../../evil\\nul.jpg"), "file_nul.jpg");
        assert_eq!(sanitize_filename("CON.jpg"), "file_CON.jpg");
    }

    #[test]
    fn public_summary_masks_secrets() {
        let cfg = StorageConfig::Gdrive {
            auth_mode: "oauth".into(),
            service_account_json: String::new(),
            client_id: "cid".into(),
            client_secret: "TOP_SECRET_123".into(),
            refresh_token: "REFRESH_999".into(),
            parent_folder_id: "folder_abc".into(),
        };
        let summary = cfg.public_summary().to_string();
        assert!(!summary.contains("TOP_SECRET_123"));
        assert!(!summary.contains("REFRESH_999"));
        assert!(summary.contains("folder_abc"));

        let tg = StorageConfig::Telegram {
            bot_token: "123456:SECRET_BOT_TOK_XYZ".into(),
            chat_id: "-1001234567890".into(),
            topic_thread_id: "77".into(),
            api_base_url: String::new(),
        };
        let tg_summary = tg.public_summary().to_string();
        assert!(!tg_summary.contains("SECRET_BOT_TOK_XYZ"));
        assert!(tg_summary.contains("-1001234567890"));
    }
}
