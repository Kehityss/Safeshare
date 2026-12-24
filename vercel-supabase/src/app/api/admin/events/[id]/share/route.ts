import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getPublicAppUrl, isAdminRequest } from '@/lib/auth';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const sb = getSupabaseAdmin();
  const [{ data: ev }, { data: invites }] = await Promise.all([
    sb.from('events').select('id, share_mode, allow_download, share_token, storage_target_id').eq('id', id).maybeSingle(),
    sb.from('folder_invites').select('*').eq('event_id', id).order('created_at', { ascending: false }),
  ]);
  if (!ev) return NextResponse.json({ error: 'Event not found' }, { status: 404 });

  const token = ev.share_token || crypto.randomBytes(12).toString('hex');
  if (!ev.share_token) {
    await sb.from('events').update({ share_token: token }).eq('id', id);
  }
  const baseUrl = getPublicAppUrl(req);
  return NextResponse.json({
    share_mode: ev.share_mode || 'upload_only',
    allow_download: ev.allow_download ?? true,
    share_token: token,
    share_url: `${baseUrl}/s/${token}`,
    storage_target_id: ev.storage_target_id,
    invites: invites || [],
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const body = (await req.json()) as {
    share_mode?: string;
    allow_download?: boolean;
    regenerate_token?: boolean;
    storage_target_id?: string | null;
  };
  const patch: Record<string, unknown> = {};
  if (body.share_mode && ['upload_only', 'viewer', 'editor'].includes(body.share_mode)) {
    patch.share_mode = body.share_mode;
  }
  if (typeof body.allow_download === 'boolean') {
    patch.allow_download = body.allow_download;
  }
  if (body.regenerate_token) {
    patch.share_token = crypto.randomBytes(12).toString('hex');
  }
  if (body.storage_target_id !== undefined) {
    patch.storage_target_id = body.storage_target_id || null;
    patch.remote_folder_id = null;
  }

  const sb = getSupabaseAdmin();
  const { data, error } = await sb.from('events').update(patch).eq('id', id).select().single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const baseUrl = getPublicAppUrl(req);
  return NextResponse.json({
    share_mode: data.share_mode,
    allow_download: data.allow_download,
    share_token: data.share_token,
    share_url: `${baseUrl}/s/${data.share_token}`,
    storage_target_id: data.storage_target_id,
  });
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const { email, role } = (await req.json()) as { email?: string; role?: string };
  const cleanEmail = (email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return NextResponse.json({ error: 'Valid email is required' }, { status: 400 });
  }
  const cleanRole = role === 'editor' ? 'editor' : 'viewer';
  const sb = getSupabaseAdmin();
  const { data, error } = await sb
    .from('folder_invites')
    .upsert({ event_id: id, email: cleanEmail, role: cleanRole }, { onConflict: 'event_id,email' })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ invite: data });
}

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { id } = await context.params;
  const inviteId = req.nextUrl.searchParams.get('invite_id');
  if (!inviteId) return NextResponse.json({ error: 'Missing invite_id' }, { status: 400 });
  const sb = getSupabaseAdmin();
  await sb.from('folder_invites').delete().eq('id', inviteId).eq('event_id', id);
  return NextResponse.json({ ok: true });
}
