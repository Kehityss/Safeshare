use crate::{config::AppConfig, db::Db, media, storage};
use std::path::Path;
use std::sync::Arc;
use tokio::sync::Notify;
use tracing::{error, info, warn};

pub fn spawn_sync_worker(db: Db, config: AppConfig, notify: Arc<Notify>) {
    tokio::spawn(async move {
        loop {
            let jobs = match db.fetch_due_sync_jobs(10) {
                Ok(j) => j,
                Err(e) => {
                    error!("sync worker fetch error: {e}");
                    Vec::new()
                }
            };

            if jobs.is_empty() {
                tokio::select! {
                    _ = notify.notified() => {}
                    _ = tokio::time::sleep(std::time::Duration::from_secs(15)) => {}
                }
                continue;
            }

            for job in jobs {
                let _ = db.mark_sync_job_running(&job.id);
                if let Err(err) = process_job(&db, &config, &job.media_id, &job.event_id).await {
                    let attempts = job.attempts + 1;
                    let delay_secs = match attempts {
                        1 => 5,
                        2 => 30,
                        3 => 120,
                        4 => 600,
                        _ => 1800,
                    };
                    let dead = attempts >= 6;
                    let next_run =
                        (chrono::Utc::now() + chrono::Duration::seconds(delay_secs)).to_rfc3339();
                    let msg = format!("{err:#}");
                    warn!("sync job {} failed (attempt {}): {}", job.id, attempts, msg);
                    let _ = db.mark_sync_job_retry(&job.id, attempts, &next_run, &msg, dead);
                    let status_str = if dead { "failed" } else { "pending" };
                    let _ = db.update_media_sync(
                        &job.media_id,
                        status_str,
                        None,
                        None,
                        Some(&msg),
                        false,
                    );
                } else {
                    let _ = db.mark_sync_job_done(&job.id);
                }
            }
        }
    });
}

async fn process_job(
    db: &Db,
    config: &AppConfig,
    media_id: &str,
    event_id: &str,
) -> anyhow::Result<()> {
    let media = db
        .get_media_item(media_id)?
        .ok_or_else(|| anyhow::anyhow!("media item missing"))?;
    if media.status != "approved" {
        return Ok(());
    }
    let event = db
        .get_event_by_id(event_id)?
        .ok_or_else(|| anyhow::anyhow!("event missing"))?;
    let (_, _, kind, cfg) = media::resolve_storage_for_event_parts(config, db, &event)?
        .ok_or_else(|| anyhow::anyhow!("storage destination missing"))?;
    let backend = storage::build_backend(&cfg)?;

    let local_stage = media
        .local_stage_path
        .as_deref()
        .ok_or_else(|| anyhow::anyhow!("local staged file missing"))?;
    let stage_path = Path::new(local_stage);
    if !stage_path.exists() {
        return Err(anyhow::anyhow!("staged file not found on disk"));
    }

    let remote_folder_id = backend
        .ensure_event_folder(&event.folder_name, event.remote_folder_id.as_deref())
        .await?;
    if event.remote_folder_id.as_deref() != Some(remote_folder_id.as_str()) {
        let _ = db.set_event_remote_folder_id(&event.id, &remote_folder_id);
    }

    let uploaded = backend
        .upload_file(
            &event.folder_name,
            &remote_folder_id,
            &media.stored_filename,
            &media.mime_type,
            stage_path,
        )
        .await?;

    let purge_local = !event.keep_local_cache && kind != "local_onedrive";
    if purge_local {
        let _ = tokio::fs::remove_file(stage_path).await;
    }

    db.update_media_sync(
        &media.id,
        "synced",
        Some(&uploaded.remote_file_id),
        uploaded.remote_web_url.as_deref(),
        None,
        purge_local,
    )?;

    info!("synced media {} to {}", media.id, kind);
    Ok(())
}
