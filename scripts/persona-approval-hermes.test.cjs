const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

const worker = import('./persona-approval-hermes.mjs');
const origin = 'https://blog.example';
const version = '15cdcd70-c8d6-4db5-bdb0-ed0baea443ab';
const candidate = (id, patch = {}) => ({
  id, version: 1, decision: 'approve', publicSummary: '测试摘要', sourceRef: 'ref_fake',
  level: 'summary', result: 'pending', ...patch,
});

async function fixture(t, items) {
  const { runDaily, openJournal } = await worker;
  const dir = mkdtempSync(join(tmpdir(), 'approval-check-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'events.sqlite');
  const batch = { id: 'pre_1', title: '绝不发送的标题', status: 'submitted', candidateCount: items.length, pendingCount: 0 };
  const read = [], writes = [], notices = [], published = new Map();
  let owner;
  const blog = {
    close: () => {},
    async call(tool, args) {
      if (tool === 'list') return { items: [batch] };
      if (tool === 'decisions') {
        read.push(batch.id);
        assert.equal(batch.status, 'processing');
        return { ...batch, items };
      }
      assert.equal(tool, 'result');
      assert.equal(args.id, batch.id);
      owner ??= args.operationId;
      assert.equal(owner, args.operationId);
      if (args.action === 'claim') batch.status = 'processing';
      if (args.action === 'result') {
        const item = items.find(c => c.id === args.candidateId);
        assert.ok(item);
        assert.ok(!['published', 'skipped'].includes(item.result));
        item.result = args.result;
        item.publicVersion = args.publicVersion;
        item.failureCode = args.failureCode;
      }
      if (args.action === 'finish') {
        assert.ok(items.every(c => c.result !== 'pending'));
        batch.failureCode = items.find(c => c.result === 'failed')?.failureCode ?? null;
        batch.status = batch.failureCode ? 'failed' : 'completed';
      }
      return batch;
    },
  };
  const adapter = {
    async lookup({ dedupeKey }) { return published.get(dedupeKey) ?? null; },
    async review({ candidateId }) {
      return ['expired', 'withdrawn'].includes(candidateId) ? candidateId : 'approved';
    },
    async publish(request) {
      assert.ok(!published.has(request.dedupeKey));
      writes.push(request);
      published.set(request.dedupeKey, version);
      return version;
    },
    async verify({ publicVersion }) { return publicVersion === version; },
    async notify({ dedupeKey, text }) {
      assert.ok(!text.includes('测试摘要') && !text.includes('绝不发送的标题') && !text.includes('private:'));
      notices.push({ dedupeKey, text });
      return { delivered: true };
    },
  };
  const run = async (connect = () => blog) => {
    const journal = openJournal(file);
    try { await runDaily({ journal, adapter, origin, connect }); }
    finally { journal.close(); }
  };
  return { adapter, blog, batch, read, writes, notices, run, file };
}

test('待审与已撤回不读取决定；待审提醒跨重启去重，完成后静默', async t => {
  const items = [
    candidate('yes'), candidate('edited', { decision: 'edit_approve', publicSummary: '仅限修改稿', level: 'generalized' }),
    ...['reject', 'defer'].map(d => candidate(d, { decision: d, result: 'skipped' })),
    candidate('private', { result: 'skipped', level: 'none' }), candidate('expired'), candidate('withdrawn'),
  ];
  const s = await fixture(t, items);
  for (const status of ['draft', 'withdrawn', 'ready', 'ready']) {
    s.batch.status = status;
    await s.run();
  }
  assert.deepEqual(s.read, []);
  assert.equal(s.notices.length, 1);
  s.batch.status = 'submitted';
  await s.run();
  await s.run();
  assert.equal(s.batch.status, 'completed');
  assert.deepEqual(s.writes.map(r => r.candidateId), ['yes', 'edited']);
  assert.equal(s.writes[1].publicSummary, '仅限修改稿');
  assert.equal(s.notices.length, 2);
  assert.match(s.notices[1].text, /persona-approvals\?batch=pre_1/);
  assert.deepEqual(items.slice(-2).map(i => i.failureCode), ['expired', 'withdrawn']);
});

test('发布回读失败不报成功；部分失败只重试未确认项', async t => {
  const items = [candidate('one'), candidate('two')];
  const s = await fixture(t, items);
  s.adapter.verify = async ({ candidateId }) => candidateId !== 'two';
  await assert.rejects(s.run(), /batch_failed/);
  assert.deepEqual(items.map(c => c.result), ['published', 'failed']);
  assert.equal(s.batch.status, 'failed');
  await assert.rejects(s.run());
  assert.equal(s.notices.length, 1);
  assert.match(s.notices[0].text, /发布或回读失败/);
  s.adapter.verify = async () => true;
  await s.run();
  assert.equal(s.writes.length, 2);
  assert.equal(s.batch.status, 'completed');
  assert.equal(s.notices.length, 2);
});

test('MCP 中断和丢失回包不会重发已发布资料；外部调用不确定时先回查', async t => {
  const s = await fixture(t, [candidate('one')]);
  const unavailable = () => { throw new Error('private: credential'); };
  await assert.rejects(s.run(unavailable), /poll_failed/);
  await assert.rejects(s.run(unavailable), /poll_failed/);
  assert.equal(s.notices.length, 1);
  const publish = s.adapter.publish;
  s.adapter.publish = async request => { await publish(request); unavailable(); };
  await assert.rejects(s.run());
  const call = s.blog.call;
  s.blog.call = async (tool, args) => args.action === 'result' ? unavailable() : call(tool, args);
  await assert.rejects(s.run());
  assert.equal(s.batch.status, 'processing');
  s.blog.call = call;
  await s.run();
  assert.equal(s.batch.status, 'completed');
  assert.equal(s.writes.length, 1);
});

test('独占本地任务；通知失败后可重试，私有复核不可用时拒绝发布', async t => {
  const s = await fixture(t, [candidate('one')]);
  const { openJournal } = await worker;
  const other = openJournal(s.file);
  try { assert.throws(() => openJournal(s.file)); } finally { other.close(); }
  s.adapter.review = async () => { throw new Error('private: unavailable'); };
  await assert.rejects(s.run());
  assert.equal(s.writes.length, 0);
  assert.match(s.notices[0].text, /隐私复核失败/);
  s.adapter.review = async () => 'approved';
  const send = s.adapter.notify;
  s.adapter.notify = async () => ({ delivered: false });
  await assert.rejects(s.run());
  s.adapter.notify = send;
  await s.run();
  await s.run();
  assert.equal(s.writes.length, 1);
  assert.equal(s.notices.filter(m => m.text.includes('已完成')).length, 1);
});

test('离线盘点按版本关联，旧邮件决定不自动提交；孤儿/重复项阻止对账', async () => {
  const { reconcile } = await worker;
  const a = { id: 'a', version: 1 }, b = { ...a, version: 2 };
  const source = { candidates: [a, b], outbox: [a], approvals: [a] };
  assert.deepEqual(reconcile(source).pendingReview.map(c => c.version), [2]);
  assert.deepEqual(reconcile(source).manualReconciliation.map(c => c.version), [1]);
  assert.throws(() => reconcile({ ...source, candidates: [b] }));
  assert.throws(() => reconcile({ ...source, candidates: [a, a, b] }));
});

test('候选传输仅投影白名单字段，远端超时不丢待办，翻页发现提交', async t => {
  const s = await fixture(t, [candidate('one')]);
  let ack = null;
  s.adapter.pendingBatches = () => ack ? [] : [
    { id: 'x', sanitized: true, title: '候选', raw: 'private: 原文',
      candidates: [candidate('one', { raw: 'private: 源文', summary: '脱敏' })] },
  ];
  s.adapter.acknowledge = id => { ack = id; };
  let outage = true;
  const call = s.blog.call;
  s.blog.call = async (tool, args) => {
    if (tool === 'upsert') {
      assert.equal(JSON.stringify(args).includes('private:'), false);
      assert.equal(Object.hasOwn(args.candidates[0], 'decision'), false);
      if (outage) throw new Error('private: upload');
      return { id: 'x', status: 'ready', candidateCount: 1 };
    }
    if (tool === 'list' && !args.after) return { items: [], nextCursor: 'a' };
    return call(tool, args);
  };
  await assert.rejects(s.run());
  assert.equal(ack, null);
  assert.equal(s.batch.status, 'completed');
  outage = false;
  await s.run();
  assert.equal(ack, 'x');
  assert.equal(s.writes.length, 1);
});

test('专用 MCP 客户端在模拟传输上初始化并拒绝错误响应', async t => {
  const { connectBlog } = await worker;
  const token = 'W'.repeat(43);
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(String(url), origin + '/api/mcp/persona-approval');
    assert.equal(init.redirect, 'error');
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + token);
    if (init.method === 'GET') return new Response(null, { status: 405 });
    const rpc = JSON.parse(init.body);
    if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
    const send = result => Response.json({ id: rpc.id, jsonrpc: '2.0', result });
    if (rpc.method === 'initialize') return send({
      protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} },
      serverInfo: { name: 'hermes-fixture', version: '1' },
    });
    assert.equal(rpc.method, 'tools/call');
    calls.push(rpc.params.name);
    return send({ isError: calls.length === 2, content: [{ type: 'text', text: '{"items":[]}' }] });
  });
  const blog = await connectBlog(origin, token);
  try {
    assert.deepEqual(await blog.call('list', {}), { items: [] });
    await assert.rejects(blog.call('status', { id: 'none' }), /invalid_contract/);
    assert.deepEqual(calls, ['persona_batch_list', 'persona_batch_status']);
  } finally {
    await blog.close();
  }
});


test('无待办静默；连续服务故障只提醒一次，恢复后新故障重新提醒', async t => {
  const s = await fixture(t, []);
  s.blog.call = async () => ({ items: [] });
  const outage = () => { throw new Error('private: unavailable'); };
  await s.run();
  assert.equal(s.notices.length, 0);
  await assert.rejects(s.run(outage));
  await assert.rejects(s.run(outage));
  assert.equal(s.notices.length, 1);
  await s.run();
  await assert.rejects(s.run(outage));
  assert.equal(s.notices.length, 2);
  assert.notEqual(s.notices[0].dedupeKey, s.notices[1].dedupeKey);
});
