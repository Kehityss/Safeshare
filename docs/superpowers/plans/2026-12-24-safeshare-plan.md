# Safeshare Implementation Plan

> **For agentic workers:** Implementing natively via `superpowers:executing-plans` per user directive ("Build this GO ahead fast").

**Goal:** Build Safeshare, a self-hosted Rust (`axum` + `rusqlite`) + Embedded React (`rust-embed`) event photo/video collection platform with Apple iOS Glass UI, strict blind guest upload privacy, direct Event Folder landing in OneDrive / Google Drive / Local / S3, Zoho Creator CORS/embed readiness, and push to a public GitHub repository.

**Architecture:** Single Rust binary embedding the built Vite/React SPA. Guests upload blindly to `/api/e/:slug/upload` with zero access to other guests' media. Approved uploads land directly in `<TargetStorage>/<EventFolderName>/` via synchronous local/OneDrive-sync copy or an async SQLite-backed `sync_worker` for OneDrive Graph, Google Drive API, and S3.

**Tech Stack:** Rust 1.95 (`axum`, `tokio`, `rusqlite` bundled, `rust-embed`, `image`, `qrcode`, `zip`, `sha2`, `argon2`, `aes-gcm`, `jsonwebtoken`, `reqwest` rustls), React 19 + TypeScript + Vite + Tailwind CSS + `lucide-react` + `heic2any`.

**Spec:** [2026-12-24-safeshare-design.md](../specs/2026-12-24-safeshare-design.md)

## Global Constraints
- Windows `x86_64-pc-windows-msvc` compatible with zero C/OpenSSL/vcpkg/LLVM dependencies.
- Pure-Rust TLS (`rustls-tls`) and bundled SQLite (`rusqlite` `bundled`).
- Strict blind guest privacy: no guest API or UI may expose other guests' photos, filenames, or uploader names.
- Apple iOS Glass Design Principles (`DESIGN.md`): frosted translucent surfaces, specular borders, >= 44px touch targets, high-contrast ink, loading/empty/error states.
- Secrets encrypted at rest (AES-256-GCM) and never returned in plaintext via API.

