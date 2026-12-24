use super::{ConnectionTestResult, StorageBackend, StorageConfig, UploadedRemote, sanitize_filename, sanitize_folder_name};
use anyhow::{Context, Result, anyhow};
use async_trait::async_trait;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use reqwest::multipart::{Form, Part};
use serde::{Deserialize, Serialize};
use std::path::Path;

pub struct GoogleDriveStorage {
    client: reqwest::Client,
    auth_mode: String,
    service_account_json: String,
    client_id: String,
    client_secret: String,
    refresh_token: String,
    parent_folder_id: String,
}

#[derive(Deserialize)]
struct ServiceAccountKey {
    client_email: String,
    private_key: String,
    #[serde(default = "default_token_uri")]
    token_uri: String,
}

fn default_token_uri() -> String {
    "https://oauth2.googleapis.com/token".to_string()
}

#[derive(Serialize)]
struct JwtClaims<'a> {
    iss: &'a str,
    scope: &'a str,
    aud: &'a str,
    exp: i64,
    iat: i64,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct DriveFileResp {
    id: String,
    #[serde(rename = "webViewLink")]
    web_view_link: Option<String>,
    name: Option<String>,
}

impl GoogleDriveStorage {
    pub fn new(config: StorageConfig) -> Result<Self> {
        let StorageConfig::Gdrive {
            auth_mode,
            service_account_json,
            client_id,
            client_secret,
            refresh_token,
            parent_folder_id,
        } = config
        else {
            return Err(anyhow!("invalid config for GoogleDriveStorage"));
        };
        let normalized_folder = extract_drive_folder_id(&parent_folder_id);
        if normalized_folder.is_empty() {
            return Err(anyhow!("Google Drive Parent Folder ID or URL is required"));
        }
        Ok(Self {
            client: reqwest::Client::new(),
            auth_mode,
            service_account_json,
            client_id: client_id.trim().to_string(),
            client_secret: client_secret.trim().to_string(),
            refresh_token: refresh_token.trim().to_string(),
            parent_folder_id: normalized_folder,
        })
    }

    async fn fetch_access_token(&self) -> Result<String> {
        if self.auth_mode == "service_account" {
            let sa: ServiceAccountKey = serde_json::from_str(&self.service_account_json)
                .context("invalid Google Service Account JSON")?;
            let now = chrono::Utc::now().timestamp();
            let claims = JwtClaims {
                iss: &sa.client_email,
                scope: "https://www.googleapis.com/auth/drive",
                aud: &sa.token_uri,
                iat: now,
                exp: now + 3600,
            };
            let key = EncodingKey::from_rsa_pem(sa.private_key.as_bytes())
                .context("invalid RSA private_key in Service Account JSON")?;
            let jwt = encode(&Header::new(Algorithm::RS256), &claims, &key)
                .context("failed to sign Google JWT")?;

            let resp = self
                .client
                .post(&sa.token_uri)
                .form(&[
                    ("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer"),
                    ("assertion", jwt.as_str()),
                ])
                .send()
                .await?;
            if !resp.status().is_success() {
                let text = resp.text().await.unwrap_or_default();
                return Err(anyhow!("Google Service Account token error: {text}"));
            }
            let parsed: TokenResponse = resp.json().await?;
            return Ok(parsed.access_token);
        }

        if self.client_id.is_empty() || self.client_secret.is_empty() || self.refresh_token.is_empty() {
            return Err(anyhow!(
                "Google Drive OAuth requires Client ID, Client Secret, and Refresh Token"
            ));
        }

        let resp = self
            .client
            .post("https://oauth2.googleapis.com/token")
            .form(&[
                ("client_id", self.client_id.as_str()),
                ("client_secret", self.client_secret.as_str()),
                ("refresh_token", self.refresh_token.as_str()),
                ("grant_type", "refresh_token"),
            ])
            .send()
            .await?;
        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google OAuth refresh error: {text}"));
        }
        let parsed: TokenResponse = resp.json().await?;
        Ok(parsed.access_token)
    }
}

