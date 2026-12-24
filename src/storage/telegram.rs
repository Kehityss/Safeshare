use super::{
    ConnectionTestResult, StorageBackend, StorageConfig, UploadedRemote, sanitize_filename,
    sanitize_folder_name,
};
use anyhow::{Context, Result, anyhow};
use async_trait::async_trait;
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize)]
pub struct DetectedTelegramChat {
    pub chat_id: String,
    pub title: String,
    pub chat_type: String,
    pub username: Option<String>,
    pub is_forum: bool,
}

pub struct TelegramStorage {
    client: reqwest::Client,
    bot_token: String,
    chat_id: String,
    topic_thread_id: Option<i64>,
    api_base_url: String,
}

impl TelegramStorage {
    pub fn new(config: StorageConfig) -> Result<Self> {
        let StorageConfig::Telegram {
            bot_token,
            chat_id,
            topic_thread_id,
            api_base_url,
        } = config
        else {
            return Err(anyhow!("invalid config for TelegramStorage"));
        };
        if bot_token.trim().is_empty() || chat_id.trim().is_empty() {
            return Err(anyhow!("Telegram Bot Token and Chat ID are required"));
        }
        let base = if api_base_url.trim().is_empty() {
            "https://api.telegram.org".to_string()
        } else {
            api_base_url.trim().trim_end_matches('/').to_string()
        };
        let parsed_topic = topic_thread_id.trim().parse::<i64>().ok().filter(|n| *n > 0);
        Ok(Self {
            client: reqwest::Client::new(),
            bot_token: bot_token.trim().to_string(),
            chat_id: chat_id.trim().to_string(),
            topic_thread_id: parsed_topic,
            api_base_url: base,
        })
    }

    fn bot_api(&self, method: &str) -> String {
        format!("{}/bot{}/{}", self.api_base_url, self.bot_token, method)
    }

    fn file_url(&self, file_path: &str) -> String {
        let trimmed = file_path.trim_start_matches('/');
        format!("{}/file/bot{}/{}", self.api_base_url, self.bot_token, trimmed)
    }

    async fn call_get(&self, method: &str, params: &[(&str, &str)]) -> Result<serde_json::Value> {
        let res = self
            .client
            .get(self.bot_api(method))
            .query(params)
            .send()
            .await?;
        let status = res.status();
        let val: serde_json::Value = res.json().await.context("Invalid JSON from Telegram API")?;
        if !status.is_success() || val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let desc = val
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("Telegram API error");
            return Err(anyhow!("Telegram {method} failed ({status}): {desc}"));
        }
        Ok(val.get("result").cloned().unwrap_or(serde_json::Value::Null))
    }

    async fn call_post_json(
        &self,
        method: &str,
        body: serde_json::Value,
    ) -> Result<serde_json::Value> {
        let res = self
            .client
            .post(self.bot_api(method))
            .json(&body)
            .send()
            .await?;
        let status = res.status();
        let val: serde_json::Value = res.json().await.context("Invalid JSON from Telegram API")?;
        if !status.is_success() || val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let desc = val
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("Telegram API error");
            return Err(anyhow!("Telegram {method} failed ({status}): {desc}"));
        }
        Ok(val.get("result").cloned().unwrap_or(serde_json::Value::Null))
    }
}

pub fn build_remote_file_ref(chat_id: &str, message_id: i64, file_id: &str) -> String {
    format!("tg|{chat_id}|{message_id}|{file_id}")
}

pub fn parse_remote_file_ref(raw: &str) -> Option<(String, i64, String)> {
    let mut parts = raw.splitn(4, '|');
    let tag = parts.next()?;
    if tag != "tg" {
        return None;
    }
    let chat = parts.next()?.to_string();
    let msg_id = parts.next()?.parse::<i64>().ok()?;
    let file_id = parts.next()?.to_string();
    if chat.is_empty() || file_id.is_empty() {
        return None;
    }
    Some((chat, msg_id, file_id))
}

fn build_telegram_message_link(chat: &serde_json::Value, message_id: i64) -> Option<String> {
    if let Some(username) = chat.get("username").and_then(|v| v.as_str()) {
        if !username.is_empty() {
            return Some(format!("https://t.me/{username}/{message_id}"));
        }
    }
    let cid = chat.get("id").and_then(|v| v.as_i64())?;
    let s = cid.to_string();
    s.strip_prefix("-100")
        .map(|internal| format!("https://t.me/c/{internal}/{message_id}"))
}

