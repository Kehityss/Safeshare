use anyhow::{Context, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::{Arc, Mutex};

#[derive(Clone)]
pub struct Db {
    conn: Arc<Mutex<Connection>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AdminUser {
    pub id: String,
    pub username: String,
    pub password_hash: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageTargetRow {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub is_default: bool,
    pub config_json_enc: String,
    pub public_summary_json: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventRow {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub folder_name: String,
    pub description: String,
    pub storage_target_id: Option<String>,
    pub access_code_hash: Option<String>,
    pub has_access_code: bool,
    pub moderation_mode: String,
    pub duplicate_mode: String,
    pub allow_videos: bool,
    pub max_file_size_mb: i64,
    pub max_uploads_per_event: Option<i64>,
    pub expires_at: Option<String>,
    pub keep_local_cache: bool,
    pub wall_token: String,
    pub accent_color: String,
    pub is_active: bool,
    pub webhook_url: Option<String>,
    pub remote_folder_id: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MediaItemRow {
    pub id: String,
    pub event_id: String,
    pub original_filename: String,
    pub stored_filename: String,
    pub mime_type: String,
    pub media_kind: String,
    pub size_bytes: i64,
    pub sha256_hash: String,
    pub guest_name: String,
    pub width: Option<i64>,
    pub height: Option<i64>,
    pub local_stage_path: Option<String>,
    pub thumbnail_path: Option<String>,
    pub status: String,
    pub is_favorite: bool,
    pub is_duplicate: bool,
    pub sync_status: String,
    pub remote_file_id: Option<String>,
    pub remote_web_url: Option<String>,
    pub sync_error: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncJobRow {
    pub id: String,
    pub media_id: String,
    pub event_id: String,
    pub storage_target_id: String,
    pub attempts: i64,
    pub next_run_at: String,
    pub last_error: Option<String>,
    pub status: String,
    pub updated_at: String,
}

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        let conn = Connection::open(path)
            .with_context(|| format!("failed to open sqlite db at {}", path.display()))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.pragma_update(None, "busy_timeout", 5000)?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        let db = Self {
            conn: Arc::new(Mutex::new(conn)),
        };
        db.migrate()?;
        Ok(db)
    }

    fn migrate(&self) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS admin_users (
                id TEXT PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS storage_targets (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                kind TEXT NOT NULL,
                is_default INTEGER NOT NULL DEFAULT 0,
                config_json_enc TEXT NOT NULL,
                public_summary_json TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT UNIQUE NOT NULL,
                folder_name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                storage_target_id TEXT REFERENCES storage_targets(id) ON DELETE SET NULL,
                access_code_hash TEXT,
                moderation_mode TEXT NOT NULL DEFAULT 'auto_approve',
                duplicate_mode TEXT NOT NULL DEFAULT 'flag',
                allow_videos INTEGER NOT NULL DEFAULT 1,
                max_file_size_mb INTEGER NOT NULL DEFAULT 100,
                max_uploads_per_event INTEGER,
                expires_at TEXT,
                keep_local_cache INTEGER NOT NULL DEFAULT 1,
                wall_token TEXT NOT NULL,
                accent_color TEXT NOT NULL DEFAULT '#007AFF',
                is_active INTEGER NOT NULL DEFAULT 1,
                webhook_url TEXT,
                remote_folder_id TEXT,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS media_items (
                id TEXT PRIMARY KEY,
                event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                original_filename TEXT NOT NULL,
                stored_filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                media_kind TEXT NOT NULL,
                size_bytes INTEGER NOT NULL,
                sha256_hash TEXT NOT NULL,
                guest_name TEXT NOT NULL DEFAULT '',
                width INTEGER,
                height INTEGER,
                local_stage_path TEXT,
                thumbnail_path TEXT,
                status TEXT NOT NULL DEFAULT 'approved',
                is_favorite INTEGER NOT NULL DEFAULT 0,
                is_duplicate INTEGER NOT NULL DEFAULT 0,
                sync_status TEXT NOT NULL DEFAULT 'pending',
                remote_file_id TEXT,
                remote_web_url TEXT,
                sync_error TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_media_event_hash ON media_items(event_id, sha256_hash);
            CREATE INDEX IF NOT EXISTS idx_media_event_status ON media_items(event_id, status);

            CREATE TABLE IF NOT EXISTS sync_jobs (
                id TEXT PRIMARY KEY,
                media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
                event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                storage_target_id TEXT NOT NULL REFERENCES storage_targets(id) ON DELETE CASCADE,
                attempts INTEGER NOT NULL DEFAULT 0,
                next_run_at TEXT NOT NULL,
                last_error TEXT,
                status TEXT NOT NULL DEFAULT 'queued',
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_sync_jobs_due ON sync_jobs(status, next_run_at);
            "#,
        )?;
        Ok(())
    }

    pub fn ensure_default_admin(&self, username: &str, password_hash: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM admin_users", [], |r| r.get(0))?;
        if count == 0 {
            let id = uuid::Uuid::new_v4().to_string();
            let now = chrono::Utc::now().to_rfc3339();
            conn.execute(
                "INSERT INTO admin_users (id, username, password_hash, created_at) VALUES (?1, ?2, ?3, ?4)",
                params![id, username, password_hash, now],
            )?;
        }
        Ok(())
    }

    pub fn find_admin_by_username(&self, username: &str) -> Result<Option<AdminUser>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, username, password_hash, created_at FROM admin_users WHERE username = ?1",
            params![username],
            |r| {
                Ok(AdminUser {
                    id: r.get(0)?,
                    username: r.get(1)?,
                    password_hash: r.get(2)?,
                    created_at: r.get(3)?,
                })
            },
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn update_admin_password(&self, admin_id: &str, new_hash: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE admin_users SET password_hash = ?1 WHERE id = ?2",
            params![new_hash, admin_id],
        )?;
        Ok(())
    }

    pub fn list_storage_targets(&self) -> Result<Vec<StorageTargetRow>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, kind, is_default, config_json_enc, public_summary_json, created_at, updated_at FROM storage_targets ORDER BY is_default DESC, created_at DESC",
        )?;
        let rows = stmt
            .query_map([], map_storage_target)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_storage_target(&self, id: &str) -> Result<Option<StorageTargetRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, name, kind, is_default, config_json_enc, public_summary_json, created_at, updated_at FROM storage_targets WHERE id = ?1",
            params![id],
            map_storage_target,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn get_default_storage_target(&self) -> Result<Option<StorageTargetRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, name, kind, is_default, config_json_enc, public_summary_json, created_at, updated_at FROM storage_targets WHERE is_default = 1 LIMIT 1",
            [],
            map_storage_target,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn upsert_storage_target(&self, row: &StorageTargetRow) -> Result<()> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction()?;
        if row.is_default {
            tx.execute("UPDATE storage_targets SET is_default = 0", [])?;
        }
        tx.execute(
            r#"
            INSERT INTO storage_targets (id, name, kind, is_default, config_json_enc, public_summary_json, created_at, updated_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                kind = excluded.kind,
                is_default = excluded.is_default,
                config_json_enc = excluded.config_json_enc,
                public_summary_json = excluded.public_summary_json,
                updated_at = excluded.updated_at
            "#,
            params![
                row.id,
                row.name,
                row.kind,
                row.is_default as i64,
                row.config_json_enc,
                row.public_summary_json,
                row.created_at,
                row.updated_at
            ],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn delete_storage_target(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM storage_targets WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn list_events(&self) -> Result<Vec<EventRow>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, name, slug, folder_name, description, storage_target_id, access_code_hash, moderation_mode, duplicate_mode, allow_videos, max_file_size_mb, max_uploads_per_event, expires_at, keep_local_cache, wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at FROM events ORDER BY created_at DESC",
        )?;
        let rows = stmt
            .query_map([], map_event)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_event_by_id(&self, id: &str) -> Result<Option<EventRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, name, slug, folder_name, description, storage_target_id, access_code_hash, moderation_mode, duplicate_mode, allow_videos, max_file_size_mb, max_uploads_per_event, expires_at, keep_local_cache, wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at FROM events WHERE id = ?1",
            params![id],
            map_event,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn get_event_by_slug(&self, slug: &str) -> Result<Option<EventRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, name, slug, folder_name, description, storage_target_id, access_code_hash, moderation_mode, duplicate_mode, allow_videos, max_file_size_mb, max_uploads_per_event, expires_at, keep_local_cache, wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at FROM events WHERE slug = ?1",
            params![slug],
            map_event,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn insert_event(&self, ev: &EventRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            r#"
            INSERT INTO events (
                id, name, slug, folder_name, description, storage_target_id, access_code_hash,
                moderation_mode, duplicate_mode, allow_videos, max_file_size_mb, max_uploads_per_event,
                expires_at, keep_local_cache, wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20)
            "#,
            params![
                ev.id,
                ev.name,
                ev.slug,
                ev.folder_name,
                ev.description,
                ev.storage_target_id,
                ev.access_code_hash,
                ev.moderation_mode,
                ev.duplicate_mode,
                ev.allow_videos as i64,
                ev.max_file_size_mb,
                ev.max_uploads_per_event,
                ev.expires_at,
                ev.keep_local_cache as i64,
                ev.wall_token,
                ev.accent_color,
                ev.is_active as i64,
                ev.webhook_url,
                ev.remote_folder_id,
                ev.created_at
            ],
        )?;
        Ok(())
    }

    pub fn update_event(&self, ev: &EventRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            r#"
            UPDATE events SET
                name = ?2, folder_name = ?3, description = ?4, storage_target_id = ?5,
                access_code_hash = ?6, moderation_mode = ?7, duplicate_mode = ?8,
                allow_videos = ?9, max_file_size_mb = ?10, max_uploads_per_event = ?11,
                expires_at = ?12, keep_local_cache = ?13, accent_color = ?14,
                is_active = ?15, webhook_url = ?16, remote_folder_id = ?17
            WHERE id = ?1
            "#,
            params![
                ev.id,
                ev.name,
                ev.folder_name,
                ev.description,
                ev.storage_target_id,
                ev.access_code_hash,
                ev.moderation_mode,
                ev.duplicate_mode,
                ev.allow_videos as i64,
                ev.max_file_size_mb,
                ev.max_uploads_per_event,
                ev.expires_at,
                ev.keep_local_cache as i64,
                ev.accent_color,
                ev.is_active as i64,
                ev.webhook_url,
                ev.remote_folder_id
            ],
        )?;
        Ok(())
    }

    pub fn set_event_remote_folder_id(&self, event_id: &str, remote_folder_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE events SET remote_folder_id = ?1 WHERE id = ?2",
            params![remote_folder_id, event_id],
        )?;
        Ok(())
    }

    pub fn delete_event(&self, event_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM events WHERE id = ?1", params![event_id])?;
        Ok(())
    }

    pub fn count_event_media(&self, event_id: &str) -> Result<(i64, i64, i64)> {
        let conn = self.conn.lock().unwrap();
        let total: i64 = conn.query_row(
            "SELECT COUNT(*) FROM media_items WHERE event_id = ?1",
            params![event_id],
            |r| r.get(0),
        )?;
        let pending: i64 = conn.query_row(
            "SELECT COUNT(*) FROM media_items WHERE event_id = ?1 AND status = 'pending'",
            params![event_id],
            |r| r.get(0),
        )?;
        let bytes: i64 = conn.query_row(
            "SELECT COALESCE(SUM(size_bytes), 0) FROM media_items WHERE event_id = ?1",
            params![event_id],
            |r| r.get(0),
        )?;
        Ok((total, pending, bytes))
    }

    pub fn has_duplicate_hash(&self, event_id: &str, sha256_hash: &str) -> Result<bool> {
        let conn = self.conn.lock().unwrap();
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM media_items WHERE event_id = ?1 AND sha256_hash = ?2",
            params![event_id, sha256_hash],
            |r| r.get(0),
        )?;
        Ok(count > 0)
    }

    pub fn insert_media_item(&self, item: &MediaItemRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            r#"
            INSERT INTO media_items (
                id, event_id, original_filename, stored_filename, mime_type, media_kind,
                size_bytes, sha256_hash, guest_name, width, height, local_stage_path,
                thumbnail_path, status, is_favorite, is_duplicate, sync_status,
                remote_file_id, remote_web_url, sync_error, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21)
            "#,
            params![
                item.id,
                item.event_id,
                item.original_filename,
                item.stored_filename,
                item.mime_type,
                item.media_kind,
                item.size_bytes,
                item.sha256_hash,
                item.guest_name,
                item.width,
                item.height,
                item.local_stage_path,
                item.thumbnail_path,
                item.status,
                item.is_favorite as i64,
                item.is_duplicate as i64,
                item.sync_status,
                item.remote_file_id,
                item.remote_web_url,
                item.sync_error,
                item.created_at
            ],
        )?;
        Ok(())
    }

    pub fn get_media_item(&self, id: &str) -> Result<Option<MediaItemRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, event_id, original_filename, stored_filename, mime_type, media_kind, size_bytes, sha256_hash, guest_name, width, height, local_stage_path, thumbnail_path, status, is_favorite, is_duplicate, sync_status, remote_file_id, remote_web_url, sync_error, created_at FROM media_items WHERE id = ?1",
            params![id],
            map_media,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn list_media_for_event(
        &self,
        event_id: &str,
        status_filter: Option<&str>,
        favorites_only: bool,
    ) -> Result<Vec<MediaItemRow>> {
        let conn = self.conn.lock().unwrap();
        let mut sql = String::from(
            "SELECT id, event_id, original_filename, stored_filename, mime_type, media_kind, size_bytes, sha256_hash, guest_name, width, height, local_stage_path, thumbnail_path, status, is_favorite, is_duplicate, sync_status, remote_file_id, remote_web_url, sync_error, created_at FROM media_items WHERE event_id = ?1",
        );
        let mut boxed_params: Vec<Box<dyn rusqlite::ToSql>> = vec![Box::new(event_id.to_string())];
        if let Some(st) = status_filter {
            if st != "all" {
                sql.push_str(&format!(" AND status = ?{}", boxed_params.len() + 1));
                boxed_params.push(Box::new(st.to_string()));
            }
        }
        if favorites_only {
            sql.push_str(" AND is_favorite = 1");
        }
        sql.push_str(" ORDER BY created_at DESC");
        let params_refs: Vec<&dyn rusqlite::ToSql> = boxed_params.iter().map(|b| b.as_ref()).collect();
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map(params_refs.as_slice(), map_media)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn update_media_status(&self, media_id: &str, status: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE media_items SET status = ?1 WHERE id = ?2",
            params![status, media_id],
        )?;
        Ok(())
    }

    pub fn set_media_favorite(&self, media_id: &str, is_favorite: bool) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE media_items SET is_favorite = ?1 WHERE id = ?2",
            params![is_favorite as i64, media_id],
        )?;
        Ok(())
    }

    pub fn update_media_sync(
        &self,
        media_id: &str,
        sync_status: &str,
        remote_file_id: Option<&str>,
        remote_web_url: Option<&str>,
        sync_error: Option<&str>,
        clear_local_stage: bool,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        if clear_local_stage {
            conn.execute(
                "UPDATE media_items SET sync_status = ?1, remote_file_id = COALESCE(?2, remote_file_id), remote_web_url = COALESCE(?3, remote_web_url), sync_error = ?4, local_stage_path = NULL WHERE id = ?5",
                params![sync_status, remote_file_id, remote_web_url, sync_error, media_id],
            )?;
        } else {
            conn.execute(
                "UPDATE media_items SET sync_status = ?1, remote_file_id = COALESCE(?2, remote_file_id), remote_web_url = COALESCE(?3, remote_web_url), sync_error = ?4 WHERE id = ?5",
                params![sync_status, remote_file_id, remote_web_url, sync_error, media_id],
            )?;
        }
        Ok(())
    }

    pub fn delete_media_item(&self, media_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM media_items WHERE id = ?1", params![media_id])?;
        Ok(())
    }

    pub fn enqueue_sync_job(
        &self,
        media_id: &str,
        event_id: &str,
        storage_target_id: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let existing: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sync_jobs WHERE media_id = ?1 AND status IN ('queued', 'running')",
            params![media_id],
            |r| r.get(0),
        )?;
        if existing > 0 {
            return Ok(());
        }
        let id = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO sync_jobs (id, media_id, event_id, storage_target_id, attempts, next_run_at, last_error, status, updated_at) VALUES (?1, ?2, ?3, ?4, 0, ?5, NULL, 'queued', ?5)",
            params![id, media_id, event_id, storage_target_id, now],
        )?;
        Ok(())
    }

    pub fn fetch_due_sync_jobs(&self, limit: usize) -> Result<Vec<SyncJobRow>> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let mut stmt = conn.prepare(
            "SELECT id, media_id, event_id, storage_target_id, attempts, next_run_at, last_error, status, updated_at FROM sync_jobs WHERE status = 'queued' AND next_run_at <= ?1 ORDER BY next_run_at ASC LIMIT ?2",
        )?;
        let rows = stmt
            .query_map(params![now, limit as i64], |r| {
                Ok(SyncJobRow {
                    id: r.get(0)?,
                    media_id: r.get(1)?,
                    event_id: r.get(2)?,
                    storage_target_id: r.get(3)?,
                    attempts: r.get(4)?,
                    next_run_at: r.get(5)?,
                    last_error: r.get(6)?,
                    status: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn mark_sync_job_running(&self, job_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE sync_jobs SET status = 'running', updated_at = ?1 WHERE id = ?2",
            params![now, job_id],
        )?;
        Ok(())
    }

    pub fn mark_sync_job_done(&self, job_id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE sync_jobs SET status = 'done', last_error = NULL, updated_at = ?1 WHERE id = ?2",
            params![now, job_id],
        )?;
        Ok(())
    }

    pub fn mark_sync_job_retry(&self, job_id: &str, attempts: i64, next_run_at: &str, err: &str, dead: bool) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let status = if dead { "failed" } else { "queued" };
        conn.execute(
            "UPDATE sync_jobs SET status = ?1, attempts = ?2, next_run_at = ?3, last_error = ?4, updated_at = ?5 WHERE id = ?6",
            params![status, attempts, next_run_at, err, now, job_id],
        )?;
        Ok(())
    }

    pub fn requeue_failed_jobs(&self, event_id: Option<&str>) -> Result<usize> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let changed = if let Some(eid) = event_id {
            conn.execute(
                "UPDATE sync_jobs SET status = 'queued', next_run_at = ?1, updated_at = ?1 WHERE event_id = ?2 AND status = 'failed'",
                params![now, eid],
            )?
        } else {
            conn.execute(
                "UPDATE sync_jobs SET status = 'queued', next_run_at = ?1, updated_at = ?1 WHERE status = 'failed'",
                params![now],
            )?
        };
        Ok(changed)
    }

    pub fn stats_overview(&self) -> Result<(i64, i64, i64, i64, i64)> {
        let conn = self.conn.lock().unwrap();
        let events: i64 = conn.query_row("SELECT COUNT(*) FROM events", [], |r| r.get(0))?;
        let media: i64 = conn.query_row("SELECT COUNT(*) FROM media_items", [], |r| r.get(0))?;
        let pending_mod: i64 = conn.query_row(
            "SELECT COUNT(*) FROM media_items WHERE status = 'pending'",
            [],
            |r| r.get(0),
        )?;
        let pending_sync: i64 = conn.query_row(
            "SELECT COUNT(*) FROM media_items WHERE sync_status IN ('pending', 'failed') AND status = 'approved'",
            [],
            |r| r.get(0),
        )?;
        let total_bytes: i64 = conn.query_row(
            "SELECT COALESCE(SUM(size_bytes), 0) FROM media_items",
            [],
            |r| r.get(0),
        )?;
        Ok((events, media, pending_mod, pending_sync, total_bytes))
    }
}

