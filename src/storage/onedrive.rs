use super::{ConnectionTestResult, StorageBackend, StorageConfig, UploadedRemote, sanitize_filename, sanitize_folder_name};
use anyhow::{Context, Result, anyhow};
use async_trait::async_trait;
use serde::Deserialize;
use std::path::Path;
use tokio::io::AsyncReadExt;

pub struct OneDriveGraphStorage {
    client: reqwest::Client,
    client_id: String,
    tenant_id: String,
    client_secret: String,
    refresh_token: String,
    drive_user_id: String,
    root_folder_id: String,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
}

#[derive(Deserialize)]
struct GraphItem {
    id: String,
    #[serde(rename = "webUrl")]
    web_url: Option<String>,
}

#[derive(Deserialize)]
struct UploadSessionResp {
    #[serde(rename = "uploadUrl")]
    upload_url: String,
}

impl OneDriveGraphStorage {
    pub fn new(config: StorageConfig) -> Result<Self> {
        let StorageConfig::OnedriveGraph {
            client_id,
            tenant_id,
            client_secret,
            refresh_token,
            drive_user_id,
            root_folder_id,
            ..
        } = config
        else {
            return Err(anyhow!("invalid config for OneDriveGraphStorage"));
        };
        if client_id.trim().is_empty() {
            return Err(anyhow!("OneDrive Client ID is required"));
        }
        Ok(Self {
            client: reqwest::Client::new(),
            client_id: client_id.trim().to_string(),
            tenant_id: if tenant_id.trim().is_empty() {
                "common".to_string()
            } else {
                tenant_id.trim().to_string()
            },
            client_secret: client_secret.trim().to_string(),
            refresh_token: refresh_token.trim().to_string(),
            drive_user_id: drive_user_id.trim().to_string(),
            root_folder_id: root_folder_id.trim().to_string(),
        })
    }

    fn drive_prefix(&self) -> String {
        if self.drive_user_id.is_empty() {
            "https://graph.microsoft.com/v1.0/me/drive".to_string()
        } else {
            format!(
                "https://graph.microsoft.com/v1.0/users/{}/drive",
                urlencoding::encode(&self.drive_user_id)
            )
        }
    }

    async fn fetch_access_token(&self) -> Result<String> {
        let url = format!(
            "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
            urlencoding::encode(&self.tenant_id)
        );
        let mut form = vec![("client_id", self.client_id.as_str())];
        if !self.refresh_token.is_empty() {
            form.push(("grant_type", "refresh_token"));
            form.push(("refresh_token", self.refresh_token.as_str()));
            form.push(("scope", "Files.ReadWrite offline_access User.Read"));
            if !self.client_secret.is_empty() {
                form.push(("client_secret", self.client_secret.as_str()));
            }
        } else if !self.client_secret.is_empty() {
            form.push(("grant_type", "client_credentials"));
            form.push(("client_secret", self.client_secret.as_str()));
            form.push(("scope", "https://graph.microsoft.com/.default"));
        } else {
            return Err(anyhow!(
                "OneDrive requires either a Refresh Token or Client Secret"
            ));
        }

        let resp = self.client.post(&url).form(&form).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("Microsoft token error {status}: {text}"));
        }
        let parsed: TokenResponse = resp.json().await?;
        Ok(parsed.access_token)
    }

    pub async fn list_child_folders(&self, parent_id: Option<&str>) -> Result<Vec<(String, String)>> {
        let token = self.fetch_access_token().await?;
        let pid = parent_id.unwrap_or(&self.root_folder_id);
        let url = if pid.is_empty() || pid == "root" {
            format!("{}/root/children?$select=id,name,folder", self.drive_prefix())
        } else {
            format!(
                "{}/items/{}/children?$select=id,name,folder",
                self.drive_prefix(),
                urlencoding::encode(pid)
            )
        };
        let resp = self.client.get(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() {
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("OneDrive folder list error: {text}"));
        }
        let v: serde_json::Value = resp.json().await?;
        let mut out = Vec::new();
        if let Some(arr) = v.get("value").and_then(|x| x.as_array()) {
            for item in arr {
                if item.get("folder").is_some() {
                    if let (Some(id), Some(name)) = (
                        item.get("id").and_then(|s| s.as_str()),
                        item.get("name").and_then(|s| s.as_str()),
                    ) {
                        out.push((id.to_string(), name.to_string()));
                    }
                }
            }
        }
        Ok(out)
    }
}

