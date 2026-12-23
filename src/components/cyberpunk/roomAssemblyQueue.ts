/**
 * 第一件独占首包，后续最多两个分片在途；按配置顺序交付，但不等整批。
 * 单件失败不撤销已经搭好的屋子，调用方可只重试失败项。
 */
export async function assembleInOrder<T, R>(
  parts: readonly T[],
  load: (part: T) => Promise<R>,
  receive: (part: T, value: R) => void,
  fail: (part: T, reason: unknown) => void,
  signal: AbortSignal,
) {
  type Outcome = { ok: true; value: R } | { ok: false; error: unknown };
  const pending = new Map<number, Promise<Outcome>>();
  function start(i: number) {
    if (i >= parts.length || pending.has(i) || signal.aborted) return;
    pending.set(i, Promise.resolve().then(() => load(parts[i])).then(
      value => ({ ok: true as const, value }),
      error => ({ ok: false as const, error }),
    ));
  }
  for (let i = 0; i < parts.length && !signal.aborted; i++) {
    start(i);
    if (i > 0) start(i + 1);
    const result = await pending.get(i)!;
    pending.delete(i);
    if (signal.aborted) return;
    if (result.ok) receive(parts[i], result.value);
    else fail(parts[i], result.error);
  }
}
