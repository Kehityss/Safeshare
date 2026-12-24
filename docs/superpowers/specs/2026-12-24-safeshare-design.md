# Safeshare — Design Specification

**Date:** 2026-12-24  
**Status:** Approved by User  
**Target Stack:** Rust (`axum` + `tokio` + `rusqlite` bundled) + Embedded React/TypeScript/Tailwind UI (`rust-embed`)  
**Distribution:** Standalone Windows/Linux binary + Docker support, published to a new **public** GitHub repository

---

## 1. Intent & Why

Guests at weddings, parties, corporate events, and shoots take great photos on their phones that rarely make it back to the organizer. Existing self-hosted tools solve pieces of this:

- **`achedon12/guestroll`**: multi-event management, QR codes, access codes, expiring links, moderation, live slideshow wall, single-container SQLite architecture.
- **`lucafluri/event-photo-share`**: thumbnails, EXIF/HEIC awareness, video support, SHA-256 duplicate detection, bulk ZIP export.
- **`BondIT-ApS/event-gallery`**: ultra-simple guest event-code upload experience + admin ZIP download.
- **`vfuoglio/immich-handoff`**: reliable background handoff queue from guest dropboxes into an external library without requiring guests to have accounts.

**Safeshare** unifies these capabilities into a single, fast Rust binary with **strict guest privacy** and **first-class OneDrive & Google Drive storage**:

1. **Admin creates Event Folders** in a complete Admin Panel.
2. **Admin shares a folder link or QR code** (with optional access code, expiry, or upload limits).
3. **Guests upload blindly** from any mobile or desktop browser with **zero account required** and **zero visibility into any other guest's photos**.
4. **Uploads land directly inside that Event's folder** on the selected storage backend (Local/OneDrive Sync Folder picker, OneDrive Cloud via Microsoft Graph API, Google Drive via typed API credentials, or S3-compatible).

---

## 2. Goals, Non-Goals & Anti-Goals

### Goals
- **Complete Admin Panel (`/admin`)**:
  - Create, edit, pause, duplicate, and archive **Event Folders** (each event maps 1:1 to a folder name in the configured storage destination).
  - Shareable link + customizable **QR Code** (PNG/SVG download + printable A4/card view).
  - Optional event access code (PIN/password), upload expiration timestamp, max file size, and per-event upload count limit.
  - Full Admin Media Manager: grid view with fast thumbnails, filter by status (`approved` / `pending` / `flagged_duplicate` / `rejected`), favorite toggle, single/bulk delete, metadata view (guest name, timestamp, file size, SHA-256, sync status), and **streaming ZIP download** (all approved, all files, or favorites only).
  - Optional **Admin Live Slideshow Wall** (`/wall/:slug?token=...`) protected by an unguessable per-event wall token so organizers can project incoming approved photos on a screen without exposing a public guest gallery.
  - **Storage Target Manager**: configure global default or per-event storage destinations, browse local/OneDrive folders interactively, type/paste Google Drive API credentials or OneDrive Graph OAuth credentials, and run a live **"Test Connection"** check.
- **Blind Guest Upload Portal (`/e/:slug`)**:
  - Mobile-first (360px+), touch-friendly (`>= 44px` targets), instant camera capture (`capture="environment"` option) + multi-file photo/video picker + drag-and-drop.
  - Optional guest name input and optional event access code prompt.
  - Client-side resilient upload queue (sequential/bounded concurrency, automatic retry on flaky mobile networks, browser-side HEIC preview/conversion fallback via JS when supported).
  - Displays **only** the current browser session's upload progress & confirmation receipts—never lists or serves other guests' uploads.
