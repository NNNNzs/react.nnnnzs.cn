import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticatePersonaHermes, permitApprovalOriginForMcp } from '@/lib/persona-approval-auth';
import { approvalRateLimit, BodyError, NO_STORE, readApprovalJson } from '@/lib/persona-approval-http';
import { ApprovalError, approvalToolSchemas, executeApprovalTool } from '@/services/persona-approval';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const tools = {
  persona_batch_upsert: { description: '保存脱敏候选或将批次标为待审。不会保存或提交人工决定。', readOnlyHint: false },
  persona_batch_status: { description: '读取批次状态与计数，不读取未提交决定。', readOnlyHint: true },
  persona_batch_list: { description: '分页查询审批批次状态。', readOnlyHint: true },
  persona_batch_decisions: { description: '只读取已提交且未撤回的决定。', readOnlyHint: true },
  persona_batch_result: { description: '领取已提交批次并回写处理状态及公开版本引用。此工具本身不发布。', readOnlyHint: false },
} as const;

const rpcError = (status: number, code: number, message: string, headers?: Record<string, string>) =>
  Response.json({ jsonrpc: '2.0', id: null, error: { code, message } }, { status, headers: { ...NO_STORE, ...headers } });

function isTrusted(request: Request) {
  const secret = process.env.PERSONA_APPROVAL_HERMES_TOKEN;
  return permitApprovalOriginForMcp(request)
    && secret !== process.env.OPENVIKING_PROFILE_API_KEY
    && authenticatePersonaHermes(request.headers.get('authorization'), secret);
}

export async function POST(request: Request) {
  if (!isTrusted(request)) return rpcError(401, -32001, 'Hermes credential required', { 'WWW-Authenticate': 'Bearer' });
  try {
    if (!await approvalRateLimit('hermes', 240)) return rpcError(429, -32000, 'Rate limit exceeded', { 'Retry-After': '60' });
    const input = await readApprovalJson(request, 262_144);
    if (!input || typeof input !== 'object' || Array.isArray(input)) return rpcError(400, -32600, 'Expected one MCP request');
    const envelope = input as { method?: string; id?: string | number; params?: { name?: unknown; arguments?: unknown } };
    if (envelope.method === 'tools/call') {
      const name = envelope.params?.name;
      if (typeof name !== 'string' || !Object.hasOwn(tools, name)
        || !approvalToolSchemas[name as keyof typeof tools].safeParse(envelope.params?.arguments ?? {}).success) {
        return Response.json({
          jsonrpc: '2.0',
          id: typeof envelope.id === 'number' ? envelope.id : typeof envelope.id === 'string' && /^[0-9a-f-]{1,36}$/i.test(envelope.id) ? envelope.id : null,
          result: { isError: true, content: [{ type: 'text', text: '{"code":"invalid_approval","message":"请检查工具及脱敏参数"}' }] },
        }, { headers: NO_STORE });
      }
    }
    // Register tool names only on the dedicated endpoint. Validate strictly in the tool as well.
    const server = new McpServer({ name: 'persona-approval-hermes', version: '1.0.0' });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    try {
      for (const [name, annotations] of Object.entries(tools)) {
        server.registerTool(name, {
          description: annotations.description, inputSchema: approvalToolSchemas[name as keyof typeof tools],
          annotations: { readOnlyHint: annotations.readOnlyHint },
        }, async (arguments_: unknown) => {
          try {
            const result = await executeApprovalTool(name, arguments_);
            return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
          } catch (error) {
            if (!(error instanceof ApprovalError)) console.error('[persona-approval] tool failed', name);
            return {
              isError: true,
              content: [{ type: 'text' as const, text: JSON.stringify({
                code: error instanceof ApprovalError ? error.code : 'unavailable',
                message: error instanceof ApprovalError ? error.message : '审批服务暂不可用',
              }) }],
            };
          }
        });
      }
      await server.connect(transport);
      const response = await transport.handleRequest(request, { parsedBody: input });
      const headers = new Headers(response.headers);
      for (const [name, value] of Object.entries(NO_STORE)) headers.set(name, value);
      return new Response(response.body, { status: response.status, headers });
    } finally {
      await server.close();
    }
  } catch (error) {
    if (error instanceof BodyError) return rpcError(error.status, -32700, 'Invalid request body');
    console.error('[persona-approval] MCP request failed');
    return rpcError(503, -32603, 'Approval service unavailable');
  }
}

export function GET(request: Request) {
  return isTrusted(request) ? rpcError(405, -32000, 'Standalone SSE not supported', { Allow: 'POST' })
    : rpcError(401, -32001, 'Hermes credential required', { 'WWW-Authenticate': 'Bearer' });
}
export const DELETE = GET;
