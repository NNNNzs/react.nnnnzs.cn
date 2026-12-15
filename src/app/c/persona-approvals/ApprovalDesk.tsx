'use client';

import { useEffect, useRef, useState } from 'react';
import { Button, Empty, Modal, Spin } from 'antd';
import { ArrowLeftOutlined, RightOutlined, SafetyOutlined } from '@ant-design/icons';
import { AdminPageHeader } from '@/components/admin/AdminPageHeader';
import styles from './approval.module.css';

const batchLabels = {
  draft: '收集中', ready: '待审批', submitted: '已提交', processing: '处理中',
  completed: '已完成', failed: '处理失败', withdrawn: '已撤回',
};
const levels = { none: '不公开', generalized: '仅一般化概括', summary: '公开一般摘要' };
const decisions = { approve: '通过', edit_approve: '修改后通过', reject: '拒绝', defer: '暂缓' };
const results = { published: '已发布', failed: '发布失败', skipped: '未发布' };
const failures = {
  review_failed: '隐私复核失败', publish_failed: '发布失败',
  expired: '已过期', withdrawn: '已撤回', other: '其他处理错误',
};
type Level = keyof typeof levels;
type Decision = keyof typeof decisions;
type Batch = {
  id: string; title: string; status: keyof typeof batchLabels;
  revision: number; createdAt: string; updatedAt: string;
  submittedAt: string | null; failureCode: keyof typeof failures | null;
  candidateCount: number; decidedCount: number; pendingCount: number;
};
type Candidate = {
  id: string; version: number; summary: string; score: number; risk: string; suggestedLevel: Level;
  sourceType: string; sourceDate: string; sourceRef: string;
  decidedAt: string | null; resultAt: string | null;
  decision: Decision | null; level: Level | null; publicSummary: string | null;
  result: keyof typeof results | null; publicVersion: string | null; failureCode: keyof typeof failures | null;
};
type Detail = Batch & { items: Candidate[] };
type DecisionInput = {
  action: 'decide'; candidateId: string; decision: Decision;
  level: Level; publicSummary?: string;
};
type Action = DecisionInput | { action: 'submit' | 'withdraw' };

const endpoint = '/api/persona-approvals';
const date = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium', timeStyle: 'short' });

async function request<T>(batchId?: string, body?: Action & { revision: number }, signal?: AbortSignal, after?: string) {
  // 不拼接任意路径，也不自动跟随重定向转发审批内容。
  if (batchId && !/^[\w-]{1,80}$/.test(batchId)) throw new Error('批次编号格式不正确');
  const url = batchId ? endpoint + '/' + encodeURIComponent(batchId) : endpoint;
  const response = await fetch(after ? url + '?after=' + encodeURIComponent(after) : url, {
    method: body ? 'PATCH' : 'GET',
    credentials: 'same-origin', cache: 'no-store', redirect: 'error',
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined, signal,
  });
  if (!response.ok) throw new Error(String(response.status));
  const payload: { status: boolean; data: T } = await response.json();
  if (!payload.status || !payload.data) throw new Error('invalid');
  return payload.data;
}

function failureMessage(error: unknown) {
  switch (error instanceof Error && error.message) {
    case '批次编号格式不正确': return '批次编号格式不正确，请返回列表核对。';
    case '401': case '403': return '登录已失效或权限不足，请重新登录。';
    case '404': return '找不到此批次，请返回列表核对。';
    case '409': return '批次已更新，本次操作没有覆盖其他决定。请刷新后重新核对。';
    case '400': case '422': return '未保存。请检查公开级别和摘要，勿包含隐私或凭据。';
    case '429': return '操作过于频繁，请稍后再试。';
    default: return '无法确认服务器状态。请刷新核对后再操作。';
  }
}

function Status({ batch }: { batch: Batch }) {
  return <span className={styles.status} data-state={batch.status}>{batchLabels[batch.status]}</span>;
}

function BatchList({ batches, open }: { batches: Batch[]; open: (id: string) => void }) {
  if (!batches.length) return <Empty description="暂无审批批次" />;
  return (
    <div className={styles.list}>
      {batches.map(batch => (
        <button key={batch.id} className={styles.batch} type="button" onClick={() => open(batch.id)}>
          <span className={styles.row}>
            <strong>{batch.title}</strong>
            <Status batch={batch} />
          </span>
          <span className={styles.meta}>{date.format(new Date(batch.createdAt))} · {batch.id}</span>
          <span className={styles.row}>
            <span>共 {batch.candidateCount} 条 · 已处理 {batch.decidedCount} · <b>待办 {batch.pendingCount}</b></span>
            <RightOutlined />
          </span>
          <progress max={Math.max(1, batch.candidateCount)} value={batch.decidedCount} aria-label="审批进度" />
        </button>
      ))}
    </div>
  );
}

