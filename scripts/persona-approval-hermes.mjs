/**
 * Run on the Hermes host only. Not imported by Next.js.
 * See docs/designs/persona-approval-hermes.md for the adapter contract.
 */
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';

const opaque = /^[A-Za-z0-9_-]{1,80}$/;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const key = (...parts) => createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const assert = (ok) => { if (!ok) throw new Error('invalid_contract'); };

function originOf(origin) {
  const url = new URL(origin);
  assert(url.protocol === 'https:' && url.origin === origin);
  return url.origin;
}

// Single host, one worker at a time. A separate lock DB is released on crash;
// it must not roll back the durable receipt/notification journal.
export function openJournal(path) {
  assert(isAbsolute(path));
  const lock = new DatabaseSync(path + '.lock');
  try {
    lock.exec('BEGIN IMMEDIATE');
    const db = new DatabaseSync(path);
    db.exec('PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS ledger (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
    const get = db.prepare('SELECT v FROM ledger WHERE k=?');
    const put = db.prepare('INSERT OR IGNORE INTO ledger VALUES(?, ?)');
    const set = db.prepare('INSERT OR REPLACE INTO ledger VALUES(?, ?)');
    return {
      set: (k, v) => set.run(k, v),
      get: k => get.get(k)?.v,
      put: (k, v) => put.run(k, v),
      close() { db.close(); lock.close(); },
    };
  } catch (e) {
    lock.close();
    throw e;
  }
}

export async function connectBlog(origin, token) {
  assert(typeof token === 'string' && /^[A-Za-z0-9_-]{43,160}$/.test(token));
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StreamableHTTPClientTransport } = await import('@modelcontextprotocol/sdk/client/streamableHttp.js');
  const transport = new StreamableHTTPClientTransport(new URL('/api/mcp/persona-approval', originOf(origin)), {
    requestInit: { headers: { Authorization: 'Bearer ' + token }, redirect: 'error' },
  });
  const client = new Client({ name: 'hermes-persona-approvals', version: '1.0.0' });
  await client.connect(transport);
  return {
    async call(action, args) {
      const response = await client.callTool({ name: 'persona_batch_' + action, arguments: args });
      assert(!response.isError);
      const payload = response.structuredContent ?? JSON.parse(response.content[0].text);
      assert(payload && typeof payload === 'object');
      return payload;
    },
    close: () => client.close(),
  };
}

// Reconcile a PRIVATE, normalized export. Never infer a web decision from email.
// Require explicit classification of every candidate, including those not mailed.
export function reconcile({ candidates, outbox, approvals }) {
  const index = new Map();
  const ref = row => {
    assert(typeof row.id === 'string' && opaque.test(row.id) && Number.isSafeInteger(row.version) && row.version > 0);
    return row.id + ':' + row.version;
  };
  for (const c of candidates) {
    const k = ref(c);
    assert(!index.has(k));
    index.set(k, { id: c.id, version: c.version, mailed: false, recorded: false });
  }
  for (const [rows, field] of [[outbox, 'mailed'], [approvals, 'recorded']]) {
    for (const row of rows) {
      const item = index.get(ref(row));
      assert(item && !item[field]);
      item[field] = true;
    }
  }
  return {
    pendingReview: [...index.values()].filter(v => !v.recorded),
    manualReconciliation: [...index.values()].filter(v => v.recorded),
  };
}

function checkBatch(b) {
  assert(typeof b?.id === 'string' && opaque.test(b.id) && Number.isSafeInteger(b.candidateCount) &&
    b.candidateCount >= 0 && Number.isSafeInteger(b.pendingCount) && b.pendingCount >= 0 &&
    b.pendingCount <= b.candidateCount);
}

// An outage has no batch ID. Rearm only after a successful scan/upload.
const incident = (origin, stage) => key('incident', origin, stage);
function recover(journal, origin, stage) {
  const k = incident(origin, stage);
  if (journal.get(k)) journal.set(k, '');
}

