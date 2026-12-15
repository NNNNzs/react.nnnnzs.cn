import { z } from 'zod';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { ApiRegistryEntry } from '@/lib/api-registry';
import { approvalRateLimit } from '@/lib/persona-approval-http';
import { ApprovalError, approvalToolSchemas, executeApprovalTool } from '@/services/persona-approval';

const descriptions = {
  persona_batch_upsert: '保存脱敏候选并标为待审；不保存或提交人工决定。',
  persona_batch_status: '读取已知批次状态与计数；不读取未提交决定。',
  persona_batch_list: '只列出已提交且待处理、处理中或可重试的批次。',
  persona_batch_decisions: '读取已提交且未撤回的决定及已有回执。',
  persona_batch_result: '认领已提交批次并回写处理结果；此工具不会发布。',
} satisfies Record<keyof typeof approvalToolSchemas, string>;

// 稳定的接口编码绑定领域操作。工具对外名称和开关只从数据库读取。
// # 后的片段仅区分同一 MCP 路由的操作，不是独立 HTTP 端点。
export const personaApprovalEntries: ApiRegistryEntry[] = (Object.keys(descriptions) as Array<keyof typeof descriptions>)
  .map(code => {
    const schema = approvalToolSchemas[code];
    return {
      code, name: descriptions[code], description: descriptions[code], module: 'persona-approval',
      apiPath: `/api/mcp#${code}`, method: 'POST', mcpOnly: true, mcpEnabled: false, mcpToolName: code,
      permissionCode: PERSONA_APPROVAL_MANAGE,
      mcpAuth: 'ltk-all',
      mcpReadOnly: !['persona_batch_upsert', 'persona_batch_result'].includes(code),
      mcpInput: schema,
      inputSchema: z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }),
      handler: async (args, user) => {
        if (!await approvalRateLimit(`mcp:${user.id}`, 240)) {
          throw new ApprovalError(429, 'rate_limited', '请求过多，请稍后重试');
        }
        return executeApprovalTool(code, args, user);
      },
    };
  });
