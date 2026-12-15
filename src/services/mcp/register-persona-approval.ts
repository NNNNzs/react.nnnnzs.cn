import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { AuthUser } from '@/types/auth';
import { canManagePersonaApproval, hasPersonaApprovalLtk } from '@/lib/persona-approval-auth';
import { approvalRateLimit } from '@/lib/persona-approval-http';
import { ApprovalError, approvalToolSchemas, executeApprovalTool } from '@/services/persona-approval';

const tools = {
  persona_batch_upsert: { description: '保存脱敏候选并标为待审；不会保存或提交人工决定。', readOnlyHint: false },
  persona_batch_status: { description: '读取已知批次状态与计数，不读取未提交决定。', readOnlyHint: true },
  persona_batch_list: { description: '只列出已提交且待处理、处理中或可重试的批次。', readOnlyHint: true },
  persona_batch_decisions: { description: '读取已提交且未撤回的决定及已有回执。', readOnlyHint: true },
  persona_batch_result: { description: '认领已提交批次、回写逐条处理结果或结束批次；不会发布。', readOnlyHint: false },
} as const;
export type PersonaApprovalTool = keyof typeof tools;

export function isPersonaApprovalTool(value: unknown): value is PersonaApprovalTool {
  return typeof value === 'string' && Object.hasOwn(tools, value);
}

export function canUsePersonaApprovalTools(headers: Headers, user: AuthUser | null) {
  return hasPersonaApprovalLtk(headers) && canManagePersonaApproval(user);
}

export function approvalToolError(code: string, message: string) {
  return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify({ code, message }) }] };
}

export function registerPersonaApprovalTools(
  server: McpServer,
  headers: Headers,
  user: AuthUser | null,
  reloadUser: () => Promise<AuthUser | null>,
) {
  if (!canUsePersonaApprovalTools(headers, user)) return;

  for (const name of Object.keys(tools).filter(isPersonaApprovalTool)) {
    const { description, readOnlyHint } = tools[name];
    // 使用领域 Zod 严格模型，不把结构化候选降级成宽松的 JSON Schema 转换。
    server.registerTool(name, {
      description, inputSchema: approvalToolSchemas[name], annotations: { readOnlyHint },
    }, async (args: unknown) => {
      try {
        const caller = await reloadUser();
        if (!hasPersonaApprovalLtk(headers) || !canManagePersonaApproval(caller)) {
          return approvalToolError('forbidden', '需要获授数字人审批权限（全部数据）的博客 LTK');
        }
        if (!await approvalRateLimit(`mcp:${caller.id}`, 240)) {
          return approvalToolError('rate_limited', '请求过多，请稍后重试');
        }
        const result = await executeApprovalTool(name, args, caller);
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        if (error instanceof ApprovalError) return approvalToolError(error.code, error.message);
        console.error('[persona-approval] MCP 调用失败', name);
        return approvalToolError('unavailable', '审批服务暂不可用，请稍后重试');
      }
    });
  }
}
