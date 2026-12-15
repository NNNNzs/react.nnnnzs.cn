const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

test('路由、权限常量、注册表与 MCP 工具契约一致', async () => {
  const { API_REGISTRY } = await import('../../src/lib/api-registry.ts');
  const permissions = new Set(Object.values(await import('../../src/constants/permissions.ts')));
  const descriptors = new Map();
  const tools = new Set();
  const keys = new Set();
  for (const file of readdirSync('src/app/api', { recursive: true })) {
    if (!file.endsWith('route.ts')) continue;
    const path = join('src/app/api', file);
    if (!/export\s+const\s+(?:descriptor|\w+Descriptor)\b/.test(readFileSync(path, 'utf8'))) continue;
    const route = await import(pathToFileURL(path).href);
    for (const [name, d] of Object.entries(route)) {
      if (name !== 'descriptor' && !name.endsWith('Descriptor')) continue;
      assert.ok(d.code && d.module && d.name, path);
      assert.equal(typeof route[d.method], 'function', path + ' ' + d.method);
      if (d.permissionCode) assert.ok(permissions.has(d.permissionCode), d.code + ' 权限码不存在');
      assert.ok(!descriptors.has(d.code), d.code + ' 重复声明');
      descriptors.set(d.code, { ...d, apiPath: '/api/' + file.replaceAll('\\', '/').slice(0, -9) });
    }
  }
  for (const entry of API_REGISTRY) {
    const { handler, getOwnerId, mcpToolName, mcpEnabled, ...metadata } = entry;
    const key = entry.method + ' ' + entry.apiPath;
    assert.ok(!keys.has(key), key);
    keys.add(key);
    if (entry.mcpOnly) {
      assert.match(entry.apiPath, /^\/api\/mcp#persona_batch_[a-z]+$/);
      assert.equal(entry.method, 'POST');
      assert.equal(entry.mcpEnabled, false);
      assert.equal(entry.mcpAuth, 'ltk-all');
      assert.equal(entry.permissionCode, 'persona-approval:manage');
      assert.equal(typeof handler, 'function');
      assert.equal(typeof entry.mcpInput?.safeParse, 'function');
      assert.equal(entry.inputSchema?.type, 'object');
      assert.equal(entry.inputSchema?.additionalProperties, false);
      assert.ok(!tools.has(mcpToolName));
      tools.add(mcpToolName);
      continue;
    }
    const declared = descriptors.get(entry.code);
    assert.ok(declared, entry.code);
    // 素材可以附带草稿；生图、语音使用独立的工具参数和说明。
    const overrides = {
      create_assets_create: ['inputSchema'],
      image_gen: ['inputSchema', 'description'],
      tts_synthesize: ['inputSchema', 'description'],
    };
    const expected = { ...declared };
    for (const field of overrides[entry.code] ?? []) expected[field] = metadata[field];
    assert.deepEqual(metadata, expected, entry.code);
    if (!mcpEnabled) continue;
    assert.ok(mcpToolName && !tools.has(mcpToolName), entry.code);
    tools.add(mcpToolName);
    assert.equal(typeof handler, 'function', entry.code);
    assert.ok(entry.permissionCode, entry.code);
    assert.equal(entry.inputSchema?.type, 'object', entry.code);
    for (const field of entry.inputSchema.required ?? []) {
      assert.ok(Object.hasOwn(entry.inputSchema.properties, field), entry.code + ' 缺少字段 ' + field);
    }
  }
  assert.ok(tools.size > 0);
});
