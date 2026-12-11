'use client';

import { LinkOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { message } from '@/components/AntdAppFeedbackBridge';
import { GA_EVENTS, trackGaEvent } from '@/lib/ga-events';

export default function PostShareButton({ url, postSlug }: { url: string; postSlug?: string }) {
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      // 只在复制成功后发事件
      trackGaEvent(GA_EVENTS.SHARE_COPY_CLICK, {
        post_slug: postSlug ?? 'unknown',
      });
      message.success('链接已复制');
    } catch {
      message.error('复制失败，可从地址栏复制链接');
    }
  }

  return <Button type="text" size="small" icon={<LinkOutlined />} onClick={copyLink}>复制链接</Button>;
}
