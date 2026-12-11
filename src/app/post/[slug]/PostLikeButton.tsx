/**
 * 点赞按钮组件（客户端组件）
 * 新增：初始点赞状态支持
 */

'use client';

import React, { useState } from 'react';
import { Button } from 'antd';
import { message } from "@/components/AntdAppFeedbackBridge";
import { HeartOutlined, HeartFilled } from '@ant-design/icons';
import axios, { type AxiosError } from 'axios';
import { GA_EVENTS, trackGaEvent } from '@/lib/ga-events';

interface PostLikeButtonProps {
  /**
   * 文章ID
   */
  postId: number;
  /**
   * 文章 slug（用于 like_click 的 post_slug）
   */
  postSlug?: string;
  /**
   * 初始点赞数
   */
  initialLikes: number;
  /**
   * 初始点赞状态（服务端传入）
   */
  initialLiked?: boolean;
}

export default function PostLikeButton({
  postId,
  initialLikes,
  initialLiked = false,
  postSlug,
}: PostLikeButtonProps) {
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
      await axios.put(`/api/post/fav?id=${postId}&type=likes`);
      // 只在接口成功后发事件；当前 UI 只有点赞、没有取消点赞，所以 liked 恒为 true
      trackGaEvent(GA_EVENTS.LIKE_CLICK, {
        post_slug: postSlug ?? String(postId),
        liked: true,
      });
      setLikes((prev) => prev + 1);
      setLiked(true);
      message.success('感谢点赞！');
    } catch (error) {
      console.error('点赞失败:', error);
      const axiosError = error as AxiosError<{ message?: string }>;
      const errorMsg = axiosError.response?.data?.message || '点赞失败';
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