fn extract_file_id_from_message(msg: &serde_json::Value) -> Option<String> {
    for key in ["document", "video", "animation", "audio", "voice", "video_note"] {
        if let Some(fid) = msg
            .get(key)
            .and_then(|v| v.get("file_id"))
            .and_then(|v| v.as_str())
        {
            return Some(fid.to_string());
        }
    }
    if let Some(arr) = msg.get("photo").and_then(|v| v.as_array()) {
        if let Some(last) = arr.last() {
            if let Some(fid) = last.get("file_id").and_then(|v| v.as_str()) {
                return Some(fid.to_string());
            }
        }
    }
    None
}

pub async fn detect_recent_chats(
    bot_token: &str,
    api_base_url: Option<&str>,
) -> Result<(String, Vec<DetectedTelegramChat>)> {
    let token = bot_token.trim();
    if token.is_empty() {
        return Err(anyhow!("Bot token is required"));
    }
    let base = api_base_url
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "https://api.telegram.org".to_string());

    let client = reqwest::Client::new();
    let me_res: serde_json::Value = client
        .get(format!("{base}/bot{token}/getMe"))
        .send()
        .await?
        .json()
        .await?;
    if me_res.get("ok").and_then(|v| v.as_bool()) != Some(true) {
        let desc = me_res
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or("Invalid bot token");
        return Err(anyhow!("{desc}"));
    }
    let bot_username = me_res
        .pointer("/result/username")
        .and_then(|v| v.as_str())
        .unwrap_or("bot")
        .to_string();

    let upd_res: serde_json::Value = client
        .get(format!("{base}/bot{token}/getUpdates?limit=100"))
        .send()
        .await?
        .json()
        .await?;
    let mut map: BTreeMap<String, DetectedTelegramChat> = BTreeMap::new();
    if let Some(updates) = upd_res.get("result").and_then(|v| v.as_array()) {
        for upd in updates {
            for field in ["message", "edited_message", "channel_post", "my_chat_member", "chat_member"] {
                if let Some(chat) = upd.get(field).and_then(|m| m.get("chat")) {
                    if let Some(id_num) = chat.get("id").and_then(|v| v.as_i64()) {
                        let cid = id_num.to_string();
                        let title = chat
                            .get("title")
                            .and_then(|v| v.as_str())
                            .or_else(|| chat.get("username").and_then(|v| v.as_str()))
                            .or_else(|| chat.get("first_name").and_then(|v| v.as_str()))
                            .unwrap_or(&cid)
                            .to_string();
                        let chat_type = chat
                            .get("type")
                            .and_then(|v| v.as_str())
                            .unwrap_or("chat")
                            .to_string();
                        let username = chat
                            .get("username")
                            .and_then(|v| v.as_str())
                            .map(String::from);
                        let is_forum = chat
                            .get("is_forum")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false);
                        map.insert(
                            cid.clone(),
                            DetectedTelegramChat {
                                chat_id: cid,
                                title,
                                chat_type,
                                username,
                                is_forum,
                            },
                        );
                    }
                }
            }
        }
    }

    Ok((bot_username, map.into_values().collect()))
}

#[async_trait]
impl StorageBackend for TelegramStorage {
    async fn ensure_event_folder(
        &self,
        folder_name: &str,
        cached_remote_folder_id: Option<&str>,
    ) -> Result<String> {
        if let Some(tid) = self.topic_thread_id {
            return Ok(tid.to_string());
        }
        if let Some(cached) = cached_remote_folder_id.filter(|s| !s.trim().is_empty()) {
            return Ok(cached.to_string());
        }
        // If target chat is a Forum Supergroup, create a dedicated topic per event folder
        if let Ok(chat) = self.call_get("getChat", &[("chat_id", &self.chat_id)]).await {
            if chat.get("is_forum").and_then(|v| v.as_bool()) == Some(true) {
                let topic_name = sanitize_folder_name(folder_name);
                if let Ok(topic) = self
                    .call_post_json(
                        "createForumTopic",
                        serde_json::json!({
                            "chat_id": self.chat_id,
                            "name": topic_name
                        }),
                    )
                    .await
                {
                    if let Some(tid) = topic.get("message_thread_id").and_then(|v| v.as_i64()) {
                        return Ok(tid.to_string());
                    }
                }
            }
        }
        Ok("main".to_string())
    }

