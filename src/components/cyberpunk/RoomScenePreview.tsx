'use client';

import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useDarkMode } from '@/hooks/useDarkMode';
import type { Post } from '@/types';
import type { BookshelfCollection } from './furniture/types';
import type { HomepageSceneVariant } from './theme';

const LoadedSceneBanner = dynamic(() => import('./LoadedSceneBanner'), {
  ssr: false,
  loading: () => (
    <section
      className="relative flex h-screen items-center justify-center overflow-hidden bg-[#f8fafc] font-mono text-[11px] uppercase tracking-[0.32em] text-sky-900/60 dark:bg-[#050611] dark:text-cyan-100/60"
      aria-label="三维房间预览加载中"
    >
      Loading room preview / 载入预览场景
    </section>
  ),
});

export interface RoomScenePreviewProps {
  posts?: Post[];
  collections?: BookshelfCollection[];
}

export default function RoomScenePreview({
  posts = [],
  collections = [],
}: RoomScenePreviewProps) {
  const { isDark, toggleDark } = useDarkMode();
  const variant: HomepageSceneVariant = isDark ? 'night' : 'day';
  const isDay = variant === 'day';

  const shellClass = isDay
    ? 'border-sky-500/30 bg-white/82 text-sky-950 shadow-[0_8px_24px_rgba(15,23,42,0.08)]'
    : 'border-cyan-300/35 bg-[#050611]/78 text-cyan-50 shadow-[0_0_24px_rgba(34,211,238,0.18)]';

  const buttonClass = (active: boolean) => (isDay
    ? active
      ? 'bg-sky-500/18 text-sky-950 font-semibold'
      : 'text-sky-900/68 hover:bg-sky-500/10 hover:text-sky-950'
    : active
      ? 'bg-cyan-300/22 text-cyan-50 font-semibold'
      : 'text-cyan-100/68 hover:bg-cyan-300/12 hover:text-cyan-50');

  const toolbar = (
    <div
      data-room-preview-toolbar
      className={`flex items-center gap-1 rounded border px-1.5 py-1 font-mono text-[11px] backdrop-blur ${shellClass}`}
    >
      <Link
        href="/"
        className={`rounded px-2 py-1 transition ${buttonClass(false)}`}
        aria-label="返回首页"
      >
        ← 首页
      </Link>

      <span className={`h-3.5 w-px ${isDay ? 'bg-sky-500/25' : 'bg-cyan-300/25'}`} aria-hidden="true" />

      <button
        type="button"
        onClick={toggleDark}
        aria-label="切换昼夜风格"
        className={`flex cursor-pointer items-center gap-1 rounded px-2 py-1 transition ${buttonClass(true)}`}
      >
        <span aria-hidden="true">{isDay ? '☀' : '☾'}</span>
        <span>{isDay ? '日间' : '夜间'}</span>
      </button>
    </div>
  );

  return (
    <main className="h-screen overflow-hidden">
      <LoadedSceneBanner
        variant={variant}
        posts={posts}
        collections={collections}
        showScrollCue={false}
        topToolbar={toolbar}
      />
    </main>
  );
}
