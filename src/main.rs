mod auth;
mod config;
mod crypto;
mod db;
mod media;
mod routes;
mod state;
mod storage;
mod sync_worker;

use crate::{config::AppConfig, db::Db, state::AppState};
use std::sync::Arc;
use tokio::sync::Notify;
use tracing::info;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::registry()
        .with(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "picpool=info,safeshare=info,tower_http=info".into()),
        )
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = AppConfig::from_env()?;
    let db = Db::open(&cfg.db_path())?;
    let default_hash = crypto::hash_password(&cfg.admin_password)?;
    db.ensure_default_admin(&cfg.admin_username, &default_hash)?;

    let sync_notify = Arc::new(Notify::new());
    sync_worker::spawn_sync_worker(db.clone(), cfg.clone(), sync_notify.clone());

    let state = AppState {
        config: cfg.clone(),
        db,
        sync_notify,
        http: reqwest::Client::new(),
    };

    let app = routes::build_router(state);
    let addr = format!("{}:{}", cfg.host, cfg.port);
    let listener = tokio::net::TcpListener::bind(&addr).await?;
    info!("Picpool listening on http://{}", addr);
    info!("Admin panel: {}/admin (user: {})", cfg.public_url, cfg.admin_username);
    axum::serve(listener, app).await?;
    Ok(())
}