- **Pluggable Storage & Reliable Handoff Engine**:
  - Fast local staging + SQLite-backed async sync queue (`sync_jobs`) with exponential backoff retries (`immich-handoff` pattern) so slow cloud APIs never fail or stall a guest's mobile upload.
  - **OneDrive Local Sync Folder**: interactive server directory browser (auto-detecting `%OneDrive%`, `%OneDriveConsumer%`, `%OneDriveCommercial%` on Windows) writing directly into `<OneDriveRoot>/<EventFolderName>/`.
  - **OneDrive Cloud (Microsoft Graph API)**: configure Client ID, Tenant ID, Client Secret (or OAuth2 PKCE/Authorization Code flow), browse/select root folder ID, and upload via Graph `PUT /content` (<= 4 MiB) or `createUploadSession` chunked upload (> 4 MiB) into `<Root>/<EventFolderName>/`.
  - **Google Drive API**: directly type/paste either a **Google Service Account JSON** (+ Parent Folder ID) or **OAuth 2.0 Client ID + Client Secret + Refresh Token** (+ Parent Folder ID) in the Admin UI. Pure-Rust RS256 JWT assertion (`jsonwebtoken`) or refresh-token exchange mints access tokens, resolves/creates the `<EventFolderName>` subfolder, and streams uploads via Drive v3 API.
  - **Local Disk** & **S3-Compatible** (AWS S3, Cloudflare R2, Backblaze B2, MinIO via AWS SigV4 REST).
- **Single-Binary Ergonomics & Public GitHub Repo**:
  - Pure-Rust crates (`rustls-tls`, `rusqlite` `bundled`) so `cargo build` / `cargo test` runs cleanly on Windows `x86_64-pc-windows-msvc` with zero external C/OpenSSL/Docker setup.
  - Clean `Dockerfile` + `docker-compose.yml` included for Linux/NAS container deployment.
  - Clean Git history pushed to a new **public** GitHub repository via `gh`.

### Non-Goals
- Public guest-browsable galleries where attendees view each other's uploads.
- On-device ML face recognition or NSFW neural inference (keeps Windows binary dependency-free).
- Multi-user SaaS billing, paid plans, or public self-registration for event hosts.

### Anti-Goals
- **Privacy leak**: Any guest endpoint returning filenames, URLs, thumbnails, EXIF, or counts of other guests' uploads is a critical failure.
- **Blocking guest uploads on external API latency**: A temporary Microsoft Graph or Google Drive 429/503 must never lose a guest's photo; it must persist safely and retry in the background.
- **Plaintext secret exposure**: Stored API keys, Service Account private keys, and OAuth secrets must never be echoed back to the frontend in plaintext after saving.

---

## 3. Constraints & Technical Decisions

- **Host Environment Verified**: Windows (`rustc 1.95.0`, `cargo 1.95.0`, `stable-x86_64-pc-windows-msvc`, `node v24.15.0`, `npm 11.12.1`, `git`, `gh` authenticated). `ffmpeg` and `docker` are not installed locally.
- **No C/LLVM native bindings on Windows**: Avoid `openssl-sys`, `libheif-rs`, and `ffmpeg-next`. Use:
  - `reqwest` with `rustls-tls`
  - `rusqlite` with `bundled` feature
  - `image` crate (pure Rust) for JPEG/PNG/WebP thumbnail generation
  - Optional `ffmpeg` CLI subprocess if `ffmpeg` is found on `PATH` for video poster frames (clean video icon placeholder fallback when absent)
  - Optional browser-side HEIC -> JPEG conversion or lossless `.heic` passthrough storage so iPhone uploads always succeed.
- **UI Direction**: Apple iOS Liquid Glass Design System (see [DESIGN.md](../../../DESIGN.md)): translucent frosted glass cards (`backdrop-filter: blur(24px) saturate(180%)`), specular hairline borders, continuous squircle radii, system sans typography (`SF Pro` / `Inter` + `SF Mono` / `JetBrains Mono`), iOS Blue `#007AFF` primary accent, 44px+ touch targets, high-contrast ink (`>= 4.5:1`), and full loading/empty/error states.
- **Zoho Creator & Embed Readiness**: Configurable `ALLOWED_ORIGINS` CORS, optional `FRAME_ANCESTORS` CSP header for embedding in Zoho Creator Pages / External Widgets, and optional per-event/global Zoho webhook notification on new upload.

