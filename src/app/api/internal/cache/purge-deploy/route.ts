import { readFile, rename, unlink } from 'node:fs/promises';
import { NextRequest, NextResponse } from 'next/server';
import { collectDeployCacheImpact } from '@/lib/cache-impact';
import { isAuthorizedInternalCacheRequest } from '@/lib/internal-cache-auth';
import { executeDeployCacheImpact } from '@/services/cache-refresh';
import { getDeployCacheCatalog } from '@/services/deploy-cache';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface DeployPurgeManifest {
  source: 'deploy';
  changedFiles: string[];
  fullSite?: boolean;
  commit?: string;
  version?: string;
  createdAt?: string;
}

const MANIFEST_PATH =
  process.env.CDN_PURGE_MANIFEST_PATH || '/app/.cdn-purge/pending.json';

export async function POST(request: NextRequest) {
  if (!isAuthorizedInternalCacheRequest(request)) {
    return NextResponse.json({ status: false, message: '未授权' }, { status: 401 });
  }

  const processingPath = `${MANIFEST_PATH}.processing`;
  try {
    await rename(MANIFEST_PATH, processingPath);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') {
      return NextResponse.json({ status: true, message: '没有待处理的 CDN 刷新清单' });
    }
    console.error('[部署CDN刷新] 获取清单失败:', error);
    return NextResponse.json({ status: true, message: '读取清单失败，已跳过' });
  }

  try {
    const manifest = JSON.parse(await readFile(processingPath, 'utf8')) as DeployPurgeManifest;
    const catalog = manifest.fullSite
      ? { postPaths: [], tagNames: [], categoryNames: [], collectionSlugs: [] }
      : await getDeployCacheCatalog();
    const plan = collectDeployCacheImpact(manifest.changedFiles || [], catalog);
    if (manifest.fullSite) plan.cdnFullSite = true;
    await executeDeployCacheImpact(plan);
    console.info('[部署CDN刷新] 清单消费完成', {
      commit: manifest.commit,
      version: manifest.version,
      changedFiles: manifest.changedFiles?.length || 0,
      fullSite: Boolean(plan.cdnFullSite),
    });
    return NextResponse.json({ status: true, message: '部署 CDN 刷新已执行' });
  } catch (error) {
    console.error('[部署CDN刷新] 执行失败，不影响部署结果:', error);
    return NextResponse.json({ status: true, message: 'CDN 刷新失败，已记录日志' });
  } finally {
    await unlink(processingPath).catch(() => {});
  }
}