    async fn upload_file(
        &self,
        event_folder_name: &str,
        remote_folder_id: &str,
        stored_filename: &str,
        mime_type: &str,
        local_path: &Path,
    ) -> Result<UploadedRemote> {
        let bytes = tokio::fs::read(local_path).await?;
        let safe_name = sanitize_filename(stored_filename);
        let safe_folder = sanitize_folder_name(event_folder_name);
        let caption = format!("{safe_folder} · {safe_name}");

        let part = reqwest::multipart::Part::bytes(bytes)
            .file_name(safe_name)
            .mime_str(mime_type)?;
        let mut form = reqwest::multipart::Form::new()
            .text("chat_id", self.chat_id.clone())
            .text("caption", caption)
            .part("document", part);

        let effective_thread = self
            .topic_thread_id
            .or_else(|| remote_folder_id.trim().parse::<i64>().ok().filter(|n| *n > 0));
        if let Some(tid) = effective_thread {
            form = form.text("message_thread_id", tid.to_string());
        }

        let res = self
            .client
            .post(self.bot_api("sendDocument"))
            .multipart(form)
            .send()
            .await?;
        let status = res.status();
        let val: serde_json::Value = res.json().await.context("Invalid JSON from Telegram sendDocument")?;
        if !status.is_success() || val.get("ok").and_then(|v| v.as_bool()) != Some(true) {
            let desc = val
                .get("description")
                .and_then(|v| v.as_str())
                .unwrap_or("Telegram upload failed");
            return Err(anyhow!("Telegram sendDocument failed ({status}): {desc}"));
        }

        let msg = val.get("result").cloned().unwrap_or(serde_json::Value::Null);
        let message_id = msg
            .get("message_id")
            .and_then(|v| v.as_i64())
            .ok_or_else(|| anyhow!("Missing message_id in Telegram response"))?;
        let file_id = extract_file_id_from_message(&msg)
            .ok_or_else(|| anyhow!("Missing file_id in Telegram response"))?;
        let resolved_chat_id = msg
            .pointer("/chat/id")
            .and_then(|v| v.as_i64())
            .map(|n| n.to_string())
            .unwrap_or_else(|| self.chat_id.clone());

        let remote_web_url = msg
            .get("chat")
            .and_then(|chat| build_telegram_message_link(chat, message_id));

        Ok(UploadedRemote {
            remote_file_id: build_remote_file_ref(&resolved_chat_id, message_id, &file_id),
            remote_web_url,
        })
    }

    async fn download_bytes(
        &self,
        _event_folder_name: &str,
        _stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<Vec<u8>> {
        let (_, _, file_id) = parse_remote_file_ref(remote_file_id)
            .unwrap_or_else(|| (self.chat_id.clone(), 0, remote_file_id.to_string()));
        let info = self.call_get("getFile", &[("file_id", &file_id)]).await?;
        let file_path = info
            .get("file_path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("Telegram getFile did not return file_path"))?;
        let res = self.client.get(self.file_url(file_path)).send().await?;
        if !res.status().is_success() {
            return Err(anyhow!("Telegram file download failed ({})", res.status()));
        }
        Ok(res.bytes().await?.to_vec())
    }

    async fn delete_file(
        &self,
        _event_folder_name: &str,
        _stored_filename: &str,
        remote_file_id: &str,
    ) -> Result<()> {
        let Some((chat_id, msg_id, _)) = parse_remote_file_ref(remote_file_id) else {
            return Ok(());
        };
        if msg_id <= 0 {
            return Ok(());
        }
        let _ = self
            .call_post_json(
                "deleteMessage",
                serde_json::json!({
                    "chat_id": chat_id,
                    "message_id": msg_id
                }),
            )
            .await;
        Ok(())
    }

    async fn test_connection(&self) -> Result<ConnectionTestResult> {
        let me = self.call_get("getMe", &[]).await?;
        let bot_username = me
            .get("username")
            .and_then(|v| v.as_str())
            .unwrap_or("bot");
        let chat = self.call_get("getChat", &[("chat_id", &self.chat_id)]).await?;
        let title = chat
            .get("title")
            .and_then(|v| v.as_str())
            .or_else(|| chat.get("username").and_then(|v| v.as_str()))
            .or_else(|| chat.get("first_name").and_then(|v| v.as_str()))
            .unwrap_or(&self.chat_id);
        let chat_type = chat
            .get("type")
            .and_then(|v| v.as_str())
            .unwrap_or("chat");
        let is_forum = chat.get("is_forum").and_then(|v| v.as_bool()).unwrap_or(false);

        Ok(ConnectionTestResult {
            ok: true,
            message: format!("Connected @{bot_username} → {title} ({chat_type})"),
            details: Some(if is_forum {
                "Forum topics enabled — each event creates a separate topic unless Topic ID is fixed."
                    .into()
            } else {
                format!("Chat ID: {}", self.chat_id)
            }),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrips_remote_file_ref() {
        let r = build_remote_file_ref("-1001234567890", 42, "BQACAgUAAxkBAAI");
        assert_eq!(
            parse_remote_file_ref(&r),
            Some(("-1001234567890".into(), 42, "BQACAgUAAxkBAAI".into()))
        );
        assert!(parse_remote_file_ref("plain-file-id").is_none());
    }
}