#[async_trait]
impl StorageBackend for OneDriveGraphStorage {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        cached_remote_folder_id: Option<&str>,
    ) -> Result<String> {
        let token = self.fetch_access_token().await?;
        if let Some(cached) = cached_remote_folder_id {
            if !cached.is_empty() {
                let check_url = format!(
                    "{}/items/{}",
                    self.drive_prefix(),
                    urlencoding::encode(cached)
                );
                let check = self.client.get(&check_url).bearer_auth(&token).send().await?;
                if check.status().is_success() {
                    return Ok(cached.to_string());
                }
            }
        }

        let safe_name = sanitize_folder_name(folder_name);
        let children_url = if self.root_folder_id.is_empty() || self.root_folder_id == "root" {
            format!("{}/root/children", self.drive_prefix())
        } else {
            format!(
                "{}/items/{}/children",
                self.drive_prefix(),
                urlencoding::encode(&self.root_folder_id)
            )
        };

        let list_resp = self
            .client
            .get(format!("{children_url}?$select=id,name,folder"))
            .bearer_auth(&token)
            .send()
            .await?;
        if list_resp.status().is_success() {
            let v: serde_json::Value = list_resp.json().await?;
            if let Some(arr) = v.get("value").and_then(|x| x.as_array()) {
                for item in arr {
                    if item.get("folder").is_some()
                        && item.get("name").and_then(|n| n.as_str()) == Some(&safe_name)
                    {
                        if let Some(id) = item.get("id").and_then(|s| s.as_str()) {
                            return Ok(id.to_string());
                        }
                    }
                }
            }
        }

        let body = serde_json::json!({
            "name": safe_name,
            "folder": {},
            "@microsoft.graph.conflictBehavior": "fail"
        });
        let create_resp = self
            .client
            .post(&children_url)
            .bearer_auth(&token)
            .json(&body)
            .send()
            .await?;
        if !create_resp.status().is_success() {
            let status = create_resp.status();
            let text = create_resp.text().await.unwrap_or_default();
            return Err(anyhow!("OneDrive create folder failed {status}: {text}"));
        }
        let item: GraphItem = create_resp.json().await?;
        Ok(item.id)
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
        let meta = tokio::fs::metadata(local_path).await?;
        let len = meta.len();

        if len <= 4 * 1024 * 1024 {
            let bytes = tokio::fs::read(local_path).await?;
            let url = format!(
                "{}/items/{}:/{}:/content",
                self.drive_prefix(),
                urlencoding::encode(remote_folder_id),
                urlencoding::encode(&safe_file)
            );
            let resp = self
                .client
                .put(&url)
                .bearer_auth(&token)
                .header("Content-Type", mime_type)
                .body(bytes)
                .send()
                .await?;
            if !resp.status().is_success() {
                let status = resp.status();
                let text = resp.text().await.unwrap_or_default();
                return Err(anyhow!("OneDrive upload failed {status}: {text}"));
            }
            let item: GraphItem = resp.json().await?;
            return Ok(UploadedRemote {
                remote_file_id: item.id,
                remote_web_url: item.web_url,
            });
        }

        // Chunked upload session (> 4 MiB)
        let session_url = format!(
            "{}/items/{}:/{}:/createUploadSession",
            self.drive_prefix(),
            urlencoding::encode(remote_folder_id),
            urlencoding::encode(&safe_file)
        );
        let sess_resp = self
            .client
            .post(&session_url)
            .bearer_auth(&token)
            .json(&serde_json::json!({
                "item": { "@microsoft.graph.conflictBehavior": "rename", "name": safe_file }
            }))
            .send()
            .await?;
        if !sess_resp.status().is_success() {
            let text = sess_resp.text().await.unwrap_or_default();
            return Err(anyhow!("OneDrive createUploadSession failed: {text}"));
        }
        let session: UploadSessionResp = sess_resp.json().await?;

        let mut file = tokio::fs::File::open(local_path).await?;
        let chunk_size = 3_276_800usize; // 3.125 MiB (multiple of 320 KiB)
        let mut offset: u64 = 0;
        let mut buf = vec![0u8; chunk_size];

        loop {
            let n = file.read(&mut buf).await?;
            if n == 0 {
                return Err(anyhow!("unexpected EOF in OneDrive chunked upload"));
            }
            let end = offset + n as u64 - 1;
            let range = format!("bytes {offset}-{end}/{len}");
            let resp = self
                .client
                .put(&session.upload_url)
                .header("Content-Length", n.to_string())
                .header("Content-Range", range)
                .body(buf[..n].to_vec())
                .send()
                .await?;
            let status = resp.status();
            if status.as_u16() == 200 || status.as_u16() == 201 {
                let item: GraphItem = resp.json().await?;
                return Ok(UploadedRemote {
                    remote_file_id: item.id,
                    remote_web_url: item.web_url,
                });
            } else if status.as_u16() == 202 {
                offset += n as u64;
            } else {
                let text = resp.text().await.unwrap_or_default();
                return Err(anyhow!("OneDrive chunk upload failed {status}: {text}"));
            }
        }
    }

    async fn download_bytes(
        &self,
        _event_folder_name: &str,
        _stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>> {
        let token = self.fetch_access_token().await?;
        let url = format!(
            "{}/items/{}/content",
            self.drive_prefix(),
            urlencoding::encode(remote_file_id)
        );
        let resp = self.client.get(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("OneDrive download error {status}: {text}"));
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
            "{}/items/{}",
            self.drive_prefix(),
            urlencoding::encode(remote_file_id)
        );
        let resp = self.client.delete(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() && resp.status().as_u16() != 404 {
            let text = resp.text().await.unwrap_or_default();
            return Err(anyhow!("OneDrive delete error: {text}"));
        }
        Ok(())
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult> {
        let token = self.fetch_access_token().await?;
        let url = if self.root_folder_id.is_empty() || self.root_folder_id == "root" {
            format!("{}/root", self.drive_prefix())
        } else {
            format!(
                "{}/items/{}",
                self.drive_prefix(),
                urlencoding::encode(&self.root_folder_id)
            )
        };
        let resp = self.client.get(&url).bearer_auth(&token).send().await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Ok(ConnectionTestResult {
                ok: false,
                message: format!("OneDrive Graph returned {status}"),
                details: Some(text),
            });
        }
        let v: serde_json::Value = resp.json().await?;
        let name = v.get("name").and_then(|s| s.as_str()).unwrap_or("OneDrive Root");
        Ok(ConnectionTestResult {
            ok: true,
            message: format!("Connected to OneDrive folder: {name}"),
            details: v.get("webUrl").and_then(|s| s.as_str()).map(String::from),
        })
    }
}

