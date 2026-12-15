/**
 * 管理后台布局
 * 包含左侧菜单和右侧内容区域
 * 移动端(<768px): Sider 隐藏，Drawer 抽屉替代
 * 桌面端(≥768px): 保持固定 Sider 布局
 */

"use client";

import React, { useEffect, useMemo, useState, useCallback } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Layout } from "antd";
import { message } from "@/components/AntdAppFeedbackBridge";
import type { MenuProps } from "antd";
import {
  FileTextOutlined,
  SettingOutlined,
  UserOutlined,
  BookOutlined,
  ClusterOutlined,
  MessageOutlined,
  SafetyOutlined,
  KeyOutlined,
  ApiOutlined,
  ExperimentOutlined,
  DeploymentUnitOutlined,
  CloudServerOutlined,
} from "@ant-design/icons";
import { useAuth } from "@/contexts/AuthContext";
import { useHeaderStyle } from "@/contexts/HeaderStyleContext";
import { useBreakpoint } from "@/hooks/useBreakpoint";
import AdminSidebar, {
  ADMIN_SIDEBAR_COLLAPSED_WIDTH,
} from "@/components/admin/AdminSidebar";
import {
  COMMENT_MANAGE,
  COLLECTION_VIEW,
  QUEUE_VIEW,
  VECTOR_VIEW,
  TTS_VIEW,
  IMAGE_VIEW,
  CONFIG_VIEW,
  USER_VIEW,
  USER_MANAGE,
  CHAT_LOG_VIEW,
  CDN_PURGE_VIEW,
  ANALYTICS_VIEW,
} from "@/constants/permissions";

const { Content } = Layout;

const MOBILE_BREAKPOINT = 768;
const ADMIN_LAYOUT_HEIGHT = "h-[calc(100vh-var(--header-height))]";
const ADMIN_SIDEBAR_WIDTH = 200;
const AI_LAB_ROUTE = "/c/ai-lab";
const AI_LAB_PERMISSIONS = [
  CHAT_LOG_VIEW,
  VECTOR_VIEW,
  TTS_VIEW,
  IMAGE_VIEW,
  CONFIG_VIEW,
];

type RoutePermission = string | string[];

/**
 * 管理后台布局组件
 */
