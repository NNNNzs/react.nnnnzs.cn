/**
 * GA4 事件集中封装（P0/P1/P2 共用）
 *
 * 所有自定义事件都走 trackGaEvent，不直接调 window.gtag。
 * - window.gtag 不存在时（统计脚本被拦截或尚未加载）静默丢弃，不抛错。
 * - 不发送任何个人身份信息：不发评论内容、不发聊天内容、不发搜索词原文。
 */

import { isAnalyticsExcludedPath } from './analytics-excluded-path';

declare global {
  interface Window {
    gtag?: (
      command: 'event' | 'config' | 'js',
      target: string | Date,
      params?: Record<string, unknown>
    ) => void;
  }
}

/** 事件名常量 */
export const GA_EVENTS = {
  /** 文章页浏览（带文章元数据） */
  VIEW_ARTICLE: 'view_article',
  /** 相关推荐点击 */
  RELATED_POST_CLICK: 'related_post_click',
  /** 文章卡片点击（首页/列表页） */
  ARTICLE_CARD_CLICK: 'article_card_click',
  /** 合集点击 */
  COLLECTION_CLICK: 'collection_click',
  /** 标签/分类点击 */
  TAG_CLICK: 'tag_click',
  /** 首页加载更多 */
  LOAD_MORE_CLICK: 'load_more_click',
  /** 文章点赞 */
  LIKE_CLICK: 'like_click',
  /** 合集点赞 */
  COLLECTION_LIKE_CLICK: 'collection_like_click',
  /** 评论提交/回复 */
  COMMENT_SUBMIT: 'comment_submit',
  /** 评论点赞 */
  COMMENT_LIKE_CLICK: 'comment_like_click',
  /** 复制分享链接 */
  SHARE_COPY_CLICK: 'share_copy_click',
  /** DocSearch 选结果 */
  SEARCH_SELECT: 'search_select',
  /** 主题切换 */
  THEME_TOGGLE: 'theme_toggle',
  /** AI 聊天新建会话 */
  CHAT_START: 'chat_start',
} as const;

export type GaEventName = (typeof GA_EVENTS)[keyof typeof GA_EVENTS];

/** 事件参数：只允许标量值 */
export type GaEventParams = Record<string, string | number | boolean | undefined>;

/**
 * gtag 就绪队列（page_view 与所有自定义事件共用）。
 *
 * 背景：gtag 内联脚本是 afterInteractive 加载，首访直接打开文章时，
 * ArticlePageTracker 的 effect 可能先于脚本执行；旧实现直接丢弃事件。
 * 这里把未就绪时的调用排队，等 window.gtag 出现后再发。
 * - gtag 已就绪时同步执行；
 * - 5 秒仍未就绪（脚本被拦截或加载失败）则丢弃队列，不报错、不重试；
 * - 返回取消函数：切页/卸载时调用，避免给旧路径补发（见 GoogleAnalytics）。
 */
type PendingCallback = { fn: () => void; cancelled: boolean };

const pendingCallbacks: PendingCallback[] = [];
let readyPollerRunning = false;

function startReadyPoller(): void {
  if (readyPollerRunning) return;
  readyPollerRunning = true;
  let attempts = 0;
  const timer = window.setInterval(() => {
    attempts += 1;
    if (window.gtag) {
      window.clearInterval(timer);
      readyPollerRunning = false;
      const callbacks = pendingCallbacks.splice(0);
      callbacks.forEach((entry) => {
        if (!entry.cancelled) entry.fn();
      });
    } else if (attempts >= 50) {
      // 5 秒仍未就绪：丢弃队列，不报错
      window.clearInterval(timer);
      readyPollerRunning = false;
      pendingCallbacks.length = 0;
    }
  }, 100);
}

/**
 * 等 window.gtag 就绪后执行回调，返回取消函数。
 * 服务端渲染时返回空取消函数。
 */
export function whenGtagReady(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (window.gtag) {
    callback();
    return () => {};
  }
  const entry: PendingCallback = { fn: callback, cancelled: false };
  pendingCallbacks.push(entry);
  startReadyPoller();
  return () => {
    entry.cancelled = true;
  };
}

/**
 * 事件发送队列：所有事件共用一个出口，两次实际 push 之间至少间隔 SEND_GAP_MS。
 *
 * 根因（2026-12-11 Mac headless Chrome + CDP 实测，本地生产构建）：
 * gtag.js 会把每个事件的 collect 请求延迟约 5 秒发出，且 5 秒窗口内连续
 * 推入的事件会被静默丢弃、只发第一个——与 transport 无关（beacon/xhr/image
 * 下密集 3 连发都只发第 1 个）、与网络快慢无关（collect 请求本身只要 250–570ms）。
 * 实测：100ms 间隔 3 连发只发第 1 个；间隔 2s 的第 2 个也丢；间隔 5s/6s 的都发。
 * SPA 场景正好撞上这个窗口：点文章卡片（article_card_click）后，
 * 挂载的 view_article 与 page_view 在几百毫秒内接连推入，全被丢弃，
 * 而点击类事件本身因离上一个事件超过 5 秒反而正常发出。
 * 因此所有事件（page_view 与自定义事件）都经过同一个队列串行发出，
 * 间隔 6 秒（窗口 5 秒，留 1 秒余量）；排队期间切页则由各事件自己的
 * 路径检查（onlyIfPath / 排除路径）在真正 push 前丢弃过期事件。
 * 注意：gtag.js 尚未加载时推入 dataLayer 的积压事件由 gtag.js 自己按
 * 5 秒节奏排空、不丢（整页加载时 page_view 5s、view_article 10s 各 1 条），
 * 队列只管 push 的间隔，不等 gtag.js 加载——等 stub 就绪仍由 whenGtagReady 负责。
 */
