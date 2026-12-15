import type { ApiRegistryEntry } from '@/lib/api-registry';
import { hasPersonaApprovalLtk } from '@/lib/persona-approval-auth';
import type { AuthUser } from '@/types/auth';

export function isMcpToolName(name: unknown): name is string {
  return typeof name === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(name);
}

export function canUseMcpEntry(entry: ApiRegistryEntry, user: AuthUser | null, headers: Headers) {
  if (entry.mcpAuth === 'ltk-all') {
    const permission = entry.permissionCode;
    return !!permission && !!user && hasPersonaApprovalLtk(headers)
      && user.permissions.includes(permission) && user.dataScopes[permission] === 'all';
  }
  return !!user && (!entry.permissionCode || user.permissions.includes(entry.permissionCode));
}

export type McpRegistryRow = {
  code: string;
  status: number;
  mcp_enabled: number;
  mcp_tool_name: string | null;
  permission_code: string | null;
};

export function resolveMcpRegistryEntries(rows: McpRegistryRow[], entries: ApiRegistryEntry[]) {
  const codeEntries = new Map(entries.map(entry => [entry.code, entry]));
  const names = new Map<string, ApiRegistryEntry>();
  const duplicates = new Set<string>();
  for (const row of rows) {
    if (row.status !== 1 || row.mcp_enabled !== 1) continue;
    const entry = codeEntries.get(row.code);
    if (!entry?.handler) continue;
    // 对审批等受限操作绑定数据库和代码中的同一权限，不允许配置为空或变成通用权限。
    if (entry.mcpAuth === 'ltk-all' && row.permission_code !== entry.permissionCode) continue;
    const name = entry.mcpOnly ? row.mcp_tool_name : row.mcp_tool_name || entry.mcpToolName;
    if (!isMcpToolName(name)) continue;
    if (names.has(name)) duplicates.add(name);
    names.set(name, { ...entry, mcpEnabled: true, mcpToolName: name,
      permissionCode: row.permission_code || entry.permissionCode });
  }
  return [...names.values()].filter(entry => !duplicates.has(entry.mcpToolName!));
}
