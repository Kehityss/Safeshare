# Picpool

Self-hosted, single-binary **Rust (`axum` + `rusqlite`) + Embedded React (Apple iOS Liquid Glass UI)** platform for private event photo & video collection.

## Key Features
- **Strict Blind Guest Privacy by Default:** Guests open `/e/<slug>` or scan the QR code and upload without any account—**zero visibility into other guests' photos** unless the admin enables guest viewing per event.
- **Guest View & Download Link (`/v/<view_token>`):** Per-event admin toggles (**Allow guests to view all event photos** and **Allow guests to download photos**) expose a dedicated read-only `/v/<view_token>` gallery with cached thumbnails and zero delete/rename/moderate permissions.
- **Incremental OAuth + Interactive Cloud Folder Picker (`/admin/storage`):**
  - Click **GDrive** or **OneDrive** → confirm folder listing permission (**Cancel** | **Fetch My Folders**) → browse, search, create (`+ New Folder`), and single- or multi-select cloud folders to assign directly as event destinations.
  - Keeps existing **Advanced / Manual API** options: **Telegram Chat** (Bot Token + Chat ID + optional Forum Topic Thread ID + automatic `Detect Chats`, sending lossless `sendDocument` uploads per chat), Windows File Explorer / OneDrive sync folders, Google Drive Service Account JSON, manual OAuth credentials, and S3-compatible buckets.
- **Complete Admin Panel (`/admin`):** Create Event Folders, configure PINs/moderation/duplicate rules, share Upload (`/e/<slug>`), View (`/v/<view_token>`), and Live Wall (`/wall/<slug>?token=...`) links, approve/reject/favorite, and stream ZIP archives.
- **Zoho Creator Ready:** Configurable `ALLOWED_ORIGINS` CORS, `FRAME_ANCESTORS` CSP for embedding in Zoho Creator Pages / External Widgets, and optional upload webhooks.

## Environment Variables
See [.env.example](.env.example) (and [vercel-supabase/.env.example](vercel-supabase/.env.example)):
- `ADMIN_USERNAME` / `ADMIN_PASSWORD` (default: `admin` / `changeme-picpool`)
- `TOKEN_ENCRYPTION_KEY` (32+ char key for AES-256-GCM token encryption at rest; falls back cleanly to `SAFESHARE_MASTER_KEY` / auto-generated key)
- `OAUTH_REDIRECT_BASE_URL` (base URL for OAuth callbacks, e.g. `http://localhost:8080` or `https://your-app.vercel.app`)
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_DRIVE_SCOPE` (default: `https://www.googleapis.com/auth/drive`)
- `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_TENANT_ID` (default: `common`)

## Quick Start (Windows / Local)

```powershell
# 1. Build frontend assets
cd web
npm install
npm run build
cd ..

# 2. Configure environment (optional)
copy .env.example .env

# 3. Run Picpool
cargo run --release
```

Open `http://localhost:8080/admin` (default login: `admin` / `changeme-picpool`).

## Quick Start (Docker)

```bash
cp .env.example .env
docker compose up -d --build
```

## Deploy Anywhere (No CLI Required)

This repository includes **two complete editions**:

1. **Rust + SQLite + Docker Edition (Root `/`):**
   - **AWS EC2 / Lightsail (1-Click CloudFormation):** Upload [deploy/aws-cloudformation.yaml](deploy/aws-cloudformation.yaml) in AWS CloudFormation Console (or paste [deploy/aws-ec2-userdata.sh](deploy/aws-ec2-userdata.sh)).
   - **Render / Railway / Fly.io:** Connect repo (`render.yaml` / `railway.json` / `fly.toml`).
2. **Vercel + Supabase Serverless Edition ([vercel-supabase/](vercel-supabase/)):**
   - Run `vercel-supabase/supabase/schema.sql` (or `migration_v3_picpool.sql` on existing DBs) in Supabase SQL Editor.
   - Import `https://github.com/Kehityss/Safeshare` into Vercel with **Root Directory = `vercel-supabase`**.
   - Supports direct signed Supabase Storage uploads (bypasses Vercel's 4.5 MB body limit) + OAuth & manual Google Drive API / OneDrive Graph API sync + `/v/<view_token>` read-only guest galleries.
