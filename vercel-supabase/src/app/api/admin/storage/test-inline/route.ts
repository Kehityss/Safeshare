import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest } from '@/lib/auth';
import { CloudStorageConfig, testCloudConnection } from '@/lib/cloud-storage';

export async function POST(req: NextRequest) {
  if (!(await isAdminRequest(req))) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const cfg = (await req.json()) as CloudStorageConfig;
  const res = await testCloudConnection(cfg);
  return NextResponse.json(res);
}
