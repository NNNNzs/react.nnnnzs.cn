import type { CacheImpactPlan } from '@/lib/cache-impact';

type CdnClient = {
  PurgeUrlsCache(input: { Urls: string[] }): Promise<TencentCdnPurgeSubmissionResponse>;
  PurgePathCache(input: {
    Paths: string[];
    FlushType: 'delete';
  }): Promise<TencentCdnPurgeSubmissionResponse>;
  DescribePurgeTasks(input: TencentCdnPurgeTasksRequest): Promise<TencentCdnPurgeTasksResponse>;
};

export type TencentCdnPurgeType = 'url' | 'path';
export type TencentCdnPurgeStatus = 'process' | 'done' | 'fail';
export type TencentCdnPurgeArea = 'mainland' | 'overseas' | 'global';

export interface TencentCdnPurgeTasksRequest {
  PurgeType?: TencentCdnPurgeType;
  StartTime?: string;
  EndTime?: string;
  Offset?: number;
  Limit?: number;
  Keyword?: string;
  Status?: TencentCdnPurgeStatus;
  Area?: TencentCdnPurgeArea;
}

export interface TencentCdnPurgeTask {
  TaskId?: string;
  Url?: string;
  Status?: TencentCdnPurgeStatus;
  PurgeType?: TencentCdnPurgeType;
  FlushType?: 'flush' | 'delete';
  CreateTime?: string;
}

export interface TencentCdnPurgeTasksResponse {
  PurgeLogs?: TencentCdnPurgeTask[];
  TotalCount?: number;
  RequestId?: string;
}

export interface TencentCdnPurgeSubmissionResponse {
  TaskId?: string;
  RequestId?: string;
}

export interface TencentCdnPurgeTasksQuery {
  startTime: string;
  endTime: string;
  offset: number;
  limit: number;
  purgeType?: TencentCdnPurgeType;
  keyword?: string;
  status?: TencentCdnPurgeStatus;
  area?: TencentCdnPurgeArea;
}

const recentPurges = new Map<string, { revision: string; submittedAt: number }>();
const DEFAULT_SITE_URL = 'https://www.nnnnzs.cn';
const URL_BATCH_SIZE = 1000;
const PATH_BATCH_SIZE = 500;

export function getTencentCdnSiteUrl(): string {
  const configured =
    process.env.CDN_SITE_URL ||
    (process.env.NEXT_PUBLIC_SITE_URL?.includes('localhost')
      ? undefined
      : process.env.NEXT_PUBLIC_SITE_URL);
  return (configured || DEFAULT_SITE_URL).replace(/\/+$/, '');
}

function toAbsoluteUrl(value: string): string {
  const absolute = /^https?:\/\//i.test(value)
    ? value
    : `${getTencentCdnSiteUrl()}${value.startsWith('/') ? value : `/${value}`}`;
  return new URL(absolute).href;
}

export function classifyTencentCdnTargets(
  plan: Pick<CacheImpactPlan, 'cdnPagePaths' | 'cdnAssetUrls' | 'cdnFullSite'>,
): { urlTargets: string[]; pathTargets: string[] } {
  const urlTargets = plan.cdnAssetUrls.map(toAbsoluteUrl);
  if (!plan.cdnFullSite) urlTargets.push(...plan.cdnPagePaths.map(toAbsoluteUrl));
  return {
    urlTargets: [...new Set(urlTargets)],
    pathTargets: plan.cdnFullSite ? [`${getTencentCdnSiteUrl()}/`] : [],
  };
}

function wasSubmitted(key: string, revision: string): boolean {
  const previous = recentPurges.get(key);
  return previous?.revision === revision && Date.now() - previous.submittedAt < dedupeWindow();
}

function dedupeWindow() {
  return Number(process.env.CDN_PURGE_DEDUPE_MS || 10_000);
}

