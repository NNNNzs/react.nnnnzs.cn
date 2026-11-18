import Link from 'next/link';
import type { ReactNode } from 'react';
import { PolicyNavigation, type PolicySectionLink } from './PolicyNavigation';

export type PolicyPageKind = 'privacy' | 'notifications' | 'terms';

interface PolicyPageProps {
  kind: PolicyPageKind;
  title: string;
  description: string;
  updatedAt?: string;
  intro?: ReactNode;
  sections: PolicySectionLink[];
  children: ReactNode;
}

interface PolicySectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

export function PolicySection({ id, title, children }: PolicySectionProps) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-28 border-b border-[#e2e2d9] pb-7 pt-1 last:border-b-0 dark:border-[#25363b] sm:pb-8"
    >
      <h2
        id={`${id}-heading`}
        className="mb-4 flex items-start gap-3 font-serif text-[1.3rem] leading-snug tracking-[-0.025em] text-[#293831] dark:text-[#e5efec] sm:text-2xl"
      >
        <span aria-hidden="true" className="mt-[0.38em] h-4 w-[3px] shrink-0 rounded-full bg-[#8b9a83] dark:bg-[#72e0d0]" />
        {title}
      </h2>
      <div className="space-y-4 pl-0.5 text-[15px] leading-[1.95] text-[#56625b] dark:text-[#bdccca] sm:pl-4 sm:text-base sm:leading-8 [&_a]:font-medium [&_a]:text-[#59745c] [&_a]:underline [&_a]:decoration-[#b5c2b1] [&_a]:underline-offset-4 [&_a:hover]:text-[#344e37] [&_strong]:font-semibold [&_strong]:text-[#39463d] dark:[&_a]:text-[#8de8d8] dark:[&_a]:decoration-[#41645f] dark:[&_a:hover]:text-[#c6fff3] dark:[&_strong]:text-[#e0ebe8]">
        {children}
      </div>
    </section>
  );
}

const pageKindCopy: Record<PolicyPageKind, { label: string; code: string }> = {
  privacy: { label: '个人信息与隐私', code: 'PRIVACY' },
  notifications: { label: '站内消息与邮件', code: 'NOTIFICATIONS' },
  terms: { label: '内容与服务约定', code: 'TERMS' },
};

const relatedPages: Array<{
  href: string;
  title: string;
  description: string;
  kind: PolicyPageKind;
}> = [
  {
    href: '/privacy',
    title: '隐私政策',
    description: '数据使用、保存方式与个人控制权',
    kind: 'privacy',
  },
  {
    href: '/notification-policy',
    title: '通知策略',
    description: '通知触发、邮件提醒与关闭方式',
    kind: 'notifications',
  },
  {
    href: '/terms',
    title: '免责声明与服务条款',
    description: '内容用途、版权引用与服务规则',
    kind: 'terms',
  },
];