---

## 4. Approaches Considered

1. **Next.js (App Router) + SQLite + Pluggable Storage Drivers**  
   - *Pros:* Rapid full-stack TypeScript velocity, native ecosystem for Sharp/ZIP.  
   - *Cons:* Requires Node.js runtime + native C++ addons on deployment targets rather than a single static binary.
2. **Rust (`axum`) + `askama` Server-Rendered Templates + HTMX**  
   - *Pros:* Zero frontend build step.  
   - *Cons:* Clunkier client-side multi-file mobile upload queue, HEIC handling, and interactive folder picker / QR customizer.
3. **Rust (`axum` + `tokio` + `rusqlite`) + Embedded React/TypeScript/Tailwind (`rust-embed`) *(Selected)***  
   - *Pros:* Compiles to a single standalone executable serving API + SPA, fast concurrent streaming uploads, strong type safety across storage drivers, and rich mobile UX.  
   - *Cons:* Requires building `web/dist` before `cargo build` (automated via script + `Dockerfile`).

---

## 5. System Architecture

### 5.1 Repository Layout
```text
Safeshare/
├── Cargo.toml                  # Rust crate manifest
├── src/
│   ├── main.rs                 # CLI/env bootstrap, router, background sync worker
│   ├── config.rs               # Env/defaults + secret key bootstrap
│   ├── db.rs                   # SQLite schema, migrations, typed queries
│   ├── crypto.rs               # Argon2id admin hashing, AES-256-GCM secret encryption, HMAC sessions
│   ├── auth.rs                 # Admin middleware, guest event-code token, wall token
│   ├── media.rs                # Streaming upload validation, SHA-256, pure-Rust thumbnails, optional ffmpeg
│   ├── routes/
│   │   ├── guest.rs            # GET /api/e/:slug, POST /api/e/:slug/verify, POST /api/e/:slug/upload
│   │   ├── admin_auth.rs       # Login, logout, setup check, password change
│   │   ├── admin_events.rs     # CRUD events, QR generation, streaming ZIP export, wall feed
│   │   ├── admin_media.rs      # List/moderate/favorite/delete media, serve admin thumbnails & originals
│   │   └── admin_storage.rs    # Storage target CRUD, Windows/local folder browser, connection test, sync retry
│   ├── storage/
│   │   ├── mod.rs              # StorageBackend trait + factory + path sanitization
│   │   ├── local.rs            # Local disk & OneDrive synced folder driver
│   │   ├── onedrive.rs         # Microsoft Graph API driver (OAuth2 + chunked upload)
│   │   ├── gdrive.rs           # Google Drive v3 driver (Service Account JWT + OAuth2 refresh)
│   │   └── s3.rs               # S3-compatible SigV4 REST driver
│   └── sync_worker.rs          # Tokio background worker polling sync_jobs with exponential backoff
├── web/                        # React + TypeScript + Vite + Tailwind CSS SPA
│   ├── package.json
│   └── src/
│       ├── pages/
│       │   ├── GuestUpload.tsx # Blind guest dropbox (/e/:slug)
│       │   ├── AdminLogin.tsx  # Admin sign-in (/admin/login)
│       │   ├── AdminLayout.tsx # Navigation shell
│       │   ├── EventsPage.tsx  # Event folders list + create modal + QR/share sheet
│       │   ├── EventDetail.tsx # Admin gallery, moderation, ZIP download, wall link
│       │   ├── StoragePage.tsx # OneDrive folder picker, GDrive API config, S3/Local targets
│       │   └── WallPage.tsx    # Token-gated live slideshow wall (/wall/:slug)
│       └── components/
├── docs/superpowers/specs/     # Design spec
├── scripts/build.ps1           # Builds web/dist then cargo build --release
├── Dockerfile                  # Multi-stage Node + Rust + Alpine runtime
├── docker-compose.yml
├── .env.example
└── README.md
```

