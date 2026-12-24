# Picpool — Vercel + Supabase Edition

Serverless edition of **Picpool** built with **Next.js 15 App Router**, **Supabase Postgres**, **Supabase Private Storage** (direct signed PUT uploads bypassing Vercel's 4.5 MB request limit), **Google Drive & OneDrive OAuth Folder Picker**, **Manual API / File Explorer Sync**, and **Apple iOS Liquid Glass UI**.

## 1. Setup Supabase
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run `supabase/schema.sql` (or `supabase/migration_v3_picpool.sql` when upgrading an existing database).

## 2. Deploy to Vercel (Zero CLI Needed)
1. In [vercel.com](https://vercel.com), click **Add New Project** and import `https://github.com/Kehityss/Safeshare`.
2. Set **Root Directory** to `vercel-supabase`.
3. Add Environment Variables from `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `TOKEN_ENCRYPTION_KEY` (or legacy `SAFESHARE_MASTER_KEY`)
   - `OAUTH_REDIRECT_BASE_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`
4. Click **Deploy**.
