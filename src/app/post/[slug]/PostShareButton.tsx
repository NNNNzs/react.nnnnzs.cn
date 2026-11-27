'use client';

import { LinkOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { message } from '@/components/AntdAppFeedbackBridge';

export default function PostShareButton({ url }: { url: string }) {
  async function copyLink() {
    try {
      await navigator.clipboard.writeText(url);
      message.success('链接已复制');
    } catch {
      message.error('复制失败，可从地址栏复制链接');
    }
  }

  return <Button type="text" size="small" icon={<LinkOutlined />} onClick={copyLink}>复制链接</Button>;
}