function rememberSubmission(keys: string[], revision: string) {
  const now = Date.now();
  for (const [candidate, timestamp] of recentPurges) {
    if (now - timestamp.submittedAt >= dedupeWindow()) recentPurges.delete(candidate);
  }
  for (const key of keys) recentPurges.set(key, { revision, submittedAt: now });
}

function chunks<T>(values: T[], size: number): T[][] {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    result.push(values.slice(index, index + size));
  }
  return result;
}

async function createClient(): Promise<CdnClient> {
  const secretId = process.env.SecretId || process.env.COS_SECRET_ID;
  const secretKey = process.env.SecretKey || process.env.COS_SECRET_KEY;
  if (!secretId || !secretKey) {
    throw new Error('腾讯云 CDN 配置缺失：SecretId 或 SecretKey');
  }

  const sdk = await import('tencentcloud-sdk-nodejs');
  return new sdk.cdn.v20180606.Client({
    credential: { secretId, secretKey },
    region: '',
    profile: { httpProfile: { endpoint: 'cdn.tencentcloudapi.com', reqTimeout: 10 } },
  }) as CdnClient;
}

export async function purgeTencentCdn(
  plan: Pick<CacheImpactPlan, 'cdnPagePaths' | 'cdnAssetUrls' | 'cdnFullSite'>,
  options: {
    revision?: string;
    submit?: (request: () => Promise<TencentCdnPurgeSubmissionResponse>) => Promise<TencentCdnPurgeSubmissionResponse>;
    client?: CdnClient;
  } = {},
): Promise<void> {
  const revision = options.revision ?? 'deploy';
  const submit = options.submit ?? ((request) => request());
  const { urlTargets, pathTargets } = classifyTencentCdnTargets(plan);
  const urls = urlTargets.filter((url) => !wasSubmitted(`url:${url}`, revision));
  const paths = pathTargets.filter((path) => !wasSubmitted(`path:${path}`, revision));
  if (!urls.length && !paths.length) return;
  const client = options.client ?? await createClient();

  const failures: unknown[] = [];
  for (const [kind, targets, size] of [['url', urls, URL_BATCH_SIZE], ['path', paths, PATH_BATCH_SIZE]] as const) {
    for (const batch of chunks(targets, size)) {
      try {
        const response = await submit(() => kind === 'url'
          ? client.PurgeUrlsCache({ Urls: batch })
          : client.PurgePathCache({ Paths: batch, FlushType: 'delete' }));
        rememberSubmission(batch.map((target) => `${kind}:${target}`), revision);
        console.info('[CDN刷新] 已提交', {
          kind, count: batch.length, taskId: response.TaskId, requestId: response.RequestId,
        });
      } catch (error) {
        failures.push(error);
        console.error('[CDN刷新] 批次提交失败', { kind, targets: batch, revision, error });
      }
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, '部分 CDN 刷新批次提交失败');
}

export async function purgeTencentCdnUrl(
  url: string,
  clientOverride?: CdnClient,
): Promise<TencentCdnPurgeSubmissionResponse & { deduplicated?: boolean }> {
  const key = `manual-url:${url}`;
  if (wasSubmitted(key, 'manual')) {
    return { deduplicated: true };
  }

  const client = clientOverride || await createClient();
  const response = await client.PurgeUrlsCache({ Urls: [url] });
  rememberSubmission([key], 'manual');
  console.info('[CDN刷新] 当前页面 URL 刷新已提交', {
    url,
    taskId: response.TaskId,
    requestId: response.RequestId,
  });
  return response;
}

export async function queryTencentCdnPurgeTasks(
  input: TencentCdnPurgeTasksQuery,
  clientOverride?: CdnClient,
): Promise<TencentCdnPurgeTasksResponse> {
  const client = clientOverride || await createClient();

  return client.DescribePurgeTasks({
    StartTime: input.startTime,
    EndTime: input.endTime,
    Offset: input.offset,
    Limit: input.limit,
    PurgeType: input.purgeType,
    Keyword: input.keyword,
    Status: input.status,
    Area: input.area,
  });
}