### 5.2 Database Schema (SQLite)
- **`admin_users`**: `id`, `username`, `password_hash` (Argon2id), `created_at`
- **`storage_targets`**:
  - `id`, `name`, `kind` (`local_onedrive` | `onedrive_graph` | `gdrive` | `s3`), `is_default`, `created_at`, `updated_at`
  - `config_json_enc` (AES-256-GCM encrypted JSON blob containing paths/client IDs/secrets/service-account JSON/folder IDs)
  - `public_summary_json` (non-secret metadata safe to display in UI, e.g. `root_path`, `parent_folder_id`, `has_credentials: true`)
- **`events`**:
  - `id`, `name`, `slug` (unique share code), `folder_name` (sanitized folder name inside storage target), `description`
  - `storage_target_id` (nullable -> falls back to default storage target, else `./data/uploads`)
  - `access_code_hash` (nullable Argon2/SHA hash for optional guest PIN)
  - `moderation_mode` (`auto_approve` | `require_approval`)
  - `allow_videos` (bool), `max_file_size_mb`, `max_uploads_per_event` (nullable), `expires_at` (nullable)
  - `keep_local_cache` (bool — keeps local staging copy for instant Admin ZIP/preview vs deleting after cloud sync)
  - `wall_token` (random 32-byte hex token for optional admin slideshow wall)
  - `accent_color`, `is_active`, `created_at`
- **`media_items`**:
  - `id`, `event_id`, `original_filename`, `stored_filename` (unique collision-safe name, e.g. `20261224_142011_a1b2c3_photo.jpg`)
  - `mime_type`, `media_kind` (`image` | `video`), `size_bytes`, `sha256_hash`
  - `guest_name`, `width`, `height`, `local_stage_path`, `thumbnail_path`
  - `status` (`approved` | `pending` | `rejected`), `is_favorite` (bool), `is_duplicate` (bool)
  - `sync_status` (`pending` | `synced` | `failed`), `remote_file_id`, `remote_web_url`, `sync_error`
  - `created_at`
- **`sync_jobs`**:
  - `id`, `media_id`, `event_id`, `storage_target_id`, `attempts`, `next_run_at`, `last_error`, `status` (`queued` | `running` | `done` | `failed`), `updated_at`

### 5.3 Storage & Direct Folder Delivery Flow
1. Guest submits file(s) (and optional client-generated JPEG `thumbnail` for `.heic` files) to `POST /api/e/:slug/upload` (multipart stream).
2. Server validates event is active, not expired, under upload limit, and checks guest session token if `access_code` is enabled.
3. Server streams payload to a temp file while computing `SHA-256` and enforcing `max_file_size_mb` + magic-byte/MIME allowlist.
4. Duplicate detection checks `(event_id, sha256_hash)`. Configurable behavior per event: either reject as duplicate (returning friendly "Already uploaded" receipt to guest) or flag `is_duplicate = 1` for admin review.
5. Server moves staged original to `./data/stage/<event_folder>/<stored_filename>` and creates a JPEG/WebP thumbnail in `./data/thumbs/<media_id>.webp` (pure Rust `image` crate for JPEG/PNG/WebP, optional `ffmpeg` CLI for video poster frames, or the guest-uploaded preview JPEG for `.heic` files).
6. **Moderation Gating (`auto_approve` vs. `require_approval`)**:
   - If `moderation_mode == auto_approve`, status is `approved` and delivery proceeds immediately: `local_onedrive` copies directly into `<SelectedFolder>/<EventFolderName>/<stored_filename>` and marks `sync_status = synced`; cloud backends (`onedrive_graph`, `gdrive`, `s3`) enqueue a `sync_jobs` row and wake `sync_worker`.
   - If `moderation_mode == require_approval`, status is `pending` and the file stays safely in local staging without touching OneDrive/GDrive/S3 until an Admin clicks **Approve** (which then triggers `local_onedrive` copy or enqueues `sync_jobs`). `keep_local_cache = false` never purges `pending` or `rejected` files before approval.
