"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isAdSenseExcludedRoute } from '@/lib/adsense-route';

const ADSENSE_SCRIPT_SRC =
  "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6540786548340758";

/**
 * 后台不需要广告；公开页面在 hydration 完成后再加载 AdSense。
 * 使用原生 script 注入 head，避免 next/script 添加 data-nscript 属性触发 AdSense 报错。
 */
export default function GoogleAdSense() {
  const pathname = usePathname();
  const excluded = isAdSenseExcludedRoute(pathname);

  useEffect(() => {
    if (excluded) return;
    if (document.querySelector(`script[src="${ADSENSE_SCRIPT_SRC}"]`)) {
      return;
    }

    const script = document.createElement("script");
    script.async = true;
    script.src = ADSENSE_SCRIPT_SRC;
    script.crossOrigin = "anonymous";
    document.head.appendChild(script);
  }, [excluded]);

  return null;
}