async function sendNotice(journal, adapter, origin, b, event) {
  // Neither free-form titles, summaries nor error bodies are sent to WeChat.
  const id = b?.id;
  if (!id && !journal.get(incident(origin, event))) journal.set(incident(origin, event), randomUUID());
  const dedupeKey = key('notice', origin, id ?? journal.get(incident(origin, event)), event);
  if (journal.get(dedupeKey)) return;
  const url = origin + '/c/persona-approvals' + (id ? '?batch=' + encodeURIComponent(id) : '');
  const description = id ? '批次 ' + id + ' · ' + b.candidateCount + ' 条 · 待审 ' + b.pendingCount + ' · ' : '';
  const text = '数字人审批 · ' + description + event + '\n' + url;
  assert((await adapter.notify({ dedupeKey, text }))?.delivered === true);
  journal.put(dedupeKey, 'sent');
}

// The adapter is trusted local Hermes code. It must re-read the source, bind
// the submitted version/level and enforce the existing project-name allowlist.
async function processItem(item, batch, adapter, journal, origin) {
  const { id, version, level, publicSummary, sourceRef, decision } = item;
  assert(typeof id === 'string' && opaque.test(id) && Number.isSafeInteger(version) && version > 0);
  if (item.result === 'published' || item.result === 'skipped') return;
  if (['reject', 'defer'].includes(decision) || level === 'none') return;
  assert(['approve', 'edit_approve'].includes(decision) && ['generalized', 'summary'].includes(level));
  assert(typeof publicSummary === 'string' && publicSummary.trim() && typeof sourceRef === 'string' &&
    /^[A-Za-z0-9_-]{8,128}$/.test(sourceRef));
  const dedupeKey = key('publication', origin, batch.id, id, version);
  const request = Object.freeze({ batchId: batch.id, candidateId: id, version, level, publicSummary, sourceRef, dedupeKey });
  let stage = 'publish_failed';
  try {
    let publicVersion = journal.get(dedupeKey);
    if (!publicVersion) {
      // Never retry an uncertain publication blindly: recover by key first.
      const previous = await adapter.lookup(request);
      if (previous === null) {
        stage = 'review_failed';
        const verdict = await adapter.review(request);
        if (verdict === 'expired' || verdict === 'withdrawn') return { result: 'skipped', failureCode: verdict };
        assert(verdict === 'approved');
        stage = 'publish_failed';
        publicVersion = await adapter.publish(request);
      } else publicVersion = previous;
      assert(typeof publicVersion === 'string' && uuid.test(publicVersion));
      journal.put(dedupeKey, publicVersion);
    }
    assert(await adapter.verify({ ...request, publicVersion }) === true);
    return { result: 'published', publicVersion };
  } catch {
    return { result: 'failed', failureCode: stage };
  }
}

// The host-owned outbox keeps the same ID and candidate versions until ACK.
// Only copy explicitly allowed fields, never forward a local source object.
async function drainOutbox(blog, adapter) {
  if (!adapter.pendingBatches) return;
  assert(typeof adapter.acknowledge === 'function');
  for await (const envelope of adapter.pendingBatches()) {
    const { id, title, candidates } = envelope;
    assert(envelope.sanitized === true && typeof id === 'string' && opaque.test(id));
    const payload = candidates.map(({ id, version, summary, score, risk, suggestedLevel,
      sourceRef, sourceType, sourceDate, generatedBy }) => ({
      id, version, summary, score, risk, suggestedLevel, sourceRef, sourceType, sourceDate, generatedBy,
    }));
    const result = await blog.call('upsert', { id, title, ready: true, candidates: payload });
    assert(result.id === id && result.status !== 'draft' && result.candidateCount === payload.length);
    await adapter.acknowledge(id);
  }
}

