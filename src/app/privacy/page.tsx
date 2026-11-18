import type { Metadata } from 'next';
import Link from 'next/link';
import { PolicyPage, PolicySection } from '@/components/policy/PolicyPage';
import type { PolicySectionLink } from '@/components/policy/PolicyNavigation';

export const metadata: Metadata = {
  title: '隐私政策 - NNNNzs',
  description: '了解 NNNNzs 如何使用账号、通知、统计与广告相关数据，以及你可以行使的控制权。',
  alternates: { canonical: '/privacy' },
  robots: { index: true, follow: true },
};

const sections: PolicySectionLink[] = [
  { id: 'analytics-and-ads', title: '访问统计与广告' },
  { id: 'retention', title: '数据保存期限' },
  { id: 'notification-data', title: '通知数据' },
  { id: 'your-controls', title: '你的控制权' },
  { id: 'contact', title: '联系渠道' },
];

export default function PrivacyPage() {
  return (
    <PolicyPage
      kind="privacy"
      title="隐私政策"
      description={metadata.description as string}
      updatedAt="2026 年 10 月 28 日"
      intro="本站仅为账号、评论互动、站内通知和可选邮件提醒处理必要的昵称、头像、邮箱及 GitHub 授权资料。GitHub 邮箱只在本地邮箱为空时同步，不会覆盖你手动填写的地址。"
      sections={sections}
    >
      <PolicySection id="analytics-and-ads" title="访问统计与广告">
        <p>本站使用 Google Analytics 4（GA4）、Google Tag Manager 和百度统计了解页面访问和站内使用趋势，并使用 Google AdSense 展示广告。Google 及其合作伙伴可能使用 Cookie、本地存储或类似技术，根据你此前访问本站或其他网站的情况投放、衡量和限制广告。</p>
        <p>首页展示 GA4 提供的累计页面浏览次数与统计区间内去重用户数，服务端只读取汇总报表，不为此另建访客身份档案或关联聊天记录。浏览器拦截、Cookie 设置和数据处理延迟会影响统计结果，访客数不等同于实名人数。</p>
        <h3 className="mb-1 mt-6 font-serif text-lg font-semibold text-[#35443b] dark:text-[#dce9e6]">第三方 Cookie 与 DART Cookie</h3>
        <p>Google 等第三方广告供应商可能根据你此前访问本站或其他网站的情况，使用广告 Cookie 投放广告。Google 对广告 Cookie 的使用，使 Google 及其合作伙伴能够根据这些访问记录展示广告。AdSense 使用的第三方广告 Cookie 可能关联 doubleclick.net、google.com 等域名；一些旧资料将 DoubleClick 广告 Cookie 称为 DART Cookie。本站无法读取这些第三方 Cookie 的内容。</p>
        <p>若本站启用其他第三方广告供应商或广告网络，它们也可能使用 Cookie 投放广告；可通过广告中的供应商信息进入其网站，了解各自的数据处理与退出方式。你可以访问 <a href="https://adssettings.google.com/" target="_blank" rel="noopener noreferrer">Google 广告设置</a>关闭 Google 个性化广告，也可以通过 <a href="https://www.aboutads.info/choices/" target="_blank" rel="noopener noreferrer">AboutAds</a>管理部分其他第三方供应商的个性化广告选择。浏览器设置也可用于清除或阻止 Cookie，但这可能影响部分功能。</p>
      </PolicySection>

      <PolicySection id="retention" title="数据保存期限">
        <p>账号资料在账号持续使用期间保存；评论及其必要关联信息在内容保留期间保存。评论通知保留 180 天，邮件投递审计保留 90 天。GA4 与广告服务的数据保存由相应服务商依据其政策和本站配置处理。</p>
      </PolicySection>

      <PolicySection id="notification-data" title="通知数据">
        <p>评论通知只保存事件摘要、关联文章和评论标识以及阅读状态，保留 180 天。邮件投递审计不保存评论正文，保留 90 天。</p>
      </PolicySection>

      <PolicySection id="your-controls" title="你的控制权">
        <p>你可以在<Link href="/c/user/info">个人设置</Link>关闭站内或邮件通知；每封通知邮件也提供对应类型的一键退订链接。你还可以请求查询、更正或删除由本站直接保存的个人资料。</p>
      </PolicySection>

      <PolicySection id="contact" title="联系渠道">
        <p>如对隐私、数据或广告设置有疑问，请发送邮件至 <a href="mailto:nnnnzs@vip.qq.com">nnnnzs@vip.qq.com</a>，或查看<Link href="/contact">联系方式</Link>。</p>
        <p>另请阅读<Link href="/notification-policy">通知策略</Link>与<Link href="/terms">免责声明和服务条款</Link>。</p>
      </PolicySection>
    </PolicyPage>
  );
}
