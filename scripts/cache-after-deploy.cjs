const { setTimeout: delay } = require('node:timers/promises');

const origin = `http://127.0.0.1:${process.env.PORT || '3000'}`;
const secret = process.env.CDN_PURGE_SECRET;

async function waitForOrigin() {
  for (let attempt = 0; attempt < 30; attempt++) {
    try {
      const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1500) });
      await response.body?.cancel();
      if (response.ok) return;
    } catch {
      // 容器运行后，服务端口还可能未就绪。
    }
    await delay(2000);
  }
  throw new Error('源站未通过健康检查');
}

async function request(action, timeout) {
  try {
    const response = await fetch(`${origin}/api/internal/cache/${action}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(timeout),
    });
    const body = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    console.log(body);
    if (action === 'warm-deploy') {
      const { coreFailures } = JSON.parse(body);
      if (coreFailures?.length) console.warn(`[部署缓存] 核心页面预热失败或超时：${coreFailures.join(', ')}`);
    }
  } catch (error) {
    console.warn(`[部署缓存] ${action} 失败：${error.message}`);
  }
}

async function main() {
  if (!secret) {
    console.warn('[部署缓存] CDN_PURGE_SECRET 未配置，跳过内部预热和清单消费');
    return;
  }
  await waitForOrigin();
  await request('warm-deploy', 185_000);
  if (process.argv.includes('--purge')) await request('purge-deploy', 120_000);
}

main().catch((error) => {
  console.warn(`[部署缓存] ${error.message}`);
});
