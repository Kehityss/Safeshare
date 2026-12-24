# Safeshare

Self-hosted, single-binary **Rust (`axum` + `rusqlite`) + Embedded React (Apple iOS Liquid Glass UI)** platform for private event photo & video collection.

Combines the best ideas from:
- **`achedon12/guestroll`** — multi-event links, QR codes, PIN protection, moderation, live slideshow wall, single-container SQLite
- **`lucafluri/event-photo-share`** — automatic thumbnails, HEIC preview support, video support, SHA-256 duplicate detection, streaming ZIP export
- **`BondIT-ApS/event-gallery`** — frictionless mobile upload without accounts
- **`vfuoglio/immich-handoff`** — reliable background handoff queue into external storage destinations

## Key Features
- **Strict Blind Guest Privacy:** Guests open `/e/<slug>` or scan the QR code and upload without any account—**zero visibility into other guests' photos**.
- **Complete Admin Panel (`/admin`):** Create Event Folders, configure PINs/moderation/duplicate rules, view galleries, approve/reject/favorite, project a token-gated **Live Wall**, and stream full ZIP archives.
- **Direct Event Folder Storage Targets:**
  - **OneDrive Local Sync Folder** — built-in folder picker auto-detects Windows OneDrive folders and writes directly into `<OneDrive>/<EventFolder>/`.
  - **OneDrive Cloud (Microsoft Graph API)** — OAuth2 + chunked upload sessions directly into OneDrive.
  - **Google Drive API** — paste a **Service Account JSON** or **OAuth Client ID/Secret** + Parent Folder ID/URL right in the Admin UI, test the connection, and auto-create Event subfolders.
  - **S3-Compatible** — AWS S3, Cloudflare R2, Backblaze B2, MinIO via pure-Rust SigV4.
- **Zoho Creator Ready:** Configurable `ALLOWED_ORIGINS` CORS, `FRAME_ANCESTORS` CSP for embedding in Zoho Creator Pages / External Widgets, and optional upload webhooks.

## Quick Start (Windows / Local)

```powershell
# 1. Build frontend assets
cd web
npm install
npm run build
cd ..

# 2. Configure environment (optional)
copy .env.example .env

# 3. Run Safeshare
cargo run --release
```

Open `http://localhost:8080/admin` (default login: `admin` / `changeme-safeshare`).

## Quick Start (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```
