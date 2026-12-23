export const COUNTDOWN_SECONDS = 5;
const VISIBLE_DELAY_MS = 1000;

/** 每批文章只触发一次，手动点击和倒计时共用同一个入口。 */
export function createLoadMoreTimer(
  showSeconds: (seconds: number | null) => void,
  load: (trigger: 'click' | 'auto') => void,
) {
  const timers: ReturnType<typeof setTimeout>[] = [];
  let stopped = false;

  function reset() {
    timers.forEach(clearTimeout);
    timers.length = 0;
  }

  function dispose() {
    stopped = true;
    reset();
  }

  function trigger(source: 'click' | 'auto') {
    if (stopped) return;
    dispose();
    showSeconds(null);
    load(source);
  }

  function startCountdown() {
    showSeconds(COUNTDOWN_SECONDS);
    // 各秒与加载时刻都从动画起点计算，避免逐秒累积主线程延迟。
    for (let elapsed = 1; elapsed < COUNTDOWN_SECONDS; elapsed++) {
      timers.push(setTimeout(() => showSeconds(COUNTDOWN_SECONDS - elapsed), elapsed * 1000));
    }
    timers.push(setTimeout(() => trigger('auto'), COUNTDOWN_SECONDS * 1000));
  }

  function setVisible(visible: boolean) {
    if (stopped) return;
    if (!visible) {
      reset();
      showSeconds(null);
    } else if (!timers.length) {
      timers.push(setTimeout(startCountdown, VISIBLE_DELAY_MS));
    }
  }

  return { setVisible, dispose, click: () => trigger('click') };
}
