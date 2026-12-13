export type AgentScene = 'chat' | 'create' | 'topic';

type ToolPolicy = {
  effect: 'read' | 'external' | 'proposal' | 'write' | 'destructive';
  scenes: readonly AgentScene[];
  confirmation: 'none' | 'before-save' | 'before-call';
  timeoutMs: number;
  retry: 'safe' | 'never';
};

const all = ['chat', 'create', 'topic'] as const;
const read = (scenes: readonly AgentScene[]): ToolPolicy => ({
  effect: 'read', scenes, confirmation: 'none', timeoutMs: 15_000, retry: 'safe',
});
const external = (scenes: readonly AgentScene[]): ToolPolicy => ({
  effect: 'external', scenes, confirmation: 'none', timeoutMs: 30_000, retry: 'never',
});
const proposal = (scene: AgentScene): ToolPolicy => ({
  effect: 'proposal', scenes: [scene], confirmation: 'before-save', timeoutMs: 10_000, retry: 'never',
});

const policies = new Map<string, ToolPolicy>([
  ['search_articles', external(['chat'])],
  ['search_posts', read(all)],
  ['get_post_content', read(['create', 'topic'])],
  ['search_public_profile', external(['chat'])],
  ['search_collection', read(['chat'])],
  ['github_search', external(['chat'])],
  ['web_search', external(all)],
  ['read_source_url', external(['topic'])],
  ['list_prompts', read(all)],
  ['load_prompt_template', read(all)],
  ['get_current_draft', read(['create'])],
  ['emit_draft_patch', proposal('create')],
  ['get_current_topic', read(['topic'])],
  ['search_topics', read(['topic'])],
  ['emit_topic_patch', proposal('topic')],
]);

/** 仅装配允许自动执行的工具。持久写入须经独立的用户确认和服务端权限检查。 */
export function agentToolPolicy(scene: AgentScene, name: string): Readonly<ToolPolicy> {
  const policy = policies.get(name);
  if (!policy || !policy.scenes.includes(scene)) throw new Error(`场景 ${scene} 未授权工具 ${name}`);
  if (policy.effect === 'write' || policy.effect === 'destructive' || policy.confirmation === 'before-call') {
    throw new Error(`工具 ${name} 需要单独授权`);
  }
  return policy;
}
