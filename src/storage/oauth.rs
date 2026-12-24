use crate::config::AppConfig;
use anyhow::{Context, Result, anyhow};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct RemoteFolderItem {
    pub id: String,
    pub name: String,
    pub parent_id: Option<String>,
}

pub fn build_connect_url(
    cfg: &AppConfig,
    provider: &str,
    state_token: &str,
) -> Result<String> {
    let base = cfg.oauth_redirect_base_url.trim_end_matches('/');
    match provider {
        "gdrive" => {
            if cfg.google_client_id.is_empty() {
                return Err(anyhow!(
                    "GOOGLE_CLIENT_ID is not configured on the server. Set it in .env or use Advanced / Manual API."
                ));
            }
            let redirect_uri = format!("{base}/api/storage/gdrive/callback");
            let scope = format!("{} openid email profile", cfg.google_drive_scope);
            Ok(format!(
                "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&access_type=offline&prompt=consent&include_granted_scopes=true&state={}",
                urlencoding::encode(&cfg.google_client_id),
                urlencoding::encode(&redirect_uri),
                urlencoding::encode(&scope),
                urlencoding::encode(state_token),
            ))
        }
        "onedrive" => {
            if cfg.microsoft_client_id.is_empty() {
                return Err(anyhow!(
                    "MICROSOFT_CLIENT_ID is not configured on the server. Set it in .env or use Advanced / Manual API."
                ));
            }
            let redirect_uri = format!("{base}/api/storage/onedrive/callback");
            let scope = "Files.ReadWrite offline_access openid email profile User.Read";
            Ok(format!(
                "https://login.microsoftonline.com/{}/oauth2/v2.0/authorize?client_id={}&response_type=code&redirect_uri={}&response_mode=query&scope={}&prompt=consent&state={}",
                urlencoding::encode(&cfg.microsoft_tenant_id),
                urlencoding::encode(&cfg.microsoft_client_id),
                urlencoding::encode(&redirect_uri),
                urlencoding::encode(scope),
                urlencoding::encode(state_token),
            ))
        }
        _ => Err(anyhow!("Unsupported OAuth storage provider: {provider}")),
    }
}

pub async fn exchange_callback_code(
    cfg: &AppConfig,
    http: &reqwest::Client,
    provider: &str,
    code: &str,
) -> Result<(String, String)> {
    let base = cfg.oauth_redirect_base_url.trim_end_matches('/');
    match provider {
        "gdrive" => {
            let redirect_uri = format!("{base}/api/storage/gdrive/callback");
            let resp = http
                .post("https://oauth2.googleapis.com/token")
                .form(&[
                    ("client_id", cfg.google_client_id.as_str()),
                    ("client_secret", cfg.google_client_secret.as_str()),
                    ("code", code),
                    ("redirect_uri", redirect_uri.as_str()),
                    ("grant_type", "authorization_code"),
                ])
                .send()
                .await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Google OAuth token exchange failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            let access_token = v
                .get("access_token")
                .and_then(|s| s.as_str())
                .unwrap_or_default()
                .to_string();
            let refresh_token = v
                .get("refresh_token")
                .and_then(|s| s.as_str())
                .map(String::from)
                .context("Google did not return a refresh_token (ensure prompt=consent & access_type=offline)")?;

            let email = fetch_google_email(http, &access_token).await.unwrap_or_default();
            Ok((refresh_token, email))
        }
        "onedrive" => {
            let redirect_uri = format!("{base}/api/storage/onedrive/callback");
            let token_url = format!(
                "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
                urlencoding::encode(&cfg.microsoft_tenant_id)
            );
            let mut form = vec![
                ("client_id", cfg.microsoft_client_id.as_str()),
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", redirect_uri.as_str()),
                ("scope", "Files.ReadWrite offline_access openid email profile User.Read"),
            ];
            if !cfg.microsoft_client_secret.is_empty() {
                form.push(("client_secret", cfg.microsoft_client_secret.as_str()));
            }
            let resp = http.post(&token_url).form(&form).send().await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Microsoft OAuth token exchange failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            let access_token = v
                .get("access_token")
                .and_then(|s| s.as_str())
                .unwrap_or_default()
                .to_string();
            let refresh_token = v
                .get("refresh_token")
                .and_then(|s| s.as_str())
                .map(String::from)
                .context("Microsoft did not return a refresh_token")?;

            let email = fetch_microsoft_email(http, &access_token).await.unwrap_or_default();
            Ok((refresh_token, email))
        }
        _ => Err(anyhow!("Unsupported provider: {provider}")),
    }
}

