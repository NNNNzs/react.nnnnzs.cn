// 对工作区内的静态运行时导入做强连通分量分析。类型导入和延迟加载不形成初始化环。
import ts from 'typescript';
import { readFileSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';

const files = new Set(ts.sys.readDirectory('src', ['.ts', '.tsx', '.js', '.jsx'],
  ['src/generated', '**/*.d.ts', '**/*.test.ts']).map(name => name.replaceAll('\\', '/')));
const edges = new Map();
const errors = [];
for (const file of files) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest);
  const client = source.statements[0]?.expression?.text === 'use client';
  const deps = new Set();
  edges.set(file, deps);
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) continue;
    if (node.isTypeOnly || node.importClause?.isTypeOnly) continue;
    const bindings = node.importClause?.namedBindings ?? node.exportClause;
    if (!node.importClause?.name && bindings?.elements?.length && bindings.elements.every(e => e.isTypeOnly)) continue;
    const spec = node.moduleSpecifier?.text;
    if (!spec) continue;
    if (client && /^(?:@prisma\/|next\/headers|server-only$)/.test(spec)) errors.push(file + ' → ' + spec);
    if (!spec.startsWith('.') && !spec.startsWith('@/')) continue;
    const base = spec.startsWith('@/') ? 'src/' + spec.slice(2) : posix.join(posix.dirname(file), spec);
    if (client && /^src\/(?:lib\/prisma|generated\/prisma-client|modules\/[^/]+\/infrastructure)(?:[./]|$)/.test(base)) errors.push(file + ' → ' + spec);
    for (const suffix of ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js', '/index.jsx']) {
      if (files.has(base + suffix)) { deps.add(base + suffix); break; }
    }
  }
}

const index = new Map(), low = new Map(), active = new Set(), stack = [], cycles = [];
function visit(file) {
  low.set(file, index.size);
  index.set(file, index.size);
  stack.push(file);
  active.add(file);
  for (const dependency of edges.get(file)) {
    if (!index.has(dependency)) {
      visit(dependency);
      low.set(file, Math.min(low.get(file), low.get(dependency)));
    } else if (active.has(dependency)) {
      low.set(file, Math.min(low.get(file), index.get(dependency)));
    }
  }
  if (low.get(file) !== index.get(file)) return;
  const group = new Set();
  while (active.has(file)) {
    const current = stack.pop();
    active.delete(current);
    group.add(current);
  }
  for (const from of group) for (const to of edges.get(from)) {
    if (group.has(to)) cycles.push(from + ' → ' + to);
  }
}
for (const file of files) if (!index.has(file)) visit(file);
const baseline = 'scripts/checks/existing-cycles.json';
if (process.argv.includes('--snapshot')) writeFileSync(baseline, JSON.stringify(cycles.sort(), null, 2) + '\n');
const known = new Set(JSON.parse(readFileSync(baseline, 'utf8')));
for (const edge of cycles) if (!known.has(edge)) errors.push('新增循环依赖 ' + edge);
console.log(`检查 ${files.size} 个源文件，发现 ${cycles.length} 条环内依赖边`);
if (errors.length) { console.error(errors.join('\n')); process.exitCode = 1; }