## Review Focus
1. Path traversal / Windows reserved names (`CON`, `..`, `\`, `/`) in event `folder_name` or uploaded `original_filename`.
2. Guest privacy bypass (attempting to access `/api/media/:id`, `/api/thumbs/:id`, `/api/admin/*`, or `/wall/:slug` without valid admin cookie / wall token).
3. `require_approval` gating: pending/rejected uploads must NOT be copied to OneDrive/GDrive/S3 until admin approves.
4. `keep_local_cache = false` behavior: pending uploads must not be purged; synced remote files stream back via `StorageBackend::download_stream` for ZIP/preview.
5. `Safe delete`: deleting an item/event removes DB + local cache only unless `delete_remote = true` is explicitly passed.

---

### Task 1: Cargo Scaffold, Config, Crypto, Path Sanitization & SQLite DB
- `Cargo.toml`, `.gitignore`, `.env.example`
- `src/config.rs`: environment config (`PORT`, `DATA_DIR`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `ALLOWED_ORIGINS`, `FRAME_ANCESTORS`, `SAFESHARE_MASTER_KEY`).
- `src/crypto.rs`: Argon2id hashing/verification, AES-256-GCM encrypt/decrypt for storage configs, HMAC-SHA256 signed session tokens + constant-time verification.
- `src/storage/mod.rs` (initial): `sanitize_folder_name`, `sanitize_filename`, `StorageBackend` trait, `StorageConfig` enum.
- `src/db.rs`: SQLite pool/mutex wrapper with WAL mode, foreign keys, schema creation, and typed CRUD operations (`admin_users`, `storage_targets`, `events`, `media_items`, `sync_jobs`).
- Unit tests in `crypto.rs`, `storage/mod.rs`, `db.rs`.

### Task 2: Storage Drivers (`local`, `onedrive`, `gdrive`, `s3`) & Sync Worker
- `src/storage/local.rs`: Local disk & OneDrive Sync folder driver (`%OneDrive%`, `%OneDriveConsumer%`, `%OneDriveCommercial%` detection + `/api/admin/fs/browse` directory listing).
- `src/storage/onedrive.rs`: Microsoft Graph API v1.0 driver (OAuth2 token refresh / client credentials, folder ensure/create, small PUT <= 4MiB + `createUploadSession` chunked upload, `download_stream`, `delete_file`, `test_connection`).
- `src/storage/gdrive.rs`: Google Drive v3 driver (Service Account RS256 JWT assertion + OAuth2 Refresh Token flow, Drive URL/ID parser, subfolder resolve/create, multipart/resumable upload, `download_stream`, `delete_file`, `test_connection`).
- `src/storage/s3.rs`: S3-compatible AWS SigV4 REST driver (`reqwest` + HMAC-SHA256 signing for PutObject/GetObject/DeleteObject/ListObjectsV2).
- `src/sync_worker.rs`: Background Tokio worker polling `sync_jobs` with `Notify` wakeup, exponential backoff, `keep_local_cache` cleanup only on `approved` + `synced`.
- Unit tests for SigV4 signing, Drive folder ID extraction, JWT claims, and local OneDrive sync folder writes.

### Task 3: Media Pipeline, Auth Middleware & Axum Routes
- `src/media.rs`: Streaming multipart ingestion, size cap, magic-byte/extension check, SHA-256 hashing, pure-Rust thumbnail generation (`image` crate -> WebP/JPEG), companion `.heic` preview thumbnail support, optional `ffmpeg` CLI video poster frame.
- `src/auth.rs`: Admin cookie session extractor, Guest event-code verification token, Wall token validator.
- `src/routes/guest.rs`: `GET /api/e/:slug`, `POST /api/e/:slug/verify`, `POST /api/e/:slug/upload`.
- `src/routes/admin_auth.rs`, `admin_events.rs` (CRUD, QR SVG/PNG, streaming ZIP with local/remote fallback, wall feed), `admin_media.rs` (list, filter, approve/reject, favorite, safe delete, thumb/original serving), `admin_storage.rs` (target CRUD, FS browser, OAuth callback helpers, test connection, retry failed syncs).
- `src/routes/mod.rs` & `src/main.rs`: CORS + CSP (`FRAME_ANCESTORS`) + `rust-embed` SPA fallback.
- Integration tests using `tower::ServiceExt::oneshot` verifying blind guest privacy, moderation gating, duplicate detection, safe delete, and direct event folder output.

### Task 4: Apple iOS Glass React + TypeScript Frontend & Container Files
- `web/` Vite + React + TypeScript + Tailwind CSS v4 + `lucide-react` + `heic2any`.
- `web/src/styles/glass.css`: Apple iOS Liquid Glass utilities, light/dark surface variables, continuous squircle curves, subtle animations.
- Pages: `GuestUpload.tsx` (mobile-first blind dropbox + camera + queue + browser HEIC thumbnailer), `AdminLogin.tsx`, `AdminLayout.tsx`, `EventsPage.tsx` (create event folder, QR modal, share link, Zoho embed snippet), `EventDetail.tsx` (gallery, moderation filter, ZIP export, wall launcher, safe delete modal), `StoragePage.tsx` (OneDrive visual folder browser, OneDrive Graph OAuth form, Google Drive API Service Account / OAuth form, S3 form, test button), `WallPage.tsx` (live dark-glass slideshow).
- `scripts/build.ps1`, `Dockerfile`, `docker-compose.yml`, `README.md`.

### Task 5: End-to-End Verification & Public GitHub Push
- Build `web/dist`, run `cargo test`, build release binary `cargo build --release`.
- Start release binary on a test port, run live HTTP smoke tests (admin setup/login, create storage target + event folder, blind upload, verify guest cannot list photos, verify file landed in event folder, download ZIP).
- Create public GitHub repo via `gh repo create Safeshare --public --source=. --remote=origin --push` and verify repo URL & clean status.