function CandidateForm({ item, index, editable, busy, dirty, save, onDirty, cancel }: {
  item: Candidate; index: number; editable: boolean; busy: boolean; dirty: boolean;
  save: (input: DecisionInput) => void; onDirty: () => void; cancel: () => void;
}) {
  const [choice, setChoice] = useState(item.decision);
  const [level, setLevel] = useState<Level>(item.level ?? item.suggestedLevel);
  const [text, setText] = useState(item.publicSummary ?? item.summary);
  const approving = choice === 'approve' || choice === 'edit_approve';
  const editing = choice === 'edit_approve';
  const valid = choice && (!approving || level !== 'none') &&
    (!editing || (text.trim() && text.trim() !== item.summary.trim()));
  return (
    <article className={styles.item} aria-label={`候选 ${index + 1}`}>
      <div className={styles.row}>
        <span className={styles.meta}>候选 {index + 1} · v{item.version} · 参考分 {item.score}</span>
        <b>{dirty ? '未保存' : item.decision ? decisions[item.decision] : '待审'}</b>
      </div>
      <p className={styles.summary}>{item.summary}</p>
      <div className={styles.risk}>风险说明：{item.risk}</div>
      <div className={styles.meta}>建议：{levels[item.suggestedLevel]}</div>
      <div className={styles.meta}>来源：{item.sourceType} · {item.sourceDate} · {item.sourceRef}</div>
      {item.decidedAt && <div className={styles.meta}>决定时间：{date.format(new Date(item.decidedAt))}</div>}
      {editable ? (
        <fieldset className={styles.actions} disabled={busy}>
          <legend>本条决定</legend>
          <div className={styles.choices}>
            {(Object.keys(decisions) as Decision[]).map(key => (
              <button key={key} type="button" aria-pressed={choice === key}
                onClick={() => { setChoice(key); onDirty(); }}>
                {decisions[key]}
              </button>
            ))}
          </div>
          {approving ? (
            <>
              <label>公开级别
                <select value={level} onChange={e => { setLevel(e.target.value as Level); onDirty(); }}>
                  <option value="none" disabled>请选择公开级别</option>
                  <option value="generalized">仅一般化概括</option>
                  <option value="summary">公开一般摘要</option>
                </select>
              </label>
              {editing && (
                <label>拟公开摘要
                  <textarea rows={4} value={text} maxLength={360}
                    onChange={e => { setText(e.target.value); onDirty(); }} />
                  <small>{text.length}/360 · 修改后再保存，不要填写凭据、原文或未经许可的项目名。</small>
                </label>
              )}
            </>
          ) : choice && <div className={styles.meta}>公开级别：不公开</div>}
          <Button color="primary" variant="solid" block disabled={!valid || !dirty || busy}
            onClick={() => choice && save({
              action: 'decide', candidateId: item.id, decision: choice,
              level: approving ? level : 'none',
              ...(editing ? { publicSummary: text.trim() } : {}),
            })}>
            {dirty ? '保存决定' : item.decision ? '已保存，可回改' : '请选择决定'}
          </Button>
          {dirty && <Button type="text" disabled={busy} onClick={() => {
            setChoice(item.decision);
            setLevel(item.level ?? item.suggestedLevel);
            setText(item.publicSummary ?? item.summary);
            cancel();
          }}>放弃修改</Button>}
        </fieldset>
      ) : (
        <div className={styles.outcome}>
          {item.decision && <span>公开级别：{levels[item.level ?? 'none']}</span>}
          {item.publicSummary && <p>拟公开摘要：{item.publicSummary}</p>}
          {item.result && <strong>{results[item.result]}</strong>}
          {item.resultAt && <div className={styles.meta}>处理时间：{date.format(new Date(item.resultAt))}</div>}
          {item.publicVersion && <span>公开版本：{item.publicVersion}</span>}
          {item.failureCode && <span>失败原因：{failures[item.failureCode]}</span>}
        </div>
      )}
    </article>
  );
}

