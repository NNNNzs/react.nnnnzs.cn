import assert from 'node:assert/strict';
import test from 'node:test';
import { LEASE_MS, LostIndexLease, runWithIndexLease } from './index-lease';

test('超过一个原始租期仍由同一 worker 执行，结束后不再续租', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  let renewals = 0;
  const staged = Promise.withResolvers<number>();
  const running = runWithIndexLease(async () => { renewals++; return true; }, () => staged.promise);
  for (let i = 0; i < 7; i++) {
    t.mock.timers.tick(60_000);
    await Promise.resolve();
  }
  assert.equal(renewals, 7);
  staged.resolve(105);
  assert.equal(await running, 105);
  t.mock.timers.tick(LEASE_MS);
  assert.equal(renewals, 7);
});

test('失去租约时取消当前批次并停止等待，不得发布迟到结果', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  let cancelled = false;
  const running = runWithIndexLease(async () => false, signal => {
    signal.addEventListener('abort', () => { cancelled = true; });
    return new Promise<never>(() => {});
  });
  t.mock.timers.tick(60_000);
  await assert.rejects(running, LostIndexLease);
  assert.equal(cancelled, true);
});

test('续租卡住时不重入，超过原租期释放 worker', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  let attempts = 0;
  const running = runWithIndexLease(() => {
    attempts++;
    return new Promise<boolean>(() => {});
  }, () => new Promise<never>(() => {}));
  t.mock.timers.tick(LEASE_MS);
  await assert.rejects(running, LostIndexLease);
  assert.equal(attempts, 1);
});

test('持续续租也不能超出单次处理时限', async t => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'] });
  const running = runWithIndexLease(async () => true, () => new Promise<never>(() => {}));
  for (let i = 0; i < 30; i++) {
    t.mock.timers.tick(60_000);
    await Promise.resolve();
  }
  await assert.rejects(running, /任务超时/);
});
