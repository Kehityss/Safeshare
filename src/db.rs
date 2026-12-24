use anyhow::{Context, Result};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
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
pub struct SelectedFolder {
    pub id: String,
    pub name: String,
    pub path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StorageConnectionRow {
    pub id: String,
    pub provider: String,
    pub account_email: String,
    pub refresh_token_encrypted: String,
    pub selected_folders_json: String,
    pub default_folder_id: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventRow {
    pub id: String,
    pub name: String,
    pub slug: String,
    pub folder_name: String,
    pub description: String,
    pub storage_target_id: Option<String>,
    pub storage_connection_id: Option<String>,
    pub destination_folder_id: Option<String>,
    pub destination_folder_name: Option<String>,
    pub access_code_hash: Option<String>,
    pub has_access_code: bool,
    pub moderation_mode: String,
    pub duplicate_mode: String,
    pub allow_videos: bool,
    pub max_file_size_mb: i64,
    pub max_uploads_per_event: Option<i64>,
    pub expires_at: Option<String>,
    pub keep_local_cache: bool,
    pub allow_guest_view: bool,
    pub allow_guest_download: bool,
    pub view_token: String,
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
    pub storage_target_id: Option<String>,
    pub storage_connection_id: Option<String>,
    pub attempts: i64,
    pub next_run_at: String,
    pub last_error: Option<String>,
    pub status: String,
    pub updated_at: String,
}

const EVENT_SELECT_COLS: &str = "id, name, slug, folder_name, description, storage_target_id, storage_connection_id, destination_folder_id, destination_folder_name, access_code_hash, moderation_mode, duplicate_mode, allow_videos, max_file_size_mb, max_uploads_per_event, expires_at, keep_local_cache, allow_guest_view, allow_guest_download, COALESCE(view_token, ''), wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at";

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

            CREATE TABLE IF NOT EXISTS storage_connections (
                id TEXT PRIMARY KEY,
                provider TEXT NOT NULL,
                account_email TEXT NOT NULL DEFAULT '',
                refresh_token_encrypted TEXT NOT NULL DEFAULT '',
                selected_folders_json TEXT NOT NULL DEFAULT '[]',
                default_folder_id TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS events (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                slug TEXT UNIQUE NOT NULL,
                folder_name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                storage_target_id TEXT REFERENCES storage_targets(id) ON DELETE SET NULL,
                storage_connection_id TEXT REFERENCES storage_connections(id) ON DELETE SET NULL,
                destination_folder_id TEXT,
                destination_folder_name TEXT,
                access_code_hash TEXT,
                moderation_mode TEXT NOT NULL DEFAULT 'auto_approve',
                duplicate_mode TEXT NOT NULL DEFAULT 'flag',
                allow_videos INTEGER NOT NULL DEFAULT 1,
                max_file_size_mb INTEGER NOT NULL DEFAULT 100,
                max_uploads_per_event INTEGER,
                expires_at TEXT,
                keep_local_cache INTEGER NOT NULL DEFAULT 1,
                allow_guest_view INTEGER NOT NULL DEFAULT 0,
                allow_guest_download INTEGER NOT NULL DEFAULT 0,
                view_token TEXT,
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
                storage_target_id TEXT REFERENCES storage_targets(id) ON DELETE CASCADE,
                storage_connection_id TEXT REFERENCES storage_connections(id) ON DELETE CASCADE,
                attempts INTEGER NOT NULL DEFAULT 0,
                next_run_at TEXT NOT NULL,
                last_error TEXT,
                status TEXT NOT NULL DEFAULT 'queued',
                updated_at TEXT NOT NULL
            );
            "#,
        )?;

        // Safe incremental column migrations for pre-existing databases
        let event_cols = table_columns(&conn, "events")?;
        for (col, ddl) in [
            ("storage_connection_id", "ALTER TABLE events ADD COLUMN storage_connection_id TEXT REFERENCES storage_connections(id) ON DELETE SET NULL"),
            ("destination_folder_id", "ALTER TABLE events ADD COLUMN destination_folder_id TEXT"),
            ("destination_folder_name", "ALTER TABLE events ADD COLUMN destination_folder_name TEXT"),
            ("allow_guest_view", "ALTER TABLE events ADD COLUMN allow_guest_view INTEGER NOT NULL DEFAULT 0"),
            ("allow_guest_download", "ALTER TABLE events ADD COLUMN allow_guest_download INTEGER NOT NULL DEFAULT 0"),
            ("view_token", "ALTER TABLE events ADD COLUMN view_token TEXT"),
        ] {
            if !event_cols.contains(col) {
                conn.execute_batch(ddl)?;
            }
        }
        conn.execute_batch("CREATE UNIQUE INDEX IF NOT EXISTS idx_events_view_token ON events(view_token);")?;

        // Backfill view_token for legacy events
        let mut missing_stmt = conn.prepare("SELECT id FROM events WHERE view_token IS NULL OR view_token = ''")?;
        let missing_ids: Vec<String> = missing_stmt
            .query_map([], |r| r.get(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(missing_stmt);
        for eid in missing_ids {
            let tok = crate::crypto::random_hex(16);
            conn.execute("UPDATE events SET view_token = ?1 WHERE id = ?2", params![tok, eid])?;
        }

        // Migrate legacy sync_jobs table if storage_target_id was NOT NULL or missing storage_connection_id
        let mut sync_needs_rebuild = false;
        {
            let mut stmt = conn.prepare("PRAGMA table_info(sync_jobs)")?;
            let mut has_conn_col = false;
            let mut rows = stmt.query([])?;
            while let Some(row) = rows.next()? {
                let name: String = row.get(1)?;
                let notnull: i64 = row.get(3)?;
                if name == "storage_connection_id" {
                    has_conn_col = true;
                }
                if name == "storage_target_id" && notnull != 0 {
                    sync_needs_rebuild = true;
                }
            }
            if !has_conn_col {
                sync_needs_rebuild = true;
            }
        }
        if sync_needs_rebuild {
            conn.execute_batch(
                r#"
                PRAGMA foreign_keys=OFF;
                CREATE TABLE sync_jobs_new (
                    id TEXT PRIMARY KEY,
                    media_id TEXT NOT NULL REFERENCES media_items(id) ON DELETE CASCADE,
                    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
                    storage_target_id TEXT REFERENCES storage_targets(id) ON DELETE CASCADE,
                    storage_connection_id TEXT REFERENCES storage_connections(id) ON DELETE CASCADE,
                    attempts INTEGER NOT NULL DEFAULT 0,
                    next_run_at TEXT NOT NULL,
                    last_error TEXT,
                    status TEXT NOT NULL DEFAULT 'queued',
                    updated_at TEXT NOT NULL
                );
                INSERT INTO sync_jobs_new (id, media_id, event_id, storage_target_id, attempts, next_run_at, last_error, status, updated_at)
                SELECT id, media_id, event_id, storage_target_id, attempts, next_run_at, last_error, status, updated_at FROM sync_jobs;
                DROP TABLE sync_jobs;
                ALTER TABLE sync_jobs_new RENAME TO sync_jobs;
                PRAGMA foreign_keys=ON;
                "#,
            )?;
        }
        conn.execute_batch("CREATE INDEX IF NOT EXISTS idx_sync_jobs_due ON sync_jobs(status, next_run_at);")?;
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

    pub fn list_storage_connections(&self) -> Result<Vec<StorageConnectionRow>> {
        let conn = self.conn.lock().unwrap();
        let mut stmt = conn.prepare(
            "SELECT id, provider, account_email, refresh_token_encrypted, selected_folders_json, default_folder_id, created_at FROM storage_connections ORDER BY created_at DESC",
        )?;
        let rows = stmt
            .query_map([], map_storage_connection)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_storage_connection(&self, id: &str) -> Result<Option<StorageConnectionRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, provider, account_email, refresh_token_encrypted, selected_folders_json, default_folder_id, created_at FROM storage_connections WHERE id = ?1",
            params![id],
            map_storage_connection,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn find_storage_connection_by_provider_email(
        &self,
        provider: &str,
        account_email: &str,
    ) -> Result<Option<StorageConnectionRow>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT id, provider, account_email, refresh_token_encrypted, selected_folders_json, default_folder_id, created_at FROM storage_connections WHERE provider = ?1 AND lower(account_email) = lower(?2) LIMIT 1",
            params![provider, account_email],
            map_storage_connection,
        )
        .optional()
        .map_err(Into::into)
    }

    pub fn upsert_storage_connection(&self, row: &StorageConnectionRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            r#"
            INSERT INTO storage_connections (id, provider, account_email, refresh_token_encrypted, selected_folders_json, default_folder_id, created_at)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
            ON CONFLICT(id) DO UPDATE SET
                provider = excluded.provider,
                account_email = excluded.account_email,
                refresh_token_encrypted = excluded.refresh_token_encrypted,
                selected_folders_json = excluded.selected_folders_json,
                default_folder_id = excluded.default_folder_id
            "#,
            params![
                row.id,
                row.provider,
                row.account_email,
                row.refresh_token_encrypted,
                row.selected_folders_json,
                row.default_folder_id,
                row.created_at
            ],
        )?;
        Ok(())
    }

    pub fn update_connection_folders(
        &self,
        id: &str,
        selected_folders_json: &str,
        default_folder_id: &str,
    ) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE storage_connections SET selected_folders_json = ?1, default_folder_id = ?2 WHERE id = ?3",
            params![selected_folders_json, default_folder_id, id],
        )?;
        Ok(())
    }

    pub fn delete_storage_connection(&self, id: &str) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM storage_connections WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn list_events(&self) -> Result<Vec<EventRow>> {
        let conn = self.conn.lock().unwrap();
        let sql = format!("SELECT {EVENT_SELECT_COLS} FROM events ORDER BY created_at DESC");
        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map([], map_event)?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_event_by_id(&self, id: &str) -> Result<Option<EventRow>> {
        let conn = self.conn.lock().unwrap();
        let sql = format!("SELECT {EVENT_SELECT_COLS} FROM events WHERE id = ?1");
        conn.query_row(&sql, params![id], map_event)
            .optional()
            .map_err(Into::into)
    }

    pub fn get_event_by_slug(&self, slug: &str) -> Result<Option<EventRow>> {
        let conn = self.conn.lock().unwrap();
        let sql = format!("SELECT {EVENT_SELECT_COLS} FROM events WHERE slug = ?1");
        conn.query_row(&sql, params![slug], map_event)
            .optional()
            .map_err(Into::into)
    }

    pub fn get_event_by_view_token(&self, view_token: &str) -> Result<Option<EventRow>> {
        let conn = self.conn.lock().unwrap();
        let sql = format!("SELECT {EVENT_SELECT_COLS} FROM events WHERE view_token = ?1");
        conn.query_row(&sql, params![view_token], map_event)
            .optional()
            .map_err(Into::into)
    }

    pub fn insert_event(&self, ev: &EventRow) -> Result<()> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            r#"
            INSERT INTO events (
                id, name, slug, folder_name, description, storage_target_id,
                storage_connection_id, destination_folder_id, destination_folder_name,
                access_code_hash, moderation_mode, duplicate_mode, allow_videos,
                max_file_size_mb, max_uploads_per_event, expires_at, keep_local_cache,
                allow_guest_view, allow_guest_download, view_token,
                wall_token, accent_color, is_active, webhook_url, remote_folder_id, created_at
            ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, ?21, ?22, ?23, ?24, ?25, ?26)
            "#,
            params![
                ev.id,
                ev.name,
                ev.slug,
                ev.folder_name,
                ev.description,
                ev.storage_target_id,
                ev.storage_connection_id,
                ev.destination_folder_id,
                ev.destination_folder_name,
                ev.access_code_hash,
                ev.moderation_mode,
                ev.duplicate_mode,
                ev.allow_videos as i64,
                ev.max_file_size_mb,
                ev.max_uploads_per_event,
                ev.expires_at,
                ev.keep_local_cache as i64,
                ev.allow_guest_view as i64,
                ev.allow_guest_download as i64,
                ev.view_token,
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
                storage_connection_id = ?6, destination_folder_id = ?7, destination_folder_name = ?8,
                access_code_hash = ?9, moderation_mode = ?10, duplicate_mode = ?11,
                allow_videos = ?12, max_file_size_mb = ?13, max_uploads_per_event = ?14,
                expires_at = ?15, keep_local_cache = ?16, allow_guest_view = ?17,
                allow_guest_download = ?18, accent_color = ?19, is_active = ?20,
                webhook_url = ?21, remote_folder_id = ?22
            WHERE id = ?1
            "#,
            params![
                ev.id,
                ev.name,
                ev.folder_name,
                ev.description,
                ev.storage_target_id,
                ev.storage_connection_id,
                ev.destination_folder_id,
                ev.destination_folder_name,
                ev.access_code_hash,
                ev.moderation_mode,
                ev.duplicate_mode,
                ev.allow_videos as i64,
                ev.max_file_size_mb,
                ev.max_uploads_per_event,
                ev.expires_at,
                ev.keep_local_cache as i64,
                ev.allow_guest_view as i64,
                ev.allow_guest_download as i64,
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
        storage_target_id: Option<&str>,
        storage_connection_id: Option<&str>,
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
            "INSERT INTO sync_jobs (id, media_id, event_id, storage_target_id, storage_connection_id, attempts, next_run_at, last_error, status, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, 0, ?6, NULL, 'queued', ?6)",
            params![id, media_id, event_id, storage_target_id, storage_connection_id, now],
        )?;
        Ok(())
    }

    pub fn fetch_due_sync_jobs(&self, limit: usize) -> Result<Vec<SyncJobRow>> {
        let conn = self.conn.lock().unwrap();
        let now = chrono::Utc::now().to_rfc3339();
        let mut stmt = conn.prepare(
            "SELECT id, media_id, event_id, storage_target_id, storage_connection_id, attempts, next_run_at, last_error, status, updated_at FROM sync_jobs WHERE status = 'queued' AND next_run_at <= ?1 ORDER BY next_run_at ASC LIMIT ?2",
        )?;
        let rows = stmt
            .query_map(params![now, limit as i64], |r| {
                Ok(SyncJobRow {
                    id: r.get(0)?,
                    media_id: r.get(1)?,
                    event_id: r.get(2)?,
                    storage_target_id: r.get(3)?,
                    storage_connection_id: r.get(4)?,
                    attempts: r.get(5)?,
                    next_run_at: r.get(6)?,
                    last_error: r.get(7)?,
                    status: r.get(8)?,
                    updated_at: r.get(9)?,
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

fn table_columns(conn: &Connection, table: &str) -> Result<HashSet<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({table})"))?;
    let mut cols = HashSet::new();
    let mut rows = stmt.query([])?;
    while let Some(row) = rows.next()? {
        let name: String = row.get(1)?;
        cols.insert(name);
    }
    Ok(cols)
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

fn map_storage_connection(r: &rusqlite::Row<'_>) -> rusqlite::Result<StorageConnectionRow> {
    Ok(StorageConnectionRow {
        id: r.get(0)?,
        provider: r.get(1)?,
        account_email: r.get(2)?,
        refresh_token_encrypted: r.get(3)?,
        selected_folders_json: r.get(4)?,
        default_folder_id: r.get(5)?,
        created_at: r.get(6)?,
    })
}

fn map_event(r: &rusqlite::Row<'_>) -> rusqlite::Result<EventRow> {
    let access_code_hash: Option<String> = r.get(9)?;
    let has_access_code = access_code_hash.is_some();
    Ok(EventRow {
        id: r.get(0)?,
        name: r.get(1)?,
        slug: r.get(2)?,
        folder_name: r.get(3)?,
        description: r.get(4)?,
        storage_target_id: r.get(5)?,
        storage_connection_id: r.get(6)?,
        destination_folder_id: r.get(7)?,
        destination_folder_name: r.get(8)?,
        access_code_hash,
        has_access_code,
        moderation_mode: r.get(10)?,
        duplicate_mode: r.get(11)?,
        allow_videos: r.get::<_, i64>(12)? != 0,
        max_file_size_mb: r.get(13)?,
        max_uploads_per_event: r.get(14)?,
        expires_at: r.get(15)?,
        keep_local_cache: r.get::<_, i64>(16)? != 0,
        allow_guest_view: r.get::<_, i64>(17)? != 0,
        allow_guest_download: r.get::<_, i64>(18)? != 0,
        view_token: r.get(19)?,
        wall_token: r.get(20)?,
        accent_color: r.get(21)?,
        is_active: r.get::<_, i64>(22)? != 0,
        webhook_url: r.get(23)?,
        remote_folder_id: r.get(24)?,
        created_at: r.get(25)?,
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
            storage_connection_id: None,
            destination_folder_id: None,
            destination_folder_name: None,
            access_code_hash: None,
            has_access_code: false,
            moderation_mode: "auto_approve".into(),
            duplicate_mode: "flag".into(),
            allow_videos: true,
            max_file_size_mb: 100,
            max_uploads_per_event: None,
            expires_at: None,
            keep_local_cache: true,
            allow_guest_view: false,
            allow_guest_download: false,
            view_token: "view123".into(),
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
        assert!(db.get_event_by_view_token("view123").unwrap().is_some());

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
            created_at: now.clone(),
        };
        db.insert_media_item(&m).unwrap();
        assert!(db.has_duplicate_hash("ev1", "deadbeef").unwrap());
        assert_eq!(db.list_media_for_event("ev1", Some("approved"), false).unwrap().len(), 1);

        let conn_row = StorageConnectionRow {
            id: "sc1".into(),
            provider: "gdrive".into(),
            account_email: "user@gmail.com".into(),
            refresh_token_encrypted: "enc_tok".into(),
            selected_folders_json: "[]".into(),
            default_folder_id: "".into(),
            created_at: now,
        };
        db.upsert_storage_connection(&conn_row).unwrap();
        assert_eq!(db.list_storage_connections().unwrap().len(), 1);
    }
}
