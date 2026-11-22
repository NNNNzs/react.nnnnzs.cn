import { NextResponse } from 'next/server';
import { isAuthorizedInternalCacheRequest } from '@/lib/internal-cache-auth';
import { warmDeployCache } from '@/services/deploy-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

let running: ReturnType<typeof warmDeployCache> | undefined;

export async function POST(request: Request) {
  if (!isAuthorizedInternalCacheRequest(request)) {
    return NextResponse.json({ status: false, message: '未授权' }, { status: 401 });
  }
  try {
    running ??= warmDeployCache().finally(() => { running = undefined; });
    return NextResponse.json({ status: true, ...await running });
  } catch (error) {
    console.error('[部署源站预热] 获取页面清单失败', error);
    return NextResponse.json({ status: false, message: '获取预热清单失败' }, { status: 503 });
  }
}