#[async_trait]
impl StorageBackend for GoogleDriveStorage {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        cached_remote_folder_id: Option<&str>,
    ) -> Result<String> {
        let token = self.fetch_access_token().await?;
        if let Some(cached) = cached_remote_folder_id {
            if !cached.is_empty() {
                let check = self
                    .client
                    .get(format!(
                        "https://www.googleapis.com/drive/v3/files/{}?fields=id,trashed&supportsAllDrives=true",
                        urlencoding::encode(cached)
                    ))
                    .bearer_auth(&token)
                    .send()
                    .await?;
                if check.status().is_success() {
                    let v: serde_json::Value = check.json().await?;
                    if v.get("trashed").and_then(|b| b.as_bool()) != Some(true) {
                        return Ok(cached.to_string());
                    }
                }
            }
        }

        let safe_name = sanitize_folder_name(folder_name);
        let escaped_name = safe_name.replace('\'', "\\'");
        let query = format!(
            "name = '{escaped_name}' and '{}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
            self.parent_folder_id
        );
        let list_url = format!(
            "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true",
            urlencoding::encode(&query)
        );
        let list_resp = self.client.get(&list_url).bearer_auth(&token).send().await?;
        if list_resp.status().is_success() {
            let v: serde_json::Value = list_resp.json().await?;
            if let Some(id) = v
                .get("files")
                .and_then(|f| f.as_array())
                .and_then(|arr| arr.first())
                .and_then(|f| f.get("id"))
                .and_then(|s| s.as_str())
            {
                return Ok(id.to_string());
            }
        }

        let create_resp = self
            .client
            .post("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id")
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "name": safe_name,
                "mimeType": "application/vnd.google-apps.folder",
                "parents": [self.parent_folder_id]
            }))
            .send()
            .await?;
        if !create_resp.status().is_success() {
            let status = create_resp.status();
            let text = create_resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google Drive create folder failed {status}: {text}"));
        }
        let created: DriveFileResp = create_resp.json().await?;
        Ok(created.id)
    }

    async fn upload_file(
        &self,
        _event_folder_name: &str,
        remote_folder_id: &str,
        stored_filename: &str,
        mime_type: &str,
        local_path: &Path,
    ) -> Result<UploadedRemote> {
        let token = self.fetch_access_token().await?;
        let safe_file = sanitize_filename(stored_filename);
        let bytes = tokio::fs::read(local_path).await?;
        let metadata = serde_json::json!({
            "name": safe_file,
            "parents": [remote_folder_id]
        });

        if bytes.len() <= 5 * 1024 * 1024 {
            let meta_part = Part::text(metadata.to_string())
                .mime_str("application/json; charset=UTF-8")?;
            let file_part = Part::bytes(bytes).mime_str(mime_type)?;
            let form = Form::new()
                .part("metadata", meta_part)
                .part("file", file_part);

            let resp = self
                .client
                .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,webViewLink")
                .bearer_auth(&token)
                .multipart(form)
                .send()
                .await?;
            if !resp.status().is_success() {
                let status = resp.status();
                let text = resp.text().await.unwrap_or_default();
                return Err(anyhow!("Google Drive upload failed {status}: {text}"));
            }
            let file: DriveFileResp = resp.json().await?;
            return Ok(UploadedRemote {
                remote_file_id: file.id,
                remote_web_url: file.web_view_link,
            });
        }

        // Resumable upload for > 5 MiB
        let init_resp = self
            .client
            .post("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true&fields=id,webViewLink")
            .bearer_auth(&token)
            .header("X-Upload-Content-Type", mime_type)
            .header("X-Upload-Content-Length", bytes.len().to_string())
            .json(&metadata)
            .send()
            .await?;
        if !init_resp.status().is_success() {
            let text = init_resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google Drive resumable init failed: {text}"));
        }
        let upload_uri = init_resp
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
            .context("missing Location header from Google Drive resumable upload")?
            .to_string();

        let put_resp = self
            .client
            .put(&upload_uri)
            .header("Content-Type", mime_type)
            .body(bytes)
            .send()
            .await?;
        if !put_resp.status().is_success() {
            let status = put_resp.status();
            let text = put_resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google Drive resumable PUT failed {status}: {text}"));
        }
        let file: DriveFileResp = put_resp.json().await?;
        Ok(UploadedRemote {
            remote_file_id: file.id,
            remote_web_url: file.web_view_link,
        })
    }

    async fn download_bytes(
        &self,
        _event_folder_name: &str,
        _stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>> {
        let token = self.fetch_access_token().await?;
        let url = format!(
            "https://www.googleapis.com/drive/v3/files/{}?alt=media&supportsAllDrives=true",
            urlencoding::encode(remote_file_id)
        );
        let resp = self.client.get(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google Drive download error {status}: {text}"));
        }
        Ok(resp.bytes().await?.to_vec())
    }

    async fn delete_file(
        &self,
        _event_folder_name: &str,
        _stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<()> {
        if remote_file_id.is_empty() {
            return Ok(());
        }
        let token = self.fetch_access_token().await?;
        let url = format!(
            "https://www.googleapis.com/drive/v3/files/{}?supportsAllDrives=true",
            urlencoding::encode(remote_file_id)
        );
        let resp = self.client.delete(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() && resp.status().as_u16() != 404 {
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Google Drive delete error: {text}"));
        }
        Ok(())
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult> {
        let token = self.fetch_access_token().await?;
        let url = format!(
            "https://www.googleapis.com/drive/v3/files/{}?fields=id,name,mimeType,capabilities(canAddChildren)&supportsAllDrives=true",
            urlencoding::encode(&self.parent_folder_id)
        );
        let resp = self.client.get(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Ok(ConnectionTestResult {
                ok: false,
                message: format!("Google Drive API returned {status}"),
                details: Some(text),
            });
        }
        let info: DriveFileResp = resp.json().await?;
        let name = info.name.unwrap_or_else(|| info.id.clone());
        Ok(ConnectionTestResult {
            ok: true,
            message: format!("Connected to Google Drive folder: {name}"),
            details: Some(format!("Folder ID: {}", info.id)),
        })
    }
}

pub fn extract_drive_folder_id(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(pos) = trimmed.find("/folders/") {
        let rest = &trimmed[pos + "/folders/".len()..];
        let id = rest
            .split(['?', '/', '#'])
            .next()
            .unwrap_or("")
            .trim();
        if !id.is_empty() {
            return id.to_string();
        }
    }
    trimmed.to_string()
}

pub fn build_oauth_authorize_url(client_id: &str, redirect_uri: &str, state: &str) -> String {
    format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&state={}",
        urlencoding::encode(client_id.trim()),
        urlencoding::encode(redirect_uri),
        urlencoding::encode("https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive"),
        urlencoding::encode(state),
    )
}

pub async fn exchange_oauth_code(
    client_id: &str,
    client_secret: &str,
    code: &str,
    redirect_uri: &str,
) -> Result<String> {
    let resp = reqwest::Client::new()
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", client_id.trim()),
            ("client_secret", client_secret.trim()),
            ("code", code),
            ("redirect_uri", redirect_uri),
            ("grant_type", "authorization_code"),
        ])
        .send()
        .await?;
    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(anyhow!("Google OAuth code exchange failed: {text}"));
    }
    let v: serde_json::Value = resp.json().await?;
    v.get("refresh_token")
        .and_then(|s| s.as_str())
        .map(String::from)
        .context("Google OAuth did not return a refresh_token")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_folder_id_from_drive_url_or_raw_id() {
        assert_eq!(
            extract_drive_folder_id("https://drive.google.com/drive/folders/1AbCDefGhiJK_lmNOP?usp=sharing"),
            "1AbCDefGhiJK_lmNOP"
        );
        assert_eq!(extract_drive_folder_id("1AbCDefGhiJK_lmNOP"), "1AbCDefGhiJK_lmNOP");
    }
}