pub fn build_oauth_authorize_url(client_id: &str, tenant_id: &str, redirect_uri: &str, state: &str) -> String {
    let tid = if tenant_id.trim().is_empty() { "common" } else { tenant_id.trim() };
    format!(
        "https://login.microsoftonline.com/{}/oauth2/v2.0/authorize?client_id={}&response_type=code&redirect_uri={}&response_mode=query&scope={}&state={}",
        urlencoding::encode(tid),
        urlencoding::encode(client_id.trim()),
        urlencoding::encode(redirect_uri),
        urlencoding::encode("Files.ReadWrite offline_access User.Read"),
        urlencoding::encode(state),
    )
}

pub async fn exchange_oauth_code(
    client_id: &str,
    tenant_id: &str,
    client_secret: &str,
    code: &str,
    redirect_uri: &str,
) -> Result<String> {
    let tid = if tenant_id.trim().is_empty() { "common" } else { tenant_id.trim() };
    let url = format!(
        "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
        urlencoding::encode(tid)
    );
    let mut form = vec![
        ("client_id", client_id.trim()),
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect_uri),
        ("scope", "Files.ReadWrite offline_access User.Read"),
    ];
    if !client_secret.trim().is_empty() {
        form.push(("client_secret", client_secret.trim()));
    }
    let resp = reqwest::Client::new().post(&url).form(&form).send().await?;
    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        return Err(anyhow!("Microsoft OAuth code exchange failed: {text}"));
    }
    let v: serde_json::Value = resp.json().await?;
    v.get("refresh_token")
        .and_then(|s| s.as_str())
        .map(String::from)
        .context("Microsoft OAuth response did not include refresh_token (ensure offline_access scope)")
}
