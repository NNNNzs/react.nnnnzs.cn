import { createScriptPrismaClient } from '../prisma-client';
import { personaApprovalEntries } from '../../src/services/mcp/persona-approval-entries';
import { syncMcpOnlyEntries } from './sync-mcp-only';

async function main() {
  const prisma = createScriptPrismaClient();
  const apply = process.argv.includes('--apply');
  const codes = ['persona_status', 'persona_action', ...personaApprovalEntries.map(entry => entry.code)];
  try {
    if (apply) {
      const count = await syncMcpOnlyEntries(prisma, personaApprovalEntries);
      console.log(`已同步 ${count} 项；新工具默认关闭，既有工具名/开关不覆盖，旧编码只读。`);
    } else {
      console.log('只读预览；确认目标数据库后可加 --apply 安装，不会自动启用工具。');
    }
    const current = await prisma.tbApiRegistry.findMany({
      where: { code: { in: codes } },
      select: { code: true, api_path: true, api_method: true, permission_code: true,
        status: true, mcp_enabled: true, mcp_tool_name: true },
    });
    console.table(codes.map(code => {
      const row = current.find(item => item.code === code);
      return row ?? { code, status: '无记录' };
    }));
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error('无法读取或同步审批接口配置，请核对目标数据库及连接权限。');
  process.exitCode = 1;
});
