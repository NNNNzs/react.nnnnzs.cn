/**
 * Node.js Instrumentation
 *
 * 在 Next.js Node.js runtime 启动时执行的初始化逻辑。
 * 包括恢复异步任务队列。
 */

export async function registerNodeInstrumentation() {
  // 构建和启动之间文章可能已修改、改名或隐藏。仅首次采用镜像内的文章时校验。
  const verify = Symbol.for('nnnnzs.verify-built-post');
  const runtime = globalThis as typeof globalThis & {
    [verify]?: (id: number, path: string, version: string) => Promise<boolean>;
  };
  runtime[verify] = async (id, path, version) => {
    const { getPostById } = await import('@/services/post');
    const { getPostCacheVersion } = await import('@/lib/post-cache-version');
    const { isIndexablePost } = await import('@/lib/post-visibility');
    const post = await getPostById(id);
    return !!post && isIndexablePost(post) && post.path === path && getPostCacheVersion(post) === version;
  };

  const { embeddingQueue } = await import('@/services/embedding/embedding-queue');
  embeddingQueue.start();

  // 初始化图片生成队列
  const { imageGenerationQueue, setImageGenerationRecoverySnapshot } = await import('@/services/image-gen-job');
  const { recoverStaleJobs } = await import('@/services/ai-job');

  console.log('初始化图片生成队列...');
  const imageRecovery = await recoverStaleJobs(imageGenerationQueue, 'image-gen');
  setImageGenerationRecoverySnapshot(imageRecovery);

  if (imageRecovery.staleProcessingCount > 0) {
    console.warn(`图片生成队列恢复: ${imageRecovery.staleProcessingCount} 个 PROCESSING 任务已标记为 FAILED`);
  }
  if (imageRecovery.requeuedPendingCount > 0) {
    console.log(`图片生成队列恢复: ${imageRecovery.requeuedPendingCount} 个 PENDING 任务重新入队`);
  }

  imageGenerationQueue.start();

  // 初始化 TTS 队列
  const { ttsQueue, setTtsRecoverySnapshot } = await import('@/services/tts-job');

  console.log('初始化 TTS 队列...');
  const ttsRecovery = await recoverStaleJobs(ttsQueue, 'tts');
  setTtsRecoverySnapshot(ttsRecovery);

  if (ttsRecovery.staleProcessingCount > 0) {
    console.warn(`TTS 队列恢复: ${ttsRecovery.staleProcessingCount} 个 PROCESSING 任务已标记为 FAILED`);
  }
  if (ttsRecovery.requeuedPendingCount > 0) {
    console.log(`TTS 队列恢复: ${ttsRecovery.requeuedPendingCount} 个 PENDING 任务重新入队`);
  }

  ttsQueue.start();

  // 恢复上次进程退出前尚未生成固定链接的文章。
  const { postSlugQueue, recoverPendingPostSlugTasks } = await import('@/services/post-slug-job');
  let pendingPostSlugs = 0;
  try {
    pendingPostSlugs = await recoverPendingPostSlugTasks();
  } catch {
    console.error('文章固定链接任务恢复失败；文章创建后的新任务仍会正常入队');
  }
  postSlugQueue.start();
  if (pendingPostSlugs > 0) {
    console.log(`文章固定链接队列恢复: ${pendingPostSlugs} 篇待处理`);
  }
}
