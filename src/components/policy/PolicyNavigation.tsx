'use client';

import { useEffect, useState, type MouseEvent } from 'react';

export interface PolicySectionLink {
  id: string;
  title: string;
}

interface PolicyNavigationProps {
  sections: PolicySectionLink[];
}

function SectionLinks({
  sections,
  activeSection,
  onNavigate,
}: PolicyNavigationProps & {
  activeSection: string;
  onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  return (
    <ol className="relative m-0 list-none space-y-1 p-0 before:absolute before:top-3 before:bottom-3 before:left-[7px] before:w-px before:bg-[#c9d2c5] dark:before:bg-[#24413f]">
      {sections.map((section) => {
        const isActive = activeSection === section.id;
        return (
          <li key={section.id} className="relative">
            <a
              href={`#${section.id}`}
              aria-current={isActive ? 'location' : undefined}
              onClick={onNavigate}
              className={`group flex min-h-10 items-center gap-3 rounded-lg px-2 py-2 text-sm leading-5 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65806a] dark:focus-visible:outline-[#72e0d0] ${
                isActive
                  ? 'bg-[#e9ede5] font-medium text-[#283a30] dark:bg-[#112827] dark:text-[#c5fff3]'
                  : 'text-[#647169] hover:bg-black/[0.035] hover:text-[#283a30] dark:text-[#a0b2b5] dark:hover:bg-white/[0.045] dark:hover:text-[#e8f4f2]'
              }`}
            >
              <span
                aria-hidden="true"
                className={`relative z-10 h-[7px] w-[7px] shrink-0 rounded-full ring-[3px] ring-[#f8f6ef] dark:ring-[#0b1118] ${
                  isActive
                    ? 'bg-[#70846f] dark:bg-[#72e0d0]'
                    : 'bg-[#b2bdb0] dark:bg-[#35514f]'
                }`}
              />
              <span>{section.title}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
}

export function PolicyNavigation({ sections }: PolicyNavigationProps) {
  const [activeSection, setActiveSection] = useState(sections[0]?.id ?? '');

  useEffect(() => {
    const headings = sections
      .map(({ id }) => document.getElementById(id))
      .filter((heading): heading is HTMLElement => heading !== null);

    if (!headings.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible[0]?.target.id) setActiveSection(visible[0].target.id);
      },
      { rootMargin: '-18% 0px -68% 0px', threshold: 0 },
    );

    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [sections]);

  return (
    <>
      <details className="group mb-6 rounded-xl border border-[#e3dfd3] bg-[#fbfaf6] shadow-[0_8px_24px_-22px_rgba(38,50,56,.35)] dark:border-[#24333a] dark:bg-[#101a20] lg:hidden">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-4 py-3.5 text-sm font-semibold text-[#293a32] marker:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#65806a] dark:text-[#e5efed] dark:focus-visible:outline-[#72e0d0] [&::-webkit-details-marker]:hidden">
          <span className="flex items-center gap-2.5">
            <span className="h-4 w-[3px] rounded-full bg-[#849580] dark:bg-[#72e0d0]" />
            章节目录
            <span className="font-normal text-[#849087] dark:text-[#819596]">{sections.length} 个章节</span>
          </span>
          <svg
            aria-hidden="true"
            className="h-4 w-4 transition-transform group-open:rotate-180"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </summary>
        <div className="border-t border-[#e9e5db] px-3 py-3 dark:border-[#24333a]">
          <SectionLinks
            sections={sections}
            activeSection={activeSection}
            onNavigate={(event) => {
              const details = event.currentTarget.closest('details');
              if (details) details.open = false;
            }}
          />
        </div>
      </details>

      <aside className="hidden self-start lg:sticky lg:top-28 lg:block">
        <div className="mb-4 flex items-center gap-2.5">
          <span className="h-4 w-[3px] rounded-full bg-[#849580] dark:bg-[#72e0d0]" />
          <h2 className="m-0 text-sm font-semibold tracking-wide text-[#35443b] dark:text-[#d8e7e4]">章节目录</h2>
        </div>
        <SectionLinks sections={sections} activeSection={activeSection} />
        <p className="mt-5 border-t border-[#e4e0d6] pt-3 text-xs leading-5 text-[#89928a] dark:border-[#25343a] dark:text-[#839596]">
          选择章节，继续阅读
        </p>
      </aside>
    </>
  );
}