function PageMark({ kind }: { kind: PolicyPageKind }) {
  if (kind === 'privacy') {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 120" fill="none" className="h-24 w-24 sm:h-32 sm:w-32">
        <path d="M60 10 99 25v29c0 27-16 44-39 56C37 98 21 81 21 54V25l39-15Z" stroke="currentColor" strokeWidth="1.25" />
        <path d="M60 21 88 32v22c0 19-10 32-28 42-18-10-28-23-28-42V32l28-11Z" stroke="currentColor" strokeWidth=".8" opacity=".55" />
        <circle cx="60" cy="54" r="8" fill="currentColor" opacity=".82" />
        <path d="M56 59v13h8V59" fill="currentColor" opacity=".82" />
        <circle cx="13" cy="43" r="2" fill="currentColor" opacity=".55" />
        <circle cx="9" cy="58" r="1.5" fill="currentColor" opacity=".35" />
        <circle cx="17" cy="72" r="1.5" fill="currentColor" opacity=".4" />
      </svg>
    );
  }

  if (kind === 'notifications') {
    return (
      <svg aria-hidden="true" viewBox="0 0 120 120" fill="none" className="h-24 w-24 sm:h-32 sm:w-32">
        <path d="M34 78h52l-7-10V48c0-12-7-21-19-21S41 36 41 48v20l-7 10Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="M52 86c2 7 5 10 8 10s7-3 9-10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M60 20v-7M26 42l-8-4M94 42l8-4" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" />
        <path d="M18 57H8M112 57h-10" stroke="currentColor" strokeWidth="1" opacity=".6" />
        <circle cx="60" cy="53" r="2" fill="currentColor" opacity=".55" />
      </svg>
    );
  }

  return (
    <svg aria-hidden="true" viewBox="0 0 120 120" fill="none" className="h-24 w-24 sm:h-32 sm:w-32">
      <path d="M30 14h41l20 20v69H30V14Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
      <path d="M71 15v20h19M43 51h35M43 63h35M43 75h24" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="83" cy="88" r="17" fill="currentColor" fillOpacity=".1" stroke="currentColor" strokeWidth="1.2" />
      <path d="m77 88 4 4 8-9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function PolicyPage({
  kind,
  title,
  description,
  updatedAt,
  intro,
  sections,
  children,
}: PolicyPageProps) {
  const kindCopy = pageKindCopy[kind];
  const otherPages = relatedPages.filter((page) => page.kind !== kind);

  return (
    <main className="relative isolate mx-auto min-h-[calc(100vh-var(--header-height))] max-w-[1320px] overflow-hidden px-4 pb-16 pt-7 sm:px-6 sm:pt-10 lg:px-8 lg:pb-24 lg:pt-14">
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-4 top-7 -z-10 h-[290px] rounded-[28px] bg-[radial-gradient(ellipse_at_82%_32%,rgba(150,163,151,.13),transparent_42%),linear-gradient(180deg,rgba(255,253,248,.78),rgba(255,253,248,0))] dark:bg-[radial-gradient(ellipse_at_82%_32%,rgba(114,224,208,.11),transparent_42%),linear-gradient(180deg,rgba(16,26,32,.8),rgba(16,26,32,0))] sm:inset-x-6 sm:top-10 lg:inset-x-8 lg:top-14" />

      <header className="relative border-b border-[#d9ded4] pb-7 dark:border-[#24353a] sm:pb-9 lg:pb-10">
        <div className="absolute right-0 top-1 hidden text-[#82917f]/70 dark:text-[#72e0d0]/60 md:block">
          <PageMark kind={kind} />
        </div>

        <div className="relative z-10 max-w-3xl md:pr-36">
          <div className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-medium uppercase tracking-[0.16em] text-[#78847b] dark:text-[#84a4a1]">
            <span>NNNNzs</span>
            <span aria-hidden="true" className="text-[#b3bbae] dark:text-[#3f6964]">/</span>
            <span>站点说明档案</span>
            <span aria-hidden="true" className="text-[#b3bbae] dark:text-[#3f6964]">/</span>
            <span>{kindCopy.code}</span>
          </div>

          <p className="mb-2 text-sm font-medium tracking-wide text-[#778979] dark:text-[#72e0d0]">{kindCopy.label}</p>
          <h1 className="m-0 max-w-3xl font-serif text-[2.35rem] leading-[1.13] tracking-[-0.045em] text-[#263238] dark:text-[#edf4f1] sm:text-5xl lg:text-[3.5rem]">
            {title}
          </h1>
          <p className="mb-0 mt-4 max-w-2xl text-[15px] leading-7 text-[#65716b] dark:text-[#b2c2c1] sm:text-base sm:leading-8">
            {description}
          </p>

          {updatedAt ? (
            <div className="mt-5 inline-flex flex-wrap items-center gap-x-2 gap-y-1 rounded-full border border-[#e2e2d8] bg-[#fbfaf6]/90 px-3.5 py-1.5 text-xs leading-5 text-[#737e76] dark:border-[#2a3b40] dark:bg-[#101a20]/90 dark:text-[#a2b4b3]">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-[#83937e] dark:bg-[#72e0d0]" />
              <span>更新日期：{updatedAt}</span>
            </div>
          ) : null}
        </div>

        <div className="mt-7 flex flex-col gap-3 border-t border-[#e1e3da] pt-4 dark:border-[#24353a] sm:flex-row sm:items-start sm:gap-5 lg:mt-8">
          <span className="inline-flex shrink-0 items-center gap-2 text-xs font-semibold tracking-wide text-[#65735f] dark:text-[#93e9db]">
            <span className="h-4 w-[3px] rounded-full bg-[#86967f] dark:bg-[#72e0d0]" />
            本页要点
          </span>
          <div className="flex flex-wrap gap-x-2 gap-y-2 text-xs leading-5 text-[#68736c] dark:text-[#a8b9b8]">
            {sections.map((section, index) => (
              <span key={section.id} className="inline-flex items-center gap-2">
                <a className="rounded-sm underline decoration-[#b5c0b2] underline-offset-4 hover:text-[#35483a] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65806a] dark:decoration-[#496a66] dark:hover:text-[#c9fff3] dark:focus-visible:outline-[#72e0d0]" href={`#${section.id}`}>
                  {section.title}
                </a>
                {index < sections.length - 1 ? <span aria-hidden="true" className="text-[#aeb8ad] dark:text-[#42605d]">/</span> : null}
              </span>
            ))}
          </div>
        </div>
      </header>

      <div className="mx-auto mt-7 grid max-w-6xl gap-5 sm:mt-9 lg:grid-cols-[190px_minmax(0,760px)] lg:justify-between lg:gap-12">
        <PolicyNavigation sections={sections} />

        <article className="policy-content min-w-0 max-w-3xl text-[15px] leading-[1.9] text-[#39443e] dark:text-[#d0ddda] sm:text-base sm:leading-[2]">
          {intro ? (
            <p className="mb-8 rounded-r-xl border-l-2 border-[#91a08a] bg-[#f1f2eb]/80 px-4 py-3.5 text-[15px] leading-7 text-[#4d5b51] dark:border-[#72e0d0] dark:bg-[#11201f]/80 dark:text-[#c2d2ce] sm:px-5 sm:py-4 sm:text-base sm:leading-8">
              {intro}
            </p>
          ) : null}
          {children}
        </article>
      </div>

      <footer className="mx-auto mt-14 max-w-6xl border-t border-[#d9ded4] pt-6 dark:border-[#24353a] sm:mt-16 sm:pt-8">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="h-4 w-[3px] rounded-full bg-[#849580] dark:bg-[#72e0d0]" />
          <h2 className="m-0 text-sm font-semibold tracking-wide text-[#35443b] dark:text-[#d8e7e4]">其他站点说明</h2>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {otherPages.map((page) => (
            <Link
              key={page.href}
              href={page.href}
              className="group flex items-center justify-between gap-4 rounded-xl border border-[#e3e0d6] bg-[#fbfaf6]/75 px-4 py-3.5 transition-colors hover:border-[#b9c5b4] hover:bg-[#f5f4ec] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65806a] dark:border-[#26383e] dark:bg-[#101a20]/70 dark:hover:border-[#3c6660] dark:hover:bg-[#122226] dark:focus-visible:outline-[#72e0d0]"
            >
              <span>
                <span className="block text-sm font-medium text-[#35443b] group-hover:text-[#526a53] dark:text-[#e0ebe8] dark:group-hover:text-[#9cf1e3]">{page.title}</span>
                <span className="mt-0.5 block text-xs leading-5 text-[#849087] dark:text-[#91a5a4]">{page.description}</span>
              </span>
              <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-[#8a9986] transition-transform group-hover:translate-x-0.5 dark:text-[#72e0d0]" viewBox="0 0 20 20" fill="none">
                <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          ))}
        </div>
      </footer>
    </main>
  );
}