fn map_storage_target(r: &rusqlite::Row<'_>) -> rusqlite::Result<StorageTargetRow> {
    Ok(StorageTargetRow {
        id: r.get(0)?,
        name: r.get(1)?,
        kind: r.get(2)?,
        is_default: r.get::<_, i64>(3)? != 0,
        config_json_enc: r.get(4)?,
        public_summary_json: r.get(5)?,
        created_at: r.get(6)?,
        updated_at: r.get(7)?,
    })
}

fn map_event(r: &rusqlite::Row<'_>) -> rusqlite::Result<EventRow> {
    let access_code_hash: Option<String> = r.get(6)?;
    let has_access_code = access_code_hash.is_some();
    Ok(EventRow {
        id: r.get(0)?,
        name: r.get(1)?,
        slug: r.get(2)?,
        folder_name: r.get(3)?,
        description: r.get(4)?,
        storage_target_id: r.get(5)?,
        access_code_hash,
        has_access_code,
        moderation_mode: r.get(7)?,
        duplicate_mode: r.get(8)?,
        allow_videos: r.get::<_, i64>(9)? != 0,
        max_file_size_mb: r.get(10)?,
        max_uploads_per_event: r.get(11)?,
        expires_at: r.get(12)?,
        keep_local_cache: r.get::<_, i64>(13)? != 0,
        wall_token: r.get(14)?,
        accent_color: r.get(15)?,
        is_active: r.get::<_, i64>(16)? != 0,
        webhook_url: r.get(17)?,
        remote_folder_id: r.get(18)?,
        created_at: r.get(19)?,
    })
}

