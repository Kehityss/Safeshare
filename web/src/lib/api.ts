import heic2any from 'heic2any';

export interface PublicEvent {
  name: string;
  slug: string;
  description: string;
  allow_videos: boolean;
  max_file_size_mb: number;
  has_access_code: boolean;
  unlocked: boolean;
  is_active: boolean;
  is_expired: boolean;
  accent_color: string;
  moderation_mode: string;
  allow_guest_view?: boolean;
  allow_guest_download?: boolean;
  view_url?: string | null;
}

export interface SelectedFolder {
  id: string;
  name: string;
  path: string;
}

export interface StorageConnection {
  id: string;
  provider: 'gdrive' | 'onedrive';
  account_email: string;
  selected_folders: SelectedFolder[];
  default_folder_id: string | null;
  has_token: boolean;
  created_at: string;
}

export interface StorageConnectionsResponse {
  connections: StorageConnection[];
  oauth_configured: {
    gdrive: boolean;
    onedrive: boolean;
  };
}

export interface RemoteFolderItem {
  id: string;
  name: string;
  path: string;
}

export interface GuestViewMediaItem {
  id: string;
  original_filename: string;
  media_kind: 'image' | 'video';
  size_bytes: number;
  guest_name: string;
  has_thumb: boolean;
  created_at: string;
  thumb_url: string;
  download_url: string | null;
}

export interface GuestViewResponse {
  event: {
    name: string;
    slug: string;
    description: string;
    accent_color: string;
    allow_guest_download: boolean;
    is_active: boolean;
    upload_url: string;
  };
  items: GuestViewMediaItem[];
}

export interface AdminEvent {
  id: string;
  name: string;
  slug: string;
  folder_name: string;
  description: string;
  storage_target_id: string | null;
  storage_connection_id: string | null;
  destination_folder_id: string | null;
  destination_folder_name: string | null;
  resolved_storage: { id: string; name: string; kind: string } | null;
  has_access_code: boolean;
  moderation_mode: 'auto_approve' | 'require_approval';
  duplicate_mode: 'flag' | 'reject';
  allow_videos: boolean;
  allow_guest_view: boolean;
  allow_guest_download: boolean;
  max_file_size_mb: number;
  max_uploads_per_event: number | null;
  expires_at: string | null;
  keep_local_cache: boolean;
  wall_token: string;
  view_token: string;
  accent_color: string;
  is_active: boolean;
  webhook_url: string | null;
  created_at: string;
  share_url: string;
  view_url: string;
  wall_url: string;
  stats: {
    total_media: number;
    pending_media: number;
    total_bytes: number;
  };
}

export interface MediaItem {
  id: string;
  event_id: string;
  original_filename: string;
  stored_filename: string;
  mime_type: string;
  media_kind: 'image' | 'video';
  size_bytes: number;
  sha256_hash: string;
  guest_name: string;
  width: number | null;
  height: number | null;
  has_thumb: boolean;
  has_local_cache: boolean;
  status: 'approved' | 'pending' | 'rejected';
  is_favorite: boolean;
  is_duplicate: boolean;
  sync_status: 'pending' | 'synced' | 'failed';
  remote_file_id: string | null;
  remote_web_url: string | null;
  sync_error: string | null;
  created_at: string;
  thumb_url: string;
  file_url: string;
}

export interface StorageTarget {
  id: string;
  name: string;
  kind: 'local_onedrive' | 'onedrive_graph' | 'gdrive' | 's3' | 'telegram';
  is_default: boolean;
  summary: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface DetectedTelegramChat {
  chat_id: string;
  title: string;
  chat_type: string;
  username: string | null;
  is_forum: boolean;
}

export interface FsBrowseResponse {
  current_path: string;
  parent_path: string | null;
  shortcuts: { label: string; path: string; kind: string }[];
  directories: { name: string; path: string }[];
}

export interface ConnectionTestResult {
  ok: boolean;
  message: string;
  details?: string | null;
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
    headers: {
      ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      // ignore non-JSON
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export async function generateHeicPreviewBlob(file: File): Promise<Blob | null> {
  const lower = file.name.toLowerCase();
  if (!lower.endsWith('.heic') && !lower.endsWith('.heif') && file.type !== 'image/heic') {
    return null;
  }
  try {
    const converted = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.72 });
    const blob = Array.isArray(converted) ? converted[0] : converted;
    const imgUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = imgUrl;
      });
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.8),
      );
    } finally {
      URL.revokeObjectURL(imgUrl);
    }
  } catch {
    return null;
  }
}

export function uploadMediaWithProgress(
  slug: string,
  file: File,
  guestName: string,
  eventToken: string | null,
  companionThumb: Blob | null,
  onProgress: (pct: number) => void,
): Promise<{ id: string; filename: string; status: string; moderation_status: string }> {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (guestName.trim()) {
      form.append('guest_name', guestName.trim());
    }
    if (companionThumb) {
      form.append('thumbnail', companionThumb, 'preview.jpg');
    }
    form.append('file', file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/e/${encodeURIComponent(slug)}/upload`, true);
    xhr.withCredentials = true;
    if (eventToken) {
      xhr.setRequestHeader('x-event-token', eventToken);
    }
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed);
        } else {
          reject(new Error(parsed.error || `Upload failed (${xhr.status})`));
        }
      } catch {
        reject(new Error(`Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new Error('Network connection interrupted'));
    xhr.send(form);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let val = bytes / 1024;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val.toFixed(val >= 10 ? 1 : 2)} ${units[idx]}`;
}
