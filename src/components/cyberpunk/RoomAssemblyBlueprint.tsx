/** HTML 里就有地面投影，无需等 Three.js、WebGL 或网络模型。 */
export function RoomAssemblyBlueprint() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden text-sky-600/30 dark:text-cyan-300/35">
      <svg viewBox="0 0 640 320" preserveAspectRatio="xMidYMid meet" className="absolute inset-x-0 bottom-[3%] h-[48%] w-full" fill="none" stroke="currentColor">
        <path d="M78 172 318 52 562 172 320 292Z" strokeWidth="2" />
        {[1, 2, 3, 4, 5].map(i => <g key={i} opacity=".52">
          <path d={`M${78 + 40 * i} ${172 - 20 * i} l242 120 M${78 + 40 * i} ${172 + 20 * i} l240 -120`} />
        </g>)}
        <g strokeDasharray="4 6" opacity=".6"><path d="M78 172v-69l240-120v69m0-69 244 120v69" /></g>
        <ellipse cx="320" cy="168" rx="84" ry="36" strokeDasharray="110 5 8 5" />
        <ellipse cx="320" cy="168" rx="72" ry="30" opacity=".55" />
      </svg>
    </div>
  );
}
