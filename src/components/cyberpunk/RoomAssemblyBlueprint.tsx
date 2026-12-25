import type { HomepageSceneVariant } from './theme';

export interface RoomAssemblyBlueprintProps {
  variant?: HomepageSceneVariant;
  loaded?: number;
  total?: number;
  failed?: boolean;
}

/**
 * 首屏三维房间加载过渡层：
 * 使用干净的昼夜双主题建筑空间剪影与分片进度条替代近乎透明的空线框骨架，
 * 避免模型尚未就绪时出现“空白线框 / 像是没建模”的误导态。
 */
export function RoomAssemblyBlueprint({
  variant,
  loaded = 0,
  total = 8,
  failed = false,
}: RoomAssemblyBlueprintProps = {}) {
  const safeTotal = Math.max(total, 1);
  const ratio = Math.min(1, Math.max(0.12, loaded / safeTotal));
  const toneClass = variant === 'day'
    ? 'bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e6edf5] text-slate-700'
    : variant === 'night'
      ? 'bg-gradient-to-br from-[#050611] via-[#080d1d] to-[#0b1326] text-cyan-100'
      : 'bg-gradient-to-br from-[#f8fafc] via-[#f1f5f9] to-[#e6edf5] text-slate-700 dark:from-[#050611] dark:via-[#080d1d] dark:to-[#0b1326] dark:text-cyan-100';

  return (
    <div
      aria-hidden="true"
      data-room-loading-stage
      className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-500 ${toneClass}`}
    >
      {/* 柔和建筑体积光影剪影（无零散空线框与底环） */}
      <div className="absolute inset-0 opacity-90">
        <div
          className={`absolute right-[8%] top-[16%] h-[58vh] w-[54vw] max-w-[760px] rounded-2xl border backdrop-blur-sm ${
            variant === 'night'
              ? 'border-cyan-300/12 bg-gradient-to-br from-cyan-400/[0.06] via-slate-900/40 to-fuchsia-500/[0.04] shadow-[0_32px_90px_rgba(0,0,0,0.55)]'
              : variant === 'day'
                ? 'border-slate-900/[0.07] bg-gradient-to-br from-amber-100/40 via-white/65 to-sky-100/35 shadow-[0_24px_70px_rgba(15,23,42,0.07)]'
                : 'border-slate-900/[0.07] bg-gradient-to-br from-amber-100/40 via-white/65 to-sky-100/35 shadow-[0_24px_70px_rgba(15,23,42,0.07)] dark:border-cyan-300/12 dark:from-cyan-400/[0.06] dark:via-slate-900/40 dark:to-fuchsia-500/[0.04] dark:shadow-[0_32px_90px_rgba(0,0,0,0.55)]'
          }`}
        >
          {/* 模拟北窗光带与室内体块层次的静谧几何色块 */}
          <div className="grid h-full grid-cols-12 gap-4 p-6 md:p-8">
            <div className="col-span-7 flex flex-col justify-between">
              <div
                className={`h-28 rounded-lg border ${
                  variant === 'night'
                    ? 'border-cyan-300/15 bg-gradient-to-b from-cyan-400/10 to-transparent'
                    : variant === 'day'
                      ? 'border-amber-300/35 bg-gradient-to-b from-amber-100/55 to-white/40'
                      : 'border-amber-300/35 bg-gradient-to-b from-amber-100/55 to-white/40 dark:border-cyan-300/15 dark:from-cyan-400/10 dark:to-transparent'
                }`}
              />
              <div className="grid grid-cols-3 gap-3">
                <div className="h-20 rounded-md bg-slate-900/[0.05] dark:bg-white/[0.04]" />
                <div className="h-24 rounded-md bg-slate-900/[0.07] dark:bg-cyan-300/[0.06]" />
                <div className="h-16 self-end rounded-md bg-slate-900/[0.05] dark:bg-white/[0.04]" />
              </div>
            </div>
            <div className="col-span-5 flex flex-col justify-between">
              <div className="h-36 rounded-lg bg-slate-900/[0.05] dark:bg-white/[0.035]" />
              <div className="h-24 rounded-lg bg-slate-900/[0.06] dark:bg-white/[0.045]" />
            </div>
          </div>
        </div>
      </div>

      {/* 右下角克制的空间装载进度指示 */}
      {!failed ? (
        <div className="absolute bottom-20 right-6 flex w-52 flex-col gap-1.5 font-mono text-[10px] tracking-[0.18em] md:bottom-10 md:right-10">
          <div className="flex items-center justify-between opacity-75">
            <span>{variant === 'night' ? 'SYNCING ROOM' : 'PREPARING STUDIO'}</span>
            <span className="tabular-nums">{loaded > 0 ? `${loaded}/${safeTotal}` : 'INIT'}</span>
          </div>
          <div className="h-1 w-full overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-sky-600/75 transition-all duration-300 ease-out dark:bg-cyan-300/80"
              style={{ width: `${Math.round(ratio * 100)}%` }}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