7. **On-Demand Remote Streaming (`keep_local_cache = false`)**:
   - When `keep_local_cache` is disabled and a synced original has been purged locally, Admin full-resolution downloads and streaming ZIP exports call `StorageBackend::download_stream()` to proxy-stream the original file back from OneDrive, Google Drive, or S3 on demand.
8. **Safe Admin Delete**:
   - Deleting a photo or event removes Safeshare DB records, thumbnails, and local staged files **only** by default (preventing accidental cloud data loss), with an explicit opt-in **"Also delete from remote storage"** checkbox/parameter that invokes `StorageBackend::delete_file()`.
9. **Guest Response**: Returns only `{ id, filename, status: "uploaded" | "duplicate" }` for *that* upload request. Guests have **no** endpoint to list, query, or fetch any media item.

### 5.4 Storage Driver Details (OneDrive & Google Drive)
- **OneDrive Local Folder Picker (`/api/admin/fs/browse`)**:
  - Admin-only endpoint listing Windows drives (`C:\`, `D:\`, etc.) or `/` on Linux, detecting OneDrive env vars (`OneDrive`, `OneDriveConsumer`, `OneDriveCommercial`), and allowing directory navigation + "Create New Folder" so the user can visually pick their OneDrive folder without typing paths manually.
- **OneDrive Cloud (Microsoft Graph)**:
  - Admin enters `client_id`, `tenant_id` (`common` or specific), `client_secret` (for confidential web OAuth or app-only SharePoint/OneDrive access) + optional `redirect_uri` for interactive Microsoft sign-in button that captures & encrypts the `refresh_token`, plus remote folder picker (`/me/drive/root/children` or `/users/{id}/drive/...`).
- **Google Drive API**:
  - Admin UI provides two clean tabs under "Google Drive API":
    1. **Service Account JSON** (simplest zero-OAuth-popup path): User pastes their Google Cloud Service Account JSON + shares their target Google Drive folder with the service account email + pastes the Target Folder ID (or full Drive folder URL, auto-parsed!).
    2. **OAuth 2.0 Credentials**: User types `Client ID`, `Client Secret`, `Refresh Token` (with an optional "Authorize in Browser" callback helper `/api/admin/storage/gdrive/callback`), and Target Folder ID/URL.
  - "Test Connection" verifies folder access and read/write permissions before saving.

### 5.5 Security Boundaries
- **Blind Guest Isolation**: No `GET /api/e/:slug/photos` route exists. `/api/media/*` and `/api/thumbs/*` strictly require either a valid Admin session cookie OR a matching `wall_token` (only serving `approved` items when `wall_token` is used).
- **Path Traversal Prevention**: Event `folder_name` and uploaded `original_filename` are sanitized through a strict allowlist (`[A-Za-z0-9 _.-]`, stripping `..`, drive letters, leading/trailing dots/spaces, and Windows reserved names `CON/PRN/AUX/NUL/COM1..9`).
- **Secret Protection**: All third-party credentials encrypted with AES-256-GCM using `SAFESHARE_MASTER_KEY` (auto-generated into `./data/master.key` on first run if env var is unset).
- **Rate Limiting & Upload Guards**: Per-IP upload concurrency & request limit middleware + strict byte-limit enforcement during multipart streaming.

---

## 6. What Is Left to the Builder

- Exact Rust crate versions in `Cargo.toml` and npm dependencies in `web/package.json`.
- Exact Tailwind styling, responsive component structure, and SVG icons (`lucide-react`).
- Retry backoff intervals (e.g., `5s, 30s, 2m, 10m, 1h`) and max retry count.
- Exact QR customization presets and printable card layout.
- Comprehensive unit tests (crypto, path sanitization, duplicate hashing, SQLite CRUD, privacy isolation, GDrive/OneDrive payload formatting) and integration tests (`axum` `oneshot` tests proving blind guest isolation and upload -> event folder delivery).