export default function ApprovalDesk({ initialBatch }: { initialBatch?: string }) {
  const [id, setId] = useState(initialBatch || '');
  const [batches, setBatches] = useState<Batch[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState<string | null>(null);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'submit' | 'withdraw' | null>(null);
  const [reload, setReload] = useState(0);
  const inFlight = useRef(false);
  const editable = detail?.status === 'ready';
  const canWithdraw = detail?.status === 'submitted';

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        if (id) {
          const value = await request<Detail>(id, undefined, signal);
          if (!signal.aborted) setDetail(value);
        } else {
          const list = await request<Batch[]>('', undefined, signal);
          if (!signal.aborted) {
            setBatches(list);
            setHasMore(list.length === 100);
          }
        }
      } catch (e) {
        if (!signal.aborted) setError(failureMessage(e));
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [id, reload]);

  useEffect(() => {
    if (!dirty) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function open(next: string) {
    if (inFlight.current || (dirty && !window.confirm('本条决定还未保存，放弃更改？'))) return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set('batch', next);
    else url.searchParams.delete('batch');
    window.history.replaceState(null, '', url);
    setId(next);
    setDetail(null);
    setDirty(null);
    setError('');
    setFeedback('');
    setLoading(true);
    setReload(r => r + 1);
  }

  async function loadMore() {
    if (inFlight.current || !batches.length) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const page = await request<Batch[]>('', undefined, undefined, batches[batches.length - 1].id);
      setBatches(current => [...current, ...page]);
      setHasMore(page.length === 100);
    } catch (e) {
      setError(failureMessage(e));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  async function save(input: Action) {
    if (!detail || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setFeedback('');
    setError('');
    try {
      const updated = await request<Detail>(id, { ...input, revision: detail.revision });
      setDetail(updated);
      setDirty(null);
      setFeedback(input.action === 'decide' ? '决定已保存，尚未提交。' :
        input.action === 'submit' ? '已提交，等待 Hermes 处理。' : '批次已撤回。');
    } catch (e) {
      if (e instanceof Error && ['401', '403'].includes(e.message)) {
        setDetail(null);
        setDirty(null);
      }
      setError(failureMessage(e));
    } finally {
      setConfirm(null);
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <div className={styles.desk}>
      <div className={styles.header}>
        <AdminPageHeader title="数字人审批" icon={<SafetyOutlined />} />
        <div className={styles.tools}>
          {id && <Button size="small" icon={<ArrowLeftOutlined />} disabled={saving} onClick={() => open('')}>批次</Button>}
          <Button size="small" aria-label="刷新" disabled={saving || loading} onClick={() => open(id)}>刷新</Button>
        </div>
      </div>
      {error && <div className={styles.error} role="alert">{error}</div>}
      {feedback && <div className={styles.success} role="status">{feedback}</div>}
      <div key={id} className={styles.scroll} aria-busy={loading || saving}>
        {loading ? <Spin /> : !id ? (
          <>
            {!error && <BatchList batches={batches} open={open} />}
            {!error && hasMore && <Button block loading={saving} onClick={loadMore}>加载更多批次</Button>}
          </>
        ) : detail && (
          <>
            <section className={styles.overview}>
              <div className={styles.row}><strong>{detail.title}</strong><Status batch={detail} /></div>
              <div className={styles.meta}>{detail.id} · {date.format(new Date(detail.createdAt))}</div>
              {detail.submittedAt && <div className={styles.meta}>提交时间：{date.format(new Date(detail.submittedAt))}</div>}
              {detail.failureCode && <div className={styles.error}>处理失败：{failures[detail.failureCode]}</div>}
              <p>批准不等于已发布。提交后由 Hermes 复核并处理，评分仅供参考。</p>
              {dirty && <p>请先保存当前决定，再处理下一条。</p>}
            </section>
            {detail.items.map((item, index) => (
              <CandidateForm key={item.id + ':' + detail.revision} item={item} index={index}
                editable={editable} dirty={dirty === item.id}
                busy={saving || (dirty !== null && dirty !== item.id)}
                onDirty={() => { setDirty(item.id); setFeedback(''); setError(''); }}
                cancel={() => { setDirty(null); setError(''); }}
                save={save} />
            ))}
          </>
        )}
      </div>
      {detail && (
        <footer className={styles.footer}>
          <span>已处理 {detail.decidedCount}/{detail.candidateCount} · 待办 {detail.pendingCount}</span>
          {editable && (
            <Button color="primary" variant="solid" disabled={!!dirty || saving || !!detail.pendingCount || !detail.candidateCount}
              onClick={() => setConfirm('submit')}>提交本批</Button>
          )}
          {canWithdraw && <Button color="danger" variant="outlined" disabled={saving}
            onClick={() => setConfirm('withdraw')}>撤回本批</Button>}
        </footer>
      )}
      <Modal title={confirm === 'submit' ? '确认提交本批？' : '确认撤回本批？'} open={!!confirm}
        onCancel={() => !saving && setConfirm(null)}
        onOk={() => confirm && save({ action: confirm })} confirmLoading={saving}
        okText={confirm === 'submit' ? '确认提交' : '确认撤回'} cancelText="取消" centered>
        <p>{confirm === 'submit' ? '提交后将锁定本批决定，交由 Hermes 复核。拒绝或暂缓的条目不会公开。'
          : '仅可在 Hermes 开始处理前撤回，撤回将留下审计记录。'}</p>
      </Modal>
    </div>
  );
}