const SEND_GAP_MS = 6000;

type GaQueuedJob = {
  /** 真正 push 前执行：做路径检查并调用 window.gtag；返回是否实际 push 了 */
  run: () => boolean;
  cancelled: boolean;
};

const sendQueue: GaQueuedJob[] = [];
let lastPushAt = 0;
let dispatchTimer: number | null = null;

function pumpQueue(): void {
  if (typeof window === 'undefined') return;
  // 丢弃队首已被取消的任务（不消耗间隔）
  while (sendQueue.length > 0 && sendQueue[0].cancelled) sendQueue.shift();
  if (sendQueue.length === 0 || dispatchTimer !== null) return;
  const wait = Math.max(0, lastPushAt + SEND_GAP_MS - Date.now());
  dispatchTimer = window.setTimeout(() => {
    dispatchTimer = null;
    const job = sendQueue.shift();
    if (job && !job.cancelled) {
      if (job.run()) lastPushAt = Date.now();
    }
    pumpQueue();
  }, wait);
}

function enqueueGaJob(job: GaQueuedJob): void {
  sendQueue.push(job);
  pumpQueue();
}

/**
 * 发送 GA4 自定义事件。
 * - gtag 未就绪时排队等就绪（whenGtagReady 共用队列），不等到就丢弃；
 * - 事件先进入串行发送队列（见上），两次 push 间隔至少 6 秒，避免被 gtag.js 节流丢弃；
 * - 真正 push 前再检查当前路径：SPA 切页后统计脚本仍在页内，从公开页进入
 *   /c 等排除页后触发的事件必须丢弃（排除页 Network 应无 GA 请求）。
 * - options.onlyIfPath：仅当发送时仍在该路径才发（供挂载时发一次的
 *   事件用，如 view_article；等待期间已切页则丢弃）。
 */
export function trackGaEvent(
  eventName: GaEventName,
  params?: GaEventParams,
  options?: { onlyIfPath?: string },
): void {
  if (typeof window === 'undefined') return;
  whenGtagReady(() => {
    enqueueGaJob({
      cancelled: false,
      run: () => {
        if (isAnalyticsExcludedPath(window.location.pathname)) return false;
        if (options?.onlyIfPath && window.location.pathname !== options.onlyIfPath) return false;
        if (!window.gtag) return false;
        window.gtag('event', eventName, params ?? {});
        return true;
      },
    });
  });
}

/**
 * 手动发送 page_view（page_view 由代码完全接管时用）。
 * 与 trackGaEvent 共用就绪队列与串行发送队列；返回取消函数，切页/卸载时调用，
 * 避免等待期间切页后给旧路径补发（已排队未发出的任务会被标记取消、不再发出）。
 * 注意：send_page_view: false 关不掉增强型衡量里的历史记录监听，
 * 还须在 GA4 后台关闭数据流“Page changes based on browser history events”
 * 选项（见 plan.md 发布清单），否则 SPA 切页会记两次。
 */
export function sendPageView(pathname: string): () => void {
  if (typeof window === 'undefined') return () => {};
  const job: GaQueuedJob = {
    cancelled: false,
    run: () => {
      if (window.location.pathname !== pathname) return false;
      if (isAnalyticsExcludedPath(window.location.pathname)) return false;
      if (!window.gtag) return false;
      window.gtag('event', 'page_view', { page_path: pathname });
      return true;
    },
  };
  const cancelReady = whenGtagReady(() => enqueueGaJob(job));
  return () => {
    job.cancelled = true;
    cancelReady();
  };
}

/**
 * 从文章 path（/post/<slug> 或完整 URL）取 slug；取不到时用 id 兜底。
 * SerializedPost 没有 slug 字段，统一用 path 派生。
 */
export function slugFromPostPath(
  path: string | null | undefined,
  fallbackId?: number,
): string {
  if (path) {
    let p = path;
    try {
      // 完整 URL 时只取 pathname
      p = new URL(p).pathname;
    } catch {
      // 相对路径：原样处理
    }
    const match = p.match(/^\/post\/(.+)$/);
    if (match) return match[1];
    return p.replace(/^\/+/, '');
  }
  return fallbackId !== undefined ? String(fallbackId) : 'unknown';
}

/** 标签列表拼接（逗号分隔，限前 limit 个） */
export function joinTagList(tags: string[] | undefined | null, limit = 3): string {
  if (!tags || tags.length === 0) return '';
  return tags.slice(0, limit).join(',');
}

/** 文章字数分段（不发原始数字，避免高基数维度） */
export function bucketWordCount(length: number): string {
  if (length < 1000) return '<1000';
  if (length < 3000) return '1000-3000';
  if (length < 6000) return '3000-6000';
  return '>6000';
}

/** 评论/消息内容长度分段（只发分段，不发内容） */
export function bucketContentLength(length: number): string {
  if (length <= 0) return '0';
  if (length < 50) return '<50';
  if (length < 200) return '50-200';
  if (length < 500) return '200-500';
  return '>500';
}

/** 搜索词长度分段（只发分段，绝不发 query 原文） */
export function bucketQueryLength(length: number): string {
  if (length <= 0) return 'unknown';
  if (length <= 2) return '1-2';
  if (length <= 5) return '3-5';
  return '>5';
}

/** 文章卡片所在的列表类型 */
export type ArticleCardListType =
  | 'home'
  | 'collection'
  | 'tag'
  | 'category'
  | 'archives'
  | 'timeline';
