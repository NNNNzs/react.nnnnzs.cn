/**
 * 一次性生产切换：仅允许 #33 已知结构或该升级的中间状态。
 * MySQL DDL 会隐式提交，两个步骤必须可重入；不执行整个数据库的 db push。
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from '@/lib/prisma';

const schema = 'prisma/schema';

function matchesDatabase(target: string) {
  const result = spawnSync('pnpm', [
    'exec', 'prisma', 'migrate', 'diff', '--from-config-datasource',
    '--to-schema', target, '--exit-code',
  ], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status === 0) return true;
  if (result.status === 2) return false;
  throw new Error('无法核对数据库结构');
}

// 由当前模型只还原本次升级的两处差异，避免误同步其他表或字段。
export function withPriorSchema<T>(oldIndex: boolean, missingJobs: boolean, run: (dir: string) => T) {
  const dir = mkdtempSync(join(tmpdir(), 'blog-post-prior-'));
  try {
    cpSync(schema, dir, { recursive: true });
    const path = join(dir, 'blog.prisma');
    let source = readFileSync(path, 'utf8');
    if (oldIndex) {
      if (!source.includes('@@unique([post_id, version])')) throw new Error('版本模型已变更，需重新审查');
      source = source.replace('@@unique([post_id, version])', '@@index([post_id, version])');
    }
    if (missingJobs) {
      const next = source.replace(/^model TbPostIndexJob \{[^}]*\}/m, '');
      if (next === source) throw new Error('索引任务模型已变更，需重新审查');
      source = next;
    }
    writeFileSync(path, source);
    return run(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function upgradePostIndex() {
  if (matchesDatabase(schema)) return;
  const conflicts = await prisma.$queryRaw<{ post_id: number }[]>`
    SELECT post_id FROM tb_post_version GROUP BY post_id, version HAVING COUNT(*) > 1 LIMIT 1
  `;
  if (conflicts.length) throw new Error('存在重复版本，停止升级并保留完整历史');
  const keys = await prisma.$queryRaw<{ key_name: string }[]>`
    SELECT DISTINCT INDEX_NAME AS key_name FROM information_schema.STATISTICS
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tb_post_version'
  `;
  const oldIndex = keys.some(key => key.key_name === 'tb_post_version_post_id_version_idx');
  const jobs = await prisma.$queryRaw<{ found: number }[]>`
    SELECT 1 AS found FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tb_post_index_job'
  `;
  const missingJobs = !jobs.length;
  if ((!oldIndex && !missingJobs) || !withPriorSchema(oldIndex, missingJobs, matchesDatabase)) {
    throw new Error('存在本次升级范围外的结构差异，未执行 DDL');
  }
  if (oldIndex) {
    // 同一条 ALTER 提供替代索引，避免单独删除旧索引时破坏外键。
    await prisma.$executeRaw`
      ALTER TABLE tb_post_version
        ADD UNIQUE INDEX tb_post_version_post_id_version_key (post_id, version),
        DROP INDEX tb_post_version_post_id_version_idx
    `;
  }
  if (missingJobs) {
    // 来自 Prisma 7.8 生成的 #33 → #35 差异，只创建本次审核的 Outbox。
    await prisma.$executeRaw`
      CREATE TABLE tb_post_index_job (
        post_id INTEGER NOT NULL,
        action VARCHAR(16) NOT NULL,
        state VARCHAR(16) NOT NULL,
        active_generation VARCHAR(36) NULL,
        lease VARCHAR(36) NULL,
        available_at DATETIME(3) NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        updated_at DATETIME(3) NOT NULL,
        INDEX tb_post_index_job_state_available_at_idx (state, available_at),
        PRIMARY KEY (post_id)
      ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `;
  }
  if (!matchesDatabase(schema)) throw new Error('升级后结构仍有差异，禁止切换镜像');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] !== '--apply') throw new Error('请先确认备份、暂停读写并显式指定 --apply');
  await upgradePostIndex().finally(() => prisma.$disconnect());
}
