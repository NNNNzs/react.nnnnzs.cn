'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { homeFeedCopy } from '@/config/site-copy/home';
import { selectStyleText } from '@/lib/site-style/copy';
import type { SiteStyleVariant } from '@/lib/site-style/variant';
import { COUNTDOWN_SECONDS, createLoadMoreTimer } from './home-load-more';
import styles from './HomeLoadMoreButton.module.css';

interface HomeLoadMoreButtonProps {
  variant: SiteStyleVariant;
  onLoadMore: (trigger: 'click' | 'auto') => void;
}

// 两种轮廓都从顶边中点顺时针绘制，pathLength 将不同周长归一化。
const outlines = {
  day: { viewBox: '0 0 196 48', path: 'M98 1 H172 A23 23 0 0 1 172 47 H24 A23 23 0 0 1 24 1 Z' },
  night: { viewBox: '0 0 320 52', path: 'M160 1 H299 L319 26 L299 51 H21 L1 26 L21 1 Z' },
};

export default function HomeLoadMoreButton({ variant, onLoadMore }: HomeLoadMoreButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof createLoadMoreTimer> | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [pending, startTransition] = useTransition();
  const { viewBox, path } = outlines[variant];

  useEffect(() => {
    const element = button.current;
    if (!element || pending) return;

    const countdown = createLoadMoreTimer(setSeconds, (trigger) => {
      startTransition(() => onLoadMore(trigger));
    });
    timer.current = countdown;

    let inView = false;
    const syncVisibility = () => countdown.setVisible(inView && !document.hidden);
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          inView = entry.isIntersecting && entry.intersectionRatio >= 0.01;
          syncVisibility();
        }
      },
      { threshold: 0.01 },
    );
    observer?.observe(element);
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', syncVisibility);
      countdown.dispose();
      timer.current = null;
    };
  }, [onLoadMore, pending]);

  const label = selectStyleText(pending ? homeFeedCopy.loadingMore : homeFeedCopy.loadMore, variant);
  const ariaLabel = selectStyleText(homeFeedCopy.loadMoreAriaLabel, variant);
  const counting = seconds !== null;

  return (
    <button
      ref={button}
      type="button"
      className={styles.button}
      data-variant={variant}
      disabled={pending}
      aria-busy={pending}
      aria-label={pending ? homeFeedCopy.loadingMore.day : ariaLabel}
      aria-description={counting ? '倒计时结束后自动加载，点击可立即加载' : undefined}
      onClick={() => timer.current?.click()}
    >
      <svg className={styles.outline} viewBox={viewBox} preserveAspectRatio="none" aria-hidden="true">
        <path d={path} className={styles.track} />
        {counting && (
          <g style={{ animationDuration: `${COUNTDOWN_SECONDS}s` }}>
            <path d={path} pathLength="100" className={styles.progress} />
            <path d={path} pathLength="100" className={styles.glow} />
          </g>
        )}
      </svg>
      {label}
      {pending ? (
        <span className={styles.dots} aria-hidden="true"><i /><i /><i /></span>
      ) : counting && (
        <span className={styles.seconds} aria-hidden="true">{seconds}s</span>
      )}
    </button>
  );
}
