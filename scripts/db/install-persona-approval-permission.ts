import { createScriptPrismaClient } from '../prisma-client';
import { PERSONA_APPROVAL_MANAGE } from '../../src/constants/permissions';

async function main() {
  if (!process.argv.includes('--apply')) {
    console.log(`预览：仅补齐 ${PERSONA_APPROVAL_MANAGE} 权限项，不自动授予任何角色。确认数据库后加 --apply。`);
    return;
  }
  const prisma = createScriptPrismaClient();
  try {
    await prisma.tbPermission.upsert({
      where: { code: PERSONA_APPROVAL_MANAGE },
      create: { code: PERSONA_APPROVAL_MANAGE, name: '数字人审批', module: 'persona-approval',
        type: 'menu', sort_order: 1 },
      update: {},
    });
    console.log('数字人审批权限项已就绪；请在后台向指定角色授予「全部数据」。');
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(() => {
  console.error('安装数字人审批权限失败，请检查数据库连接及权限。');
  process.exitCode = 1;
});
