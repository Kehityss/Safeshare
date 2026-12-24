use crate::{config::AppConfig, db::Db};
use std::sync::Arc;
use tokio::sync::Notify;

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub db: Db,
    pub sync_notify: Arc<Notify>,
    pub http: reqwest::Client,
}
