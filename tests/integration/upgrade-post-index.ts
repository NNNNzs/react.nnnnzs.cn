import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { prisma } from '@/lib/prisma';
import { upgradePostIndex, withPriorSchema } from '../../scripts/deploy/upgrade-post-index';

test('存量库升级：重复版本必须停止，查重后可升级、保留数据并重入', async t => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  assert.ok(url.hostname === '127.0.0.1' && url.pathname === '/blog_test' && url.protocol === 'mysql:');
  // 与生产入口一致，先通过 Prisma CLI 核验结构。新建的 MySQL 8.4 用户
  // 第一次连接需完成 caching_sha2_password 完整认证，再由应用连接池复用。
  execFileSync('pnpm', [
    'exec', 'prisma', 'migrate', 'diff', '--from-empty', '--to-config-datasource', '--exit-code',
  ], { stdio: 'inherit' });
  t.after(() => prisma.$disconnect());
  const tables = await prisma.$queryRaw<unknown[]>`
    SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() LIMIT 1
  `;
  assert.equal(tables.length, 0, '只允许空的临时测试库');
  withPriorSchema(true, true, dir => {
    execFileSync('pnpm', ['exec', 'prisma', 'db', 'push', '--schema', dir], { stdio: 'inherit' });
  });

  const data = { path: '/post/' + randomUUID(), content: '历史正文' };
  const post = await prisma.tbPost.create({ data });
  const version = { post_id: post.id, version: 1, content: data.content };
  const first = await prisma.tbPostVersion.create({ data: version });
  const duplicate = await prisma.tbPostVersion.create({ data: { ...version, content: '模拟重复记录' } });
  await assert.rejects(upgradePostIndex(), /存在重复版本/);
  assert.equal(await prisma.tbPostVersion.count({ where: { post_id: post.id } }), 2);
  await prisma.tbPostVersion.delete({ where: { id: duplicate.id } });

  await upgradePostIndex();
  await upgradePostIndex();
  assert.equal((await prisma.tbPostVersion.findUniqueOrThrow({ where: { id: first.id } })).content, data.content);
  assert.equal(await prisma.tbPostIndexJob.count(), 0);
  await assert.rejects(prisma.tbPostVersion.create({ data: version }), { code: 'P2002' });
  await prisma.tbPostVersion.delete({ where: { id: first.id } });
  await prisma.tbPost.delete({ where: { id: post.id } });
});