export default function CLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, loading, hasPermission } = useAuth();
  const { setHeaderStyle, resetHeaderStyle } = useHeaderStyle();
  const { isMobile } = useBreakpoint(MOBILE_BREAKPOINT);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [approvalOwner, setApprovalOwner] = useState<number | null>(null);
  const approvalUser = user && hasPermission(USER_MANAGE) ? user.id : null;

  useEffect(() => {
    if (!approvalUser) return;
    const controller = new AbortController();
    const { signal } = controller;
    void fetch("/api/persona-approvals/access", {
      cache: "no-store", credentials: "same-origin", redirect: "error", signal,
    })
      .then(response => response.ok ? response.json() : null)
      .then(result => {
        if (!signal.aborted) setApprovalOwner(result?.status && result.data?.allowed ? approvalUser : null);
      })
      .catch(() => { if (!signal.aborted) setApprovalOwner(null); });
    return () => controller.abort();
  }, [approvalUser]);

  const selectedMenuKeys = useMemo(
    () => [pathname.startsWith(AI_LAB_ROUTE) ? AI_LAB_ROUTE : pathname],
    [pathname]
  );
  const sectionTitle = pathname.startsWith(AI_LAB_ROUTE) ? "AI Lab" : "管理后台";
  const desktopSidebarWidth = sidebarCollapsed
    ? ADMIN_SIDEBAR_COLLAPSED_WIDTH
    : ADMIN_SIDEBAR_WIDTH;

  const hasAnyPermission = useCallback(
    (permissions: string[]) => permissions.some((permission) => hasPermission(permission)),
    [hasPermission]
  );

  const hasRoutePermission = useCallback(
    (permission: RoutePermission) => {
      if (Array.isArray(permission)) {
        return hasAnyPermission(permission);
      }
      return hasPermission(permission);
    },
    [hasAnyPermission, hasPermission]
  );

  /**
   * 动态生成菜单项
   * 根据权限码动态显示菜单
   */
  const menuItems: MenuProps["items"] = useMemo(() => {
    const items: MenuProps["items"] = [
      {
        key: "/c/post",
        icon: <FileTextOutlined />,
        label: "文章管理",
      },
    ];

    // 根据权限码动态添加菜单
    if (hasPermission(COMMENT_MANAGE)) {
      items.push({
        key: "/c/comments",
        icon: <MessageOutlined />,
        label: "评论管理",
      });
    }

    if (hasPermission(COLLECTION_VIEW)) {
      items.push({
        key: "/c/collections",
        icon: <BookOutlined />,
        label: "合集管理",
      });
    }

    if (hasPermission(QUEUE_VIEW)) {
      items.push({
        key: "/c/queue",
        icon: <ClusterOutlined />,
        label: "队列监控",
      });
    }

    if (hasPermission(ANALYTICS_VIEW)) {
      items.push({ key: "/c/analytics", icon: <ClusterOutlined />, label: "访问统计" });
    }

    if (hasPermission(CDN_PURGE_VIEW)) {
      items.push({
        key: "/c/cdn-logs",
        icon: <CloudServerOutlined />,
        label: "CDN 刷新记录",
      });
    }

    if (hasAnyPermission(AI_LAB_PERMISSIONS)) {
      items.push({
        key: AI_LAB_ROUTE,
        icon: <ExperimentOutlined />,
        label: "AI Lab",
      });
    }

    if (hasPermission(CONFIG_VIEW)) {
      items.push({
        key: "/c/config",
        icon: <SettingOutlined />,
        label: "配置管理",
      });
    }

    if (hasPermission(USER_VIEW)) {
      items.push({
        key: "/c/user",
        icon: <UserOutlined />,
        label: "用户管理",
      });
    }

    if (approvalUser && approvalOwner === approvalUser) {
      items.push({
        key: "/c/persona-approvals",
        icon: <SafetyOutlined />,
        label: "数字人审批",
      });
    }

    if (hasPermission(USER_MANAGE)) {
      items.push({
        key: "/c/glb-model-inspector",
        icon: <DeploymentUnitOutlined />,
        label: "模型检查台",
      });
      items.push({
        key: "/c/roles",
        icon: <SafetyOutlined />,
        label: "角色管理",
      });
      items.push({
        key: "/c/api-registry",
        icon: <ApiOutlined />,
        label: "接口管理",
      });
    }

    if (hasPermission(USER_VIEW)) {
      items.push({
        key: "/c/permissions",
        icon: <KeyOutlined />,
        label: "权限管理",
      });
    }

    return items;
  }, [approvalOwner, approvalUser, hasAnyPermission, hasPermission]);

  /**
   * 检查登录状态
   * 只有在 loading 完成后才检查，避免误判
   */
  useEffect(() => {
    if (!loading && !user) {
      message.warning("请先登录");
      router.push("/login");
    }
  }, [user, loading, router]);

  /**
   * 路径访问权限检查
   * 防止用户直接访问无权限的页面
   */
  useEffect(() => {
    if (!loading && user) {
      // 定义路径对应的权限码
      const pathPermissions: Array<[string, RoutePermission]> = [
        ['/c/ai-lab/runs', CHAT_LOG_VIEW],
        ['/c/ai-lab/retrieval-playground', VECTOR_VIEW],
        ['/c/ai-lab/image-gen', IMAGE_VIEW],
        ['/c/ai-lab/tts', TTS_VIEW],
        ['/c/ai-lab/eval-cases', [CHAT_LOG_VIEW, VECTOR_VIEW]],
        ['/c/ai-lab/eval-runs', [CHAT_LOG_VIEW, VECTOR_VIEW]],
        ['/c/ai-lab/prompts', CONFIG_VIEW],
        ['/c/ai-lab', AI_LAB_PERMISSIONS],
        ['/c/comments', COMMENT_MANAGE],
        ['/c/collections', COLLECTION_VIEW],
        ['/c/config', CONFIG_VIEW],
        ['/c/user', USER_VIEW],
        ['/c/glb-model-inspector', USER_MANAGE],
        ['/c/persona-approvals', USER_MANAGE],
        ['/c/roles', USER_MANAGE],
        ['/c/api-registry', USER_MANAGE],
        ['/c/permissions', USER_VIEW],
        ['/c/queue', QUEUE_VIEW],
        ['/c/cdn-logs', CDN_PURGE_VIEW],
        ['/c/analytics', ANALYTICS_VIEW],
        ['/c/vector-search', VECTOR_VIEW],
        ['/c/tts', TTS_VIEW],
        ['/c/image-gen', IMAGE_VIEW],
        ['/c/chat-logs', CHAT_LOG_VIEW],
      ];

      // 个人中心页面例外处理
      const isPersonalCenter = pathname.startsWith('/c/user/info');

      if (!isPersonalCenter) {
        // 检查路径权限
        for (const [path, permission] of pathPermissions) {
          if (pathname === path || pathname.startsWith(path + '/')) {
            if (!hasRoutePermission(permission)) {
              message.warning('您没有权限访问此页面');
              router.push('/c/post');
              return;
            }
          }
        }
      }
    }
  }, [user, loading, pathname, router, hasRoutePermission]);

  /**
   * 预加载所有管理路由
   * 提前加载路由代码和组件，实现接近 SPA 的切换体验
   */
  useEffect(() => {
    // 定义所有需要预加载的管理路由
    const routes = [
      '/c/post',
      '/c/comments',
      '/c/collections',
      '/c/config',
      '/c/user',
      '/c/user/info',
      '/c/roles',
      '/c/api-registry',
      '/c/permissions',
      '/c/queue',
      '/c/cdn-logs',
      '/c/ai-lab',
      '/c/ai-lab/runs',
      '/c/ai-lab/retrieval-playground',
      '/c/ai-lab/image-gen',
      '/c/ai-lab/tts',
      '/c/ai-lab/eval-cases',
      '/c/ai-lab/eval-runs',
      '/c/ai-lab/prompts',
      '/c/glb-model-inspector',
      '/c/vector-search',
      '/c/tts',
      '/c/image-gen',
      '/c/chat-logs',
      '/c/edit/new',
    ];

    // 在用户空闲时预加载路由
    const prefetchRoutes = async () => {
      for (const route of routes) {
        try {
          await router.prefetch(route);
        } catch (error) {
          console.warn(`Failed to prefetch route: ${route}`, error);
        }
      }
    };

    // 使用 requestIdleCallback 在浏览器空闲时预加载
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as Window & { requestIdleCallback: (callback: () => void) => void }).requestIdleCallback(() => {
        prefetchRoutes();
      });
    } else {
      // 降级方案：延迟 1 秒后预加载
      const timer = setTimeout(() => {
        prefetchRoutes();
      }, 1000);

      return () => clearTimeout(timer);
    }
  }, [router]);

  /**
   * 后台页面统一控制 Header 样式：
   * - 不使用 fixed，避免遮挡后台布局
   * - 始终不透明，保证后台页面观感一致
   */
  useEffect(() => {
    document.body.classList.add("admin-light-page");
    setHeaderStyle({
      static: true,
      alwaysVisible: true,
    });

    return () => {
      document.body.classList.remove("admin-light-page");
      resetHeaderStyle();
    };
  }, [setHeaderStyle, resetHeaderStyle]);

  /**
   * 处理菜单点击
   */
  const handleMenuClick: NonNullable<MenuProps["onClick"]> = useCallback((e) => {
    router.push(e.key);
    // 移动端点击菜单后自动关闭抽屉
    if (isMobile) {
      setDrawerOpen(false);
    }
  }, [router, isMobile]);

  // 如果正在加载或未登录，显示加载状态
  if (loading || !user) {
    return (
      <div className={`admin-light-shell flex ${ADMIN_LAYOUT_HEIGHT} items-center justify-center !bg-slate-50 text-slate-950`}>
        <div>加载中...</div>
      </div>
    );
  }

  // 移动端：隐藏 Sider，使用 Drawer + 全宽内容区
  if (isMobile) {
    return (
      <Layout className={`admin-light-shell relative ${ADMIN_LAYOUT_HEIGHT} !bg-slate-50 text-slate-950`}>
        <AdminSidebar
          title="管理后台"
          mobileTitle={sectionTitle}
          drawerTitle="管理后台"
          items={menuItems}
          selectedKeys={selectedMenuKeys}
          onMenuClick={handleMenuClick}
          isMobile={isMobile}
          drawerOpen={drawerOpen}
          onDrawerOpenChange={setDrawerOpen}
          collapsed={sidebarCollapsed}
          onCollapsedChange={setSidebarCollapsed}
          width={260}
        />

        {/* 主内容区占满全宽 */}
        <Content className="flex-1 overflow-auto !bg-slate-50 px-3 py-4">
          {children}
        </Content>
      </Layout>
    );
  }

  // 桌面端：保持原有布局不变
  return (
    <Layout className={`admin-light-shell ${ADMIN_LAYOUT_HEIGHT} !bg-slate-50 text-slate-950`}>
      <AdminSidebar
        title="管理后台"
        shortTitle="后台"
        items={menuItems}
        selectedKeys={selectedMenuKeys}
        onMenuClick={handleMenuClick}
        isMobile={isMobile}
        drawerOpen={drawerOpen}
        onDrawerOpenChange={setDrawerOpen}
        collapsed={sidebarCollapsed}
        onCollapsedChange={setSidebarCollapsed}
        width={ADMIN_SIDEBAR_WIDTH}
      />
      <Layout
        className="h-full min-w-0 !bg-slate-50 transition-[margin-left] duration-200"
        style={{ marginLeft: desktopSidebarWidth }}
      >
        <Content className="h-full min-w-0 overflow-hidden !bg-slate-50 p-4 lg:p-6">
          {children}
        </Content>
      </Layout>
    </Layout>
  );
}