fn map_media(r: &rusqlite::Row<'_>) -> rusqlite::Result<MediaItemRow> {
    Ok(MediaItemRow {
        id: r.get(0)?,
        event_id: r.get(1)?,
        original_filename: r.get(2)?,
        stored_filename: r.get(3)?,
        mime_type: r.get(4)?,
        media_kind: r.get(5)?,
        size_bytes: r.get(6)?,
        sha256_hash: r.get(7)?,
        guest_name: r.get(8)?,
        width: r.get(9)?,
        height: r.get(10)?,
        local_stage_path: r.get(11)?,
        thumbnail_path: r.get(12)?,
        status: r.get(13)?,
        is_favorite: r.get::<_, i64>(14)? != 0,
        is_duplicate: r.get::<_, i64>(15)? != 0,
        sync_status: r.get(16)?,
        remote_file_id: r.get(17)?,
        remote_web_url: r.get(18)?,
        sync_error: r.get(19)?,
        created_at: r.get(20)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn event_and_media_lifecycle() {
        let db = Db::open_in_memory().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let ev = EventRow {
            id: "ev1".into(),
            name: "Wedding 2026".into(),
            slug: "wedding-2026".into(),
            folder_name: "Wedding_2026".into(),
            description: "Share pics".into(),
            storage_target_id: None,
            access_code_hash: None,
            has_access_code: false,
            moderation_mode: "auto_approve".into(),
            duplicate_mode: "flag".into(),
            allow_videos: true,
            max_file_size_mb: 100,
            max_uploads_per_event: None,
            expires_at: None,
            keep_local_cache: true,
            wall_token: "tok123".into(),
            accent_color: "#007AFF".into(),
            is_active: true,
            webhook_url: None,
            remote_folder_id: None,
            created_at: now.clone(),
        };
        db.insert_event(&ev).unwrap();
        assert_eq!(db.list_events().unwrap().len(), 1);
        assert!(db.get_event_by_slug("wedding-2026").unwrap().is_some());

        let m = MediaItemRow {
            id: "m1".into(),
            event_id: "ev1".into(),
            original_filename: "IMG_001.jpg".into(),
            stored_filename: "20261224_IMG_001.jpg".into(),
            mime_type: "image/jpeg".into(),
            media_kind: "image".into(),
            size_bytes: 12345,
            sha256_hash: "deadbeef".into(),
            guest_name: "Alex".into(),
            width: Some(100),
            height: Some(100),
            local_stage_path: Some("./stage/m1.jpg".into()),
            thumbnail_path: None,
            status: "approved".into(),
            is_favorite: false,
            is_duplicate: false,
            sync_status: "synced".into(),
            remote_file_id: None,
            remote_web_url: None,
            sync_error: None,
            created_at: now,
        };
        db.insert_media_item(&m).unwrap();
        assert!(db.has_duplicate_hash("ev1", "deadbeef").unwrap());
        assert_eq!(db.list_media_for_event("ev1", Some("approved"), false).unwrap().len(), 1);
    }
}
