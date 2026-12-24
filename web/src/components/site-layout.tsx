import { HomeLayout } from 'fumadocs-ui/layouts/home';
import type { ReactNode } from 'react';
import { Footer } from '@/components/parts';
import type { Language } from '@/lib/language';
import { baseOptions, siteLinks } from '@/lib/layout.shared';

export function SiteLayout({ language, children }: { language: Language; children: ReactNode }) {
  return (
    <HomeLayout {...baseOptions(language)} links={siteLinks(language)}>
      <div className="site">
        {children}
        <Footer language={language} />
      </div>
    </HomeLayout>
  );
}
