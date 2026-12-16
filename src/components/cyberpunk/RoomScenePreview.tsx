'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useDarkMode } from '@/hooks/useDarkMode';
import type { Post } from '@/types';
import type { BookshelfCollection } from './furniture/types';
import type { HomepageSceneVariant } from './theme';
import {
  EQUINOX_DECLINATION,
  WINTER_SOLSTICE_DECLINATION,
  computeSolarState,
  createRealtimeSunConfig,
  formatSolarHour,
  shouldUseRealtimeSun,
} from './sunLab';
import type { SunLabConfig } from './sunLab';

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

const TIME_PRESETS = [
  { label: '08:30', value: 8.5 },
  { label: '10:30', value: 10.5 },
  { label: '12:00', value: 12 },
  { label: '15:30', value: 15.5 },
] as const;

const SEASON_PRESETS = [
  { label: '冬至', value: WINTER_SOLSTICE_DECLINATION },
  { label: '立春/立秋', value: WINTER_SOLSTICE_DECLINATION / 2 },
  { label: '春分', value: EQUINOX_DECLINATION },
] as const;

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

  const [sunLab, setSunLab] = useState<SunLabConfig>(() => createRealtimeSunConfig(true));
  const [panelOpen, setPanelOpen] = useState(true);
  const [playing, setPlaying] = useState(false);

  const solar = useMemo(() => computeSolarState(sunLab), [sunLab]);
  const realtimeSunActive = useMemo(() => shouldUseRealtimeSun(variant, sunLab), [variant, sunLab]);

  useEffect(() => {
    if (!playing || !isDay || !sunLab.enabled) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      setSunLab((prev) => {
        const nextHour = prev.solarHour + dt * 1.2;
        return { ...prev, solarHour: nextHour > 20 ? 5.5 : nextHour };
      });
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, isDay, sunLab.enabled]);

  const updateLab = <K extends keyof SunLabConfig>(key: K, value: SunLabConfig[K]) => {
    setSunLab((prev) => ({ ...prev, [key]: value }));
  };

  const resetToNow = () => {
    setPlaying(false);
    setSunLab(createRealtimeSunConfig(true));
  };

  const statusText = !isDay
    ? '夜间无太阳'
    : !sunLab.enabled
      ? '静态烘焙光'
      : realtimeSunActive
        ? '实时太阳'
        : '日落回退静光';

  const shellClass = isDay
    ? 'border-sky-500/30 bg-white/86 text-sky-950 shadow-[0_8px_24px_rgba(15,23,42,0.10)]'
    : 'border-cyan-300/35 bg-[#050611]/82 text-cyan-50 shadow-[0_0_24px_rgba(34,211,238,0.18)]';

  const buttonClass = (active: boolean) => (isDay
    ? active
      ? 'bg-sky-500/20 text-sky-950 font-semibold border-sky-500/45'
      : 'text-sky-900/72 hover:bg-sky-500/10 hover:text-sky-950 border-sky-500/20'
    : active
      ? 'bg-cyan-300/22 text-cyan-50 font-semibold border-cyan-300/50'
      : 'text-cyan-100/72 hover:bg-cyan-300/12 hover:text-cyan-50 border-cyan-300/20');

  const mutedTextClass = isDay ? 'text-sky-900/65' : 'text-cyan-100/65';
  const dividerClass = isDay ? 'border-sky-500/20' : 'border-cyan-300/20';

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

      <span className={`h-3.5 w-px ${isDay ? 'bg-sky-500/25' : 'bg-cyan-300/25'}`} aria-hidden="true" />

      <button
        type="button"
        onClick={() => setPanelOpen((open) => !open)}
        className={`cursor-pointer rounded px-2 py-1 transition ${buttonClass(panelOpen)}`}
      >
        {panelOpen ? '收起调试' : '展开调试'}
      </button>
    </div>
  );

  const overlayPanel = panelOpen ? (
    <aside
      data-sun-lab-panel
      onDoubleClick={(event) => event.stopPropagation()}
      className={`w-[292px] rounded-md border p-3 font-mono text-[11px] backdrop-blur-md ${shellClass}`}
    >
      <div className={`flex items-center justify-between border-b pb-2 ${dividerClass}`}>
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              realtimeSunActive
                ? 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.9)]'
                : 'bg-slate-400'
            }`}
          />
          <span className="font-semibold tracking-wider">日光调试台</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={resetToNow}
            className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition ${buttonClass(false)}`}
          >
            此刻
          </button>
          {isDay ? (
            <button
              type="button"
              onClick={() => updateLab('enabled', !sunLab.enabled)}
              className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition ${buttonClass(sunLab.enabled)}`}
            >
              {sunLab.enabled ? '实时光: 开' : '实时光: 关'}
            </button>
          ) : null}
        </div>
      </div>

      {/* 状态读数 */}
      <div className={`mt-2 grid grid-cols-3 gap-1.5 rounded border p-2 text-center ${dividerClass}`}>
        <div>
          <div className={`text-[10px] ${mutedTextClass}`}>高度角</div>
          <div className="font-semibold tabular-nums">{solar.altitudeDeg.toFixed(1)}°</div>
        </div>
        <div>
          <div className={`text-[10px] ${mutedTextClass}`}>方位角</div>
          <div className="font-semibold tabular-nums">{solar.azimuthDeg.toFixed(1)}°</div>
        </div>
        <div>
          <div className={`text-[10px] ${mutedTextClass}`}>当前状态</div>
          <div className="font-semibold">{statusText}</div>
        </div>
      </div>

      {/* 东八区时间 */}
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="sun-lab-hour">东八区时间</label>
          <div className="flex items-center gap-1.5">
            <span className="font-semibold tabular-nums">{formatSolarHour(sunLab.solarHour)}</span>
            <button
              type="button"
              onClick={() => setPlaying((p) => !p)}
              disabled={!isDay || !sunLab.enabled}
              className={`cursor-pointer rounded border px-1.5 py-0.5 text-[10px] transition disabled:opacity-40 ${buttonClass(playing)}`}
            >
              {playing ? '⏸ 暂停' : '▶ 播放'}
            </button>
          </div>
        </div>
        <input
          id="sun-lab-hour"
          type="range"
          min={5}
          max={21}
          step={0.05}
          value={sunLab.solarHour}
          onChange={(e) => {
            setPlaying(false);
            updateLab('solarHour', Number(e.target.value));
          }}
          className="w-full accent-amber-500"
        />
        <div className="grid grid-cols-4 gap-1">
          {TIME_PRESETS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setPlaying(false);
                updateLab('solarHour', item.value);
              }}
              className={`cursor-pointer rounded border py-0.5 text-[10px] transition ${buttonClass(Math.abs(sunLab.solarHour - item.value) < 0.1)}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* 季节：冬至 -> 春分 -> 冬至 */}
      <div className="mt-3 space-y-1.5">
        <div className="flex items-center justify-between">
          <label htmlFor="sun-lab-decl">季节（冬至 ↔ 春分）</label>
          <span className="font-semibold tabular-nums">{sunLab.declination.toFixed(1)}°</span>
        </div>
        <input
          id="sun-lab-decl"
          type="range"
          min={WINTER_SOLSTICE_DECLINATION}
          max={EQUINOX_DECLINATION}
          step={0.1}
          value={sunLab.declination}
          onChange={(e) => updateLab('declination', Number(e.target.value))}
          className="w-full accent-sky-500"
        />
        <div className="grid grid-cols-3 gap-1">
          {SEASON_PRESETS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => updateLab('declination', item.value)}
              className={`cursor-pointer rounded border py-0.5 text-[10px] transition ${buttonClass(Math.abs(sunLab.declination - item.value) < 0.5)}`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className={`mt-3 border-t pt-2 text-[10px] ${dividerClass} ${mutedTextClass}`}>
        固定参数: 南京 32.0°N · 朝南窗 · 屋顶/南墙已闭合
      </div>
    </aside>
  ) : null;

  return (
    <main className="h-screen overflow-hidden">
      <LoadedSceneBanner
        variant={variant}
        posts={posts}
        collections={collections}
        showScrollCue={false}
        hideHeroText
        sunLab={sunLab}
        topToolbar={toolbar}
        overlayPanel={overlayPanel}
      />
    </main>
  );
}
