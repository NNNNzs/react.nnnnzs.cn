import assert from 'node:assert/strict';
import test from 'node:test';
import { agentToolPolicy } from './tool-policy';

test('默认拒绝未知工具、跨场景草稿与未确认写操作', () => {
  for (const name of ['get_current_draft', 'emit_topic_patch', 'delete_article', 'toString']) {
    assert.throws(() => agentToolPolicy('chat', name), /未授权/);
  }
  assert.equal(agentToolPolicy('create', 'emit_draft_patch').confirmation, 'before-save');
  assert.equal(agentToolPolicy('topic', 'emit_topic_patch').retry, 'never');
  assert.equal(agentToolPolicy('chat', 'web_search').effect, 'external');
});