pub async fn mint_access_token(
    cfg: &AppConfig,
    http: &reqwest::Client,
    provider: &str,
    refresh_token: &str,
) -> Result<String> {
    match provider {
        "gdrive" => {
            let resp = http
                .post("https://oauth2.googleapis.com/token")
                .form(&[
                    ("client_id", cfg.google_client_id.as_str()),
                    ("client_secret", cfg.google_client_secret.as_str()),
                    ("refresh_token", refresh_token),
                    ("grant_type", "refresh_token"),
                ])
                .send()
                .await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Google refresh failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            v.get("access_token")
                .and_then(|s| s.as_str())
                .map(String::from)
                .context("Missing access_token in Google refresh response")
        }
        "onedrive" => {
            let token_url = format!(
                "https://login.microsoftonline.com/{}/oauth2/v2.0/token",
                urlencoding::encode(&cfg.microsoft_tenant_id)
            );
            let mut form = vec![
                ("client_id", cfg.microsoft_client_id.as_str()),
                ("refresh_token", refresh_token),
                ("grant_type", "refresh_token"),
                ("scope", "Files.ReadWrite offline_access User.Read"),
            ];
            if !cfg.microsoft_client_secret.is_empty() {
                form.push(("client_secret", cfg.microsoft_client_secret.as_str()));
            }
            let resp = http.post(&token_url).form(&form).send().await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Microsoft refresh failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            v.get("access_token")
                .and_then(|s| s.as_str())
                .map(String::from)
                .context("Missing access_token in Microsoft refresh response")
        }
        _ => Err(anyhow!("Unsupported provider: {provider}")),
    }
}

