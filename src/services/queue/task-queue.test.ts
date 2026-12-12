import assert from 'node:assert/strict';
import test from 'node:test';
import { TaskQueue, type QueueTask } from './task-queue';

const task = (id: string, payload: number): QueueTask<string, number> =>
  ({ id, payload, priority: 1, addTime: payload, type: 'test' });

test('等待中合并，执行中串行补跑最新请求，其他文章可并发', { timeout: 3000 }, async t => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const other = Promise.withResolvers<void>();
  const done = Promise.withResolvers<void>();
  const seen: number[] = [];
  const queue = new TaskQueue<ReturnType<typeof task>>({ checkInterval: 1, concurrency: 2 }, {
    async process({ payload }) {
      seen.push(payload);
      if (payload === 1) {
        started.resolve();
        await release.promise;
      }
      if (payload === 4) other.resolve();
      if (payload === 3) done.resolve();
    },
  });
  t.after(() => { release.resolve(); queue.stop(); });
  queue.addLatest(task('a', 0));
  queue.addLatest(task('a', 1));
  await started.promise;
  queue.addLatest(task('a', 2));
  queue.addLatest(task('a', 3));
  queue.addLatest(task('b', 4));
  await other.promise;
  assert.deepEqual(seen, [1, 4]);
  release.resolve();
  await done.promise;
  assert.deepEqual(seen, [1, 4, 3]);
});

test('默认拒绝重复任务，重试期间的新请求仍会执行', { timeout: 3000 }, async t => {
  const done = Promise.withResolvers<void>();
  const seen: number[] = [];
  const queue = new TaskQueue<ReturnType<typeof task>>({ checkInterval: 1, retryDelay: 1 }, {
    async process({ payload }, attempt) {
      seen.push(payload);
      if (!attempt && payload === 1) throw new Error('模拟失败');
      if (payload === 2) done.resolve();
    },
    onRetry() { queue.addLatest(task('a', 2)); },
  });
  t.after(() => queue.stop());
  assert.ok(queue.add(task('a', 1)));
  assert.equal(queue.add(task('a', 2)), false);
  await done.promise;
  assert.deepEqual(seen, [1, 1, 2]);
});
