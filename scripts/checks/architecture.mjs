import { readdirSync } from 'node:fs';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

const errors = [];
const read = file => readFileSync(file, 'utf8');

// 仅检查入口与当前规则索引，不把历史归档中的示例链接当作现行规范。
for (const file of [
  'AGENTS.md', 'CLAUDE.md', 'ARCHITECTURE.md', 'docs/agent/core.md', 'docs/invariants/post.md',
  'docs/rules/README.md', 'docs/plans/README.md', 'docs/rules/frontend.md', 'docs/rules/backend.md',
  ...['docs/rules/frontend', 'docs/rules/backend', 'docs/adr'].flatMap(dir =>
    readdirSync(dir).filter(name => name.endsWith('.md')).map(name => dir + '/' + name)),
]) {
  const body = read(file).replace(/```[\s\S]*?```/g, '');
  for (const [, target] of body.matchAll(/\]\(([^)]+)\)/g)) {
    if (/^(?:[a-z]+:|#)/i.test(target)) continue;
    const path = decodeURIComponent(target.split(/[?#]/)[0]);
    if (!existsSync(resolve(dirname(file), path))) errors.push(`${file} 链接失效 ${target}`);
  }
}

// 纯规则和通用调度器可共享类型，禁止直接引入运行时依赖。
for (const file of ['src/lib/cache-impact.ts', 'src/lib/post-visibility.ts',
  'src/services/embedding/post-impact.ts', 'src/services/queue/task-queue.ts']) {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest);
  function visit(node) {
    if ((ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly)
      || (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly)
      || (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword
        || node.expression.getText(source) === 'require'))) {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
      errors.push(`${file} 第 ${line + 1} 行引入运行时依赖，请把外部操作放入适配器`);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}

if (errors.length) {
  console.error(errors.join('\n'));
  process.exitCode = 1;
} else {
  console.log('入口文档链接与核心模块依赖检查通过');
}
