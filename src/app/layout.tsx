import type { Metadata } from "next";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { App, ConfigProvider } from "antd";
import zhCN from "antd/locale/zh_CN";
import { AuthProvider } from "@/contexts/AuthContext";
import { HeaderStyleProvider } from "@/contexts/HeaderStyleContext";
import { CurrentPostProvider } from "@/contexts/CurrentPostContext";
import { TaskNotificationProvider } from "@/contexts/TaskNotificationContext";
import { getAnalyticsConfig } from "@/lib/analytics-config";
import "./globals.css";
// import "./antd-fix.css";
import Header from "@/components/Header";
import DeployStatusIndicator from "@/components/DeployStatusIndicator";
import { SiteThirdParties } from "@/components/SiteThirdParties";
import { AntdAppFeedbackBridge } from "@/components/AntdAppFeedbackBridge";
import { AntdStyleProvider } from "@/components/AntdStyleProvider";
import { formatShanghaiDateTime } from "@/lib/date-time";
import { getSiteUrl } from "@/lib/site-url";
// 初始化向量化队列
import "@/lib/embedding-init";

export const metadata: Metadata = {
  metadataBase: new URL(getSiteUrl()),
  title: "NNNNzs",
  description: "Neon Nomad Navigating Night Zones",
  // favicon 由 Next metadata 渲染，保证 SSR HTML 里有原生 <link rel="icon">，
  // 便于爬虫直接收录。内联脚本与 useDarkMode 只更新其 href，绝不删除节点，
  // 避免 React reconciliation 时触发 "Cannot read properties of null (reading 'removeChild')"
  icons: {
    icon: "/favicon-light.png",
  },
  other: {
    "google-adsense-account": "ca-pub-6540786548340758",
  },
};
export const experimental = {
  scrollRestoration: true,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // 获取 GA4 配置
  const analyticsConfig = await getAnalyticsConfig();
  const renderedAt = new Date();

  return (
    <html
      lang="zh-CN"
      suppressHydrationWarning
    >
      <head>
        <meta
          name="next-rendered-at"
          content={formatShanghaiDateTime(renderedAt)}
          data-rendered-at-ms={renderedAt.getTime()}
          data-cache-scope="full-route"
        />
        <link rel="alternate" type="application/rss+xml" title="NNNNzs RSS Feed" href="/rss.xml" />
        <script dangerouslySetInnerHTML={{
          __html: `(function(){try{var t=localStorage.getItem("theme");var d=t==="dark"||(!t&&window.matchMedia("(prefers-color-scheme:dark)").matches);if(d)document.documentElement.classList.add("dark");else document.documentElement.classList.remove("dark");var h=(d?"/favicon-dark.png":"/favicon-light.png")+"?v=20260629-"+(d?"dark":"light");var links=Array.prototype.slice.call(document.querySelectorAll("link[rel~='icon']"));var byId=document.getElementById("theme-favicon");if(byId&&links.indexOf(byId)===-1){byId.rel="icon";links.push(byId)}if(links.length){links.forEach(function(l){if(!l.type)l.type="image/png";l.href=h});(byId||links[0]).id="theme-favicon"}else{var l=document.createElement("link");l.id="theme-favicon";l.rel="icon";l.type="image/png";l.href=h;document.head.appendChild(l)}}catch(e){}})();`,
        }} />
      </head>
      <AuthProvider>
        <CurrentPostProvider>
          <HeaderStyleProvider>
            <AntdRegistry>
              <AntdStyleProvider>
                <ConfigProvider
                  locale={zhCN}
                  theme={{
                    token: {
                      colorPrimary: "#1677ff",
                      borderRadius: 6,
                      fontSize: 14,
                      lineHeight: 1.5715,
                      controlHeight: 32,
                      controlHeightLG: 40,
                      controlHeightSM: 24,
                    },
                    components: {
                      Button: {
                        controlHeightLG: 40,
                        controlHeight: 32,
                        controlHeightSM: 24,
                      },
                      Input: {
                        controlHeightLG: 40,
                        controlHeight: 32,
                        controlHeightSM: 24,
                      },
                    },
                  }}
                >
                  <body className="antialiased" suppressHydrationWarning>
                    <App>
                      <AntdAppFeedbackBridge />
                      <TaskNotificationProvider>
                        <Header />
                        {children}
                        <DeployStatusIndicator />
                        <SiteThirdParties measurementId={analyticsConfig.measurementId} />
                      </TaskNotificationProvider>
                    </App>
                  </body>
                </ConfigProvider>
              </AntdStyleProvider>
            </AntdRegistry>
          </HeaderStyleProvider>
        </CurrentPostProvider>
      </AuthProvider>
    </html>
  );
}
