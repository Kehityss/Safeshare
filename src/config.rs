use anyhow::{Context, Result};
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub host: String,
    pub port: u16,
    pub data_dir: PathBuf,
    pub public_url: String,
    pub oauth_redirect_base_url: String,
    pub admin_username: String,
    pub admin_password: String,
    pub master_key: [u8; 32],
    pub allowed_origins: Vec<String>,
    pub frame_ancestors: String,
    pub webhook_url: Option<String>,
    pub google_client_id: String,
    pub google_client_secret: String,
    pub google_drive_scope: String,
    pub microsoft_client_id: String,
    pub microsoft_client_secret: String,
    pub microsoft_tenant_id: String,
}

impl AppConfig {
    pub fn from_env() -> Result<Self> {
        let _ = dotenvy::dotenv();
        let host = std::env::var("HOST").unwrap_or_else(|_| "0.0.0.0".to_string());
        let port = std::env::var("PORT")
            .ok()
            .and_then(|v| v.parse().ok())
            .unwrap_or(8080);
        let data_dir = PathBuf::from(
            std::env::var("DATA_DIR").unwrap_or_else(|_| "./data".to_string()),
        );
        std::fs::create_dir_all(&data_dir)
            .with_context(|| format!("failed to create data dir {}", data_dir.display()))?;
        std::fs::create_dir_all(data_dir.join("stage"))?;
        std::fs::create_dir_all(data_dir.join("thumbs"))?;
        std::fs::create_dir_all(data_dir.join("uploads"))?;

        let public_url = std::env::var("PUBLIC_URL")
            .unwrap_or_else(|_| format!("http://localhost:{port}"));
        let oauth_redirect_base_url = std::env::var("OAUTH_REDIRECT_BASE_URL")
            .ok()
            .map(|s| s.trim().trim_end_matches('/').to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| public_url.trim_end_matches('/').to_string());

        let admin_username =
            std::env::var("ADMIN_USERNAME").unwrap_or_else(|_| "admin".to_string());
        let admin_password = std::env::var("ADMIN_PASSWORD")
            .unwrap_or_else(|_| "changeme-picpool".to_string());

        let master_key = load_or_create_master_key(&data_dir)?;

        let allowed_origins = std::env::var("ALLOWED_ORIGINS")
            .unwrap_or_else(|_| "*".to_string())
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();

        let frame_ancestors = std::env::var("FRAME_ANCESTORS").unwrap_or_else(|_| {
            "'self' https://*.zoho.com https://*.zohocreator.com https://*.zoho.in".to_string()
        });

        let webhook_url = std::env::var("WEBHOOK_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty());

        let google_client_id = std::env::var("GOOGLE_CLIENT_ID").unwrap_or_default().trim().to_string();
        let google_client_secret = std::env::var("GOOGLE_CLIENT_SECRET").unwrap_or_default().trim().to_string();
        let google_drive_scope = std::env::var("GOOGLE_DRIVE_SCOPE")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "https://www.googleapis.com/auth/drive".to_string());
        let microsoft_client_id = std::env::var("MICROSOFT_CLIENT_ID").unwrap_or_default().trim().to_string();
        let microsoft_client_secret = std::env::var("MICROSOFT_CLIENT_SECRET").unwrap_or_default().trim().to_string();
        let microsoft_tenant_id = std::env::var("MICROSOFT_TENANT_ID")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "common".to_string());

        Ok(Self {
            host,
            port,
            data_dir,
            public_url,
            oauth_redirect_base_url,
            admin_username,
            admin_password,
            master_key,
            allowed_origins,
            frame_ancestors,
            webhook_url,
            google_client_id,
            google_client_secret,
            google_drive_scope,
            microsoft_client_id,
            microsoft_client_secret,
            microsoft_tenant_id,
        })
    }

    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("safeshare.db")
    }

    pub fn stage_dir(&self) -> PathBuf {
        self.data_dir.join("stage")
    }

    pub fn thumbs_dir(&self) -> PathBuf {
        self.data_dir.join("thumbs")
    }

    pub fn default_uploads_dir(&self) -> PathBuf {
        self.data_dir.join("uploads")
    }
}

fn load_or_create_master_key(data_dir: &std::path::Path) -> Result<[u8; 32]> {
    for var_name in ["TOKEN_ENCRYPTION_KEY", "SAFESHARE_MASTER_KEY"] {
        if let Ok(raw) = std::env::var(var_name) {
            let trimmed = raw.trim();
            if !trimmed.is_empty() {
                if trimmed.len() == 64 {
                    if let Ok(bytes) = hex::decode(trimmed) {
                        if let Ok(arr) = bytes.try_into() {
                            return Ok(arr);
                        }
                    }
                }
                use sha2::{Digest, Sha256};
                let mut hasher = Sha256::new();
                hasher.update(trimmed.as_bytes());
                return Ok(hasher.finalize().into());
            }
        }
    }

    let key_file = data_dir.join("master.key");
    if key_file.exists() {
        let hex_str = std::fs::read_to_string(&key_file)?;
        let bytes = hex::decode(hex_str.trim()).context("invalid master.key hex")?;
        let arr: [u8; 32] = bytes
            .try_into()
            .map_err(|_| anyhow::anyhow!("master.key must be 32 bytes"))?;
        return Ok(arr);
    }

    let mut key = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut key);
    std::fs::write(&key_file, hex::encode(key))?;
    Ok(key)
}
