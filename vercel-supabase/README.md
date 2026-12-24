# Safeshare — Vercel + Supabase Edition

Serverless edition of **Safeshare** built with **Next.js 15 App Router**, **Supabase Postgres**, **Supabase Private Storage** (direct signed PUT uploads bypassing Vercel's 4.5 MB request limit), **Google Drive API**, **OneDrive Graph API**, and **Apple iOS Liquid Glass UI**.

## 1. Setup Supabase
1. Create a project at [supabase.com](https://supabase.com).
2. Open **SQL Editor** and run `supabase/schema.sql` (creates `storage_targets`, `events`, `media_items`, locks RLS, and creates the private `safeshare-media` bucket).

## 2. Deploy to Vercel (Zero CLI Needed)
1. In [vercel.com](https://vercel.com), click **Add New Project** and import `https://github.com/Kehityss/Safeshare`.
2. Set **Root Directory** to `vercel-supabase`.
3. Add Environment Variables from `.env.example`:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_USERNAME`
   - `ADMIN_PASSWORD`
   - `SAFESHARE_MASTER_KEY`
4. Click **Deploy**.
