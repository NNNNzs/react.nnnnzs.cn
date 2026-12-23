import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { createLoadMoreTimer } from './home-load-more';

function setup(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ticks: Array<number | null> = [];
  const loads: string[] = [];
  const timer = createLoadMoreTimer((value) => ticks.push(value), (source) => loads.push(source));
  return { timer, ticks, loads, advance: (ms: number) => t.mock.timers.tick(ms) };
}

test('连续可见 1 秒后显示 5 秒倒计时，到期仅自动加载一次', (t) => {
  const { timer, ticks, loads, advance } = setup(t);
  timer.setVisible(true);
  advance(999);
  assert.deepEqual(ticks, []);
  timer.setVisible(true);
  advance(1);
  for (let i = 0; i < 4; i++) advance(1000);
  advance(999);
  assert.deepEqual(ticks, [5, 4, 3, 2, 1]);
  assert.deepEqual(loads, []);
  advance(1);
  timer.click();
  timer.setVisible(true);
  advance(6000);
  assert.deepEqual(loads, ['auto']);
  assert.equal(ticks.at(-1), null);
});

test('短暂经过、倒计时中离开或切到后台均重置计时', (t) => {
  const { timer, ticks, loads, advance } = setup(t);
  timer.setVisible(true);
  advance(800);
  timer.setVisible(false);
  advance(5000);
  assert.ok(ticks.every((seconds) => seconds === null));
  timer.setVisible(true);
  advance(1000);
  advance(1000);
  assert.equal(ticks.at(-1), 4);
  timer.setVisible(false);
  advance(6000);
  assert.equal(ticks.at(-1), null);
  timer.setVisible(true);
  advance(999);
  assert.equal(ticks.at(-1), null);
  advance(1);
  assert.equal(ticks.at(-1), 5);
  assert.deepEqual(loads, []);
});

test('等待和倒计时期间均可立即点击，连点与到期不会重复加载', (t) => {
  const { timer, ticks, loads, advance } = setup(t);
  timer.setVisible(true);
  advance(500);
  timer.click();
  timer.click();
  assert.deepEqual(loads, ['click']);

  const next = createLoadMoreTimer((value) => ticks.push(value), (source) => loads.push(source));
  next.setVisible(true);
  for (let i = 0; i < 5; i++) advance(1000);
  advance(999);
  next.click();
  next.click();
  advance(1);
  assert.deepEqual(loads, ['click', 'click']);
  assert.equal(ticks.at(-1), null);
});

test('卸载时取消未完成的计时', (t) => {
  const { timer, ticks, loads, advance } = setup(t);
  timer.setVisible(true);
  advance(1000);
  timer.dispose();
  timer.setVisible(true);
  timer.click();
  advance(6000);
  assert.deepEqual(ticks, [5]);
  assert.deepEqual(loads, []);
});
