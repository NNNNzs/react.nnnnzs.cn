import type { PrismaClient } from '../../src/generated/prisma-client/client';
import type { ApiRegistryEntry } from '../../src/lib/api-registry';

export async function syncMcpOnlyEntries(prisma: PrismaClient, entries: ApiRegistryEntry[]) {
  const rows = entries.filter(entry => entry.mcpOnly && entry.handler);
  await prisma.$transaction(rows.map(entry => {
    const metadata = {
      name: entry.name, description: entry.description ?? null, module: entry.module,
      api_path: entry.apiPath, api_method: entry.method,
      input_schema: entry.inputSchema ? JSON.stringify(entry.inputSchema) : null,
      mcp_available: 1, auto_discovered: 1, synced_at: new Date(),
    };
    return prisma.tbApiRegistry.upsert({
      where: { code: entry.code },
      create: { ...metadata, code: entry.code, permission_code: entry.permissionCode,
        mcp_tool_name: entry.mcpToolName, mcp_enabled: 0, status: 1 },
      // 重跑只更新代码元数据，不覆盖接口管理里的工具名、权限和两个开关。
      update: metadata,
    });
  }));
  return rows.length;
}
