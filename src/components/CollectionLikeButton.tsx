/**
 * 合集点赞按钮组件
 */

'use client';

import React, { useState } from 'react';
import { Button } from 'antd';
import { message } from "@/components/AntdAppFeedbackBridge";
import { HeartOutlined, HeartFilled } from '@ant-design/icons';
import axios, { AxiosError } from 'axios';
import { GA_EVENTS, trackGaEvent } from '@/lib/ga-events';

interface CollectionLikeButtonProps {
  /**
   * 合集ID
   */
  collectionId: number;
  /**
   * 合集 slug
   */
  collectionSlug: string;
  /**
   * 初始点赞数
   */
  initialLikes: number;
  /**
   * 初始点赞状态（服务端传入）
   */
  initialLiked?: boolean;
}

export default function CollectionLikeButton({
  collectionSlug,
  initialLikes,
  initialLiked = false,
}: CollectionLikeButtonProps) {
  const [liked, setLiked] = useState(initialLiked);
  const [likes, setLikes] = useState(initialLikes);
  const [loading, setLoading] = useState(false);

  /**
   * 处理点赞
   */
  const handleLike = async () => {
    if (liked || loading) return;

    setLoading(true);
    try {
      await axios.post(`/api/collections/${collectionSlug}/likes`);
      // 只在接口成功后发事件
      trackGaEvent(GA_EVENTS.COLLECTION_LIKE_CLICK, {
        collection_slug: collectionSlug,
      });
      setLikes((prev) => prev + 1);
      setLiked(true);
      message.success('感谢点赞！');
    } catch (error) {
      console.error('点赞失败:', error);
      const errorMsg = axios.isAxiosError(error)
        ? getAxiosErrorMessage(error)
        : '点赞失败';
      if (errorMsg.includes('已经点过赞')) {
        setLiked(true);
        message.warning('您已经点过赞了');
      } else {
        message.error(errorMsg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type={liked ? 'default' : 'primary'}
      size="large"
      icon={liked ? <HeartFilled /> : <HeartOutlined />}
      onClick={handleLike}
      disabled={liked || loading}
      loading={loading}
    >
      {liked ? '已点赞' : '点赞'} ({likes})
    </Button>
  );
}

function getAxiosErrorMessage(error: AxiosError<unknown>): string {
  const data = error.response?.data;
  if (typeof data === 'object' && data !== null && 'message' in data && typeof data.message === 'string') {
    return data.message;
  }
  return '点赞失败';
}