async function processBatch(b, blog, adapter, journal, origin) {
  const claim = key('claim', origin, b.id);
  if (b.status === 'ready') return sendNotice(journal, adapter, origin, b, '待审');
  if (b.status === 'completed' && journal.get(claim)) {
    return sendNotice(journal, adapter, origin, b, '已完成，请查看逐条结果');
  }
  if (!['submitted', 'processing', 'failed'].includes(b.status)) return;
  if (b.status === 'submitted') journal.put(claim, randomUUID());
  const operationId = journal.get(claim);
  assert(operationId); // no automatic takeover from another host
  const report = (action, extra) => blog.call('result', { id: b.id, operationId, action, ...extra });
  const claimed = await report('claim');
  assert(claimed.id === b.id && claimed.status === 'processing');
  const batch = await blog.call('decisions', { id: b.id });
  assert(batch.id === b.id && batch.status === 'processing' && batch.items.length === b.candidateCount);
  for (const item of batch.items) {
    const result = await processItem(item, batch, adapter, journal, origin);
    if (result) await report('result', { candidateId: item.id, ...result });
  }
  const end = await report('finish');
  checkBatch(end);
  assert(end.id === b.id && ['failed', 'completed'].includes(end.status));
  const stage = end.failureCode === 'review_failed' ? '隐私复核'
    : end.failureCode === 'publish_failed' ? '发布或回读' : '批次处理';
  await sendNotice(journal, adapter, origin, end, end.status === 'failed'
    ? stage + '失败，请查看逐条结果' : '已完成，请查看逐条结果');
  if (end.status === 'failed') throw new Error('processing_failed');
}

export async function runDaily({ journal, adapter, origin, connect }) {
  originOf(origin);
  const uploadError = '候选上传或确认失败，保留待办';
  const scanError = '每日检查中断，请检查审批服务和本地配置';
  let blog;
  let failures = 0;
  try {
    blog = await connect();
    try {
      await drainOutbox(blog, adapter);
      recover(journal, origin, uploadError);
    } catch {
      failures++;
      await sendNotice(journal, adapter, origin, null, uploadError);
    }
    // Stateless scan by stable IDs; always revisit the first page next day.
    // Durable per-batch receipts, not a global high-water mark, drive retries.
    const seen = new Set();
    let after;
    do {
      const page = await blog.call('list', { ...(after ? { after } : {}), limit: 25 });
      assert(Array.isArray(page.items));
      for (const b of page.items) {
        checkBatch(b);
        try {
          await processBatch(b, blog, adapter, journal, origin);
        } catch (e) {
          failures++;
          if (e?.message !== 'processing_failed') {
            await sendNotice(journal, adapter, origin, b, '批次处理或回写中断，待重试');
          }
        }
      }
      const next = page.nextCursor;
      assert(!next || (typeof next === 'string' && opaque.test(next) && !seen.has(next)));
      if (next) seen.add(next);
      after = next;
    } while (after);
    recover(journal, origin, scanError);
  } catch {
    await sendNotice(journal, adapter, origin, null, scanError);
    throw new Error('poll_failed');
  } finally {
    await blog?.close();
  }
  if (failures) throw new Error('batch_failed');
}

async function main() {
  process.umask(0o077);
  const env = process.env;
  const adapterPath = env.HERMES_PERSONA_ADAPTER;
  assert(isAbsolute(adapterPath));
  const adapter = await import(pathToFileURL(adapterPath).href);
  const mode = process.argv[2];
  if (mode === 'inventory') {
    const data = reconcile(await adapter.inventory());
    console.log(JSON.stringify({ pendingReview: data.pendingReview.length, manual: data.manualReconciliation.length }));
    return;
  }
  assert(mode === 'daily' && env.HERMES_PERSONA_ENABLED === '1');
  const journal = openJournal(env.HERMES_PERSONA_JOURNAL);
  try {
    const origin = env.HERMES_PERSONA_ORIGIN;
    await runDaily({ journal, adapter, origin, connect: () => connectBlog(origin, env.PERSONA_APPROVAL_HERMES_TOKEN) });
  } finally {
    journal.close();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch(() => {
    console.error('Hermes 数字人审批检查未完成。请检查本机配置、批次状态与受限服务。');
    process.exitCode = 1;
  });
}