pub async fn list_remote_folders(
    http: &reqwest::Client,
    provider: &str,
    access_token: &str,
    parent_id: Option<&str>,
) -> Result<Vec<RemoteFolderItem>> {
    match provider {
        "gdrive" => {
            let parent = parent_id.filter(|s| !s.trim().is_empty()).unwrap_or("root");
            let escaped = parent.replace('\'', "\\'");
            let q = format!(
                "'{escaped}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false"
            );
            let url = format!(
                "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name,parents)&orderBy=name&pageSize=200&supportsAllDrives=true&includeItemsFromAllDrives=true",
                urlencoding::encode(&q)
            );
            let resp = http.get(&url).bearer_auth(access_token).send().await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Google Drive folder list failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            let mut out = Vec::new();
            if let Some(arr) = v.get("files").and_then(|f| f.as_array()) {
                for item in arr {
                    if let (Some(id), Some(name)) = (
                        item.get("id").and_then(|s| s.as_str()),
                        item.get("name").and_then(|s| s.as_str()),
                    ) {
                        out.push(RemoteFolderItem {
                            id: id.to_string(),
                            name: name.to_string(),
                            parent_id: Some(parent.to_string()),
                        });
                    }
                }
            }
            Ok(out)
        }
        "onedrive" => {
            let parent = parent_id.filter(|s| !s.trim().is_empty() && *s != "root");
            let url = match parent {
                Some(pid) => format!(
                    "https://graph.microsoft.com/v1.0/me/drive/items/{}/children?$filter=folder ne null&$select=id,name&$top=200",
                    urlencoding::encode(pid)
                ),
                None => "https://graph.microsoft.com/v1.0/me/drive/root/children?$filter=folder ne null&$select=id,name&$top=200".to_string(),
            };
            let resp = http.get(&url).bearer_auth(access_token).send().await?;
            if !resp.status().is_success() {
                return Err(anyhow!("OneDrive folder list failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            let mut out = Vec::new();
            if let Some(arr) = v.get("value").and_then(|f| f.as_array()) {
                for item in arr {
                    if let (Some(id), Some(name)) = (
                        item.get("id").and_then(|s| s.as_str()),
                        item.get("name").and_then(|s| s.as_str()),
                    ) {
                        out.push(RemoteFolderItem {
                            id: id.to_string(),
                            name: name.to_string(),
                            parent_id: parent.map(String::from),
                        });
                    }
                }
            }
            out.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
            Ok(out)
        }
        _ => Err(anyhow!("Unsupported provider: {provider}")),
    }
}

pub async fn create_remote_folder(
    http: &reqwest::Client,
    provider: &str,
    access_token: &str,
    parent_id: Option<&str>,
    name: &str,
) -> Result<RemoteFolderItem> {
    let safe_name = crate::storage::sanitize_folder_name(name);
    match provider {
        "gdrive" => {
            let parent = parent_id.filter(|s| !s.trim().is_empty()).unwrap_or("root");
            let resp = http
                .post("https://www.googleapis.com/drive/v3/files?supportsAllDrives=true&fields=id,name")
                .bearer_auth(access_token)
                .json(&serde_json::json!({
                    "name": safe_name,
                    "mimeType": "application/vnd.google-apps.folder",
                    "parents": [parent]
                }))
                .send()
                .await?;
            if !resp.status().is_success() {
                return Err(anyhow!("Google Drive create folder failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            Ok(RemoteFolderItem {
                id: v.get("id").and_then(|s| s.as_str()).unwrap_or_default().to_string(),
                name: v.get("name").and_then(|s| s.as_str()).unwrap_or(&safe_name).to_string(),
                parent_id: Some(parent.to_string()),
            })
        }
        "onedrive" => {
            let parent = parent_id.filter(|s| !s.trim().is_empty() && *s != "root");
            let url = match parent {
                Some(pid) => format!(
                    "https://graph.microsoft.com/v1.0/me/drive/items/{}/children",
                    urlencoding::encode(pid)
                ),
                None => "https://graph.microsoft.com/v1.0/me/drive/root/children".to_string(),
            };
            let resp = http
                .post(&url)
                .bearer_auth(access_token)
                .json(&serde_json::json!({
                    "name": safe_name,
                    "folder": {},
                    "@microsoft.graph.conflictBehavior": "fail"
                }))
                .send()
                .await?;
            if !resp.status().is_success() {
                return Err(anyhow!("OneDrive create folder failed: {}", resp.text().await.unwrap_or_default()));
            }
            let v: serde_json::Value = resp.json().await?;
            Ok(RemoteFolderItem {
                id: v.get("id").and_then(|s| s.as_str()).unwrap_or_default().to_string(),
                name: v.get("name").and_then(|s| s.as_str()).unwrap_or(&safe_name).to_string(),
                parent_id: parent.map(String::from),
            })
        }
        _ => Err(anyhow!("Unsupported provider: {provider}")),
    }
}

async fn fetch_google_email(http: &reqwest::Client, access_token: &str) -> Result<String> {
    let resp = http
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(access_token)
        .send()
        .await?;
    let v: serde_json::Value = resp.json().await?;
    Ok(v.get("email").and_then(|s| s.as_str()).unwrap_or("").to_string())
}

async fn fetch_microsoft_email(http: &reqwest::Client, access_token: &str) -> Result<String> {
    let resp = http
        .get("https://graph.microsoft.com/v1.0/me?$select=mail,userPrincipalName")
        .bearer_auth(access_token)
        .send()
        .await?;
    let v: serde_json::Value = resp.json().await?;
    let email = v
        .get("mail")
        .and_then(|s| s.as_str())
        .filter(|s| !s.is_empty())
        .or_else(|| v.get("userPrincipalName").and_then(|s| s.as_str()))
        .unwrap_or("");
    Ok(email.to_string())
}
