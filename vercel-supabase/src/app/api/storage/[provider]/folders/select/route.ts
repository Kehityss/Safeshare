import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { SelectedFolder } from '@/lib/oauth-storage';
import { getSupabaseAdmin } from '@/lib/supabase';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ provider: string }> },
) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const { provider } = await context.params;
  if (provider !== 'gdrive' && provider !== 'onedrive') {
    return NextResponse.json({ error: 'Unsupported provider' }, { status: 400 });
  }

  const body = (await req.json()) as {
    connection_id: string;
    selected_folders: SelectedFolder[];
    default_folder_id?: string | null;
  };
  const folders = Array.isArray(body.selected_folders) ? body.selected_folders : [];
  const defaultFolderId = body.default_folder_id?.trim() || folders[0]?.id || '';

  const sb = getSupabaseAdmin();
  const { error } = await sb
    .from('storage_connections')
    .update({
      selected_folders_json: folders,
      default_folder_id: defaultFolderId,
    })
    .eq('id', body.connection_id)
    .eq('provider', provider);

  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, selected_folders: folders, default_folder_id: defaultFolderId });
}
