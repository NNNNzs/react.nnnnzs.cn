import type { Metadata } from 'next';
import Link from 'next/link';
import { PolicyPage, PolicySection } from '@/components/policy/PolicyPage';
import type { PolicySectionLink } from '@/components/policy/PolicyNavigation';

export const metadata: Metadata = {
  title: '通知策略 - NNNNzs',
  description: '了解 NNNNzs 站内通知与邮件提醒的触发条件、投递方式和关闭方法。',
  alternates: { canonical: '/notification-policy' },
  robots: { index: true, follow: true },
};

const sections: PolicySectionLink[] = [
  { id: 'notification-events', title: '通知触发' },
  { id: 'email-reminders', title: '邮件提醒' },
  { id: 'notification-settings', title: '通知设置' },
];

export default function NotificationPolicyPage() {
  return (
    <PolicyPage
      kind="notifications"
      title="通知策略"
      description={metadata.description as string}
      sections={sections}
    >
      <PolicySection id="notification-events" title="通知触发">
        <p>当你的文章收到评论，或你的评论收到直接回复时，系统会默认创建一条站内通知。站内通知是主要收件箱，邮件只是额外提醒。</p>
      </PolicySection>

      <PolicySection id="email-reminders" title="邮件提醒">
        <p>如果对应邮件通知已开启且账号存在邮箱，系统会发送包含评论者昵称、文章标题、摘要与站内链接的邮件。邮件发送失败不会影响评论发布，也不会移除站内通知。</p>
      </PolicySection>

      <PolicySection id="notification-settings" title="通知设置">
        <p>你可以在<Link href="/c/user/info">个人设置</Link>分别关闭文章评论和评论回复的站内或邮件通知。</p>
      </PolicySection>
    </PolicyPage>
  );
}
