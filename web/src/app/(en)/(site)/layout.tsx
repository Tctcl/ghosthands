import { HomeLayout } from 'fumadocs-ui/layouts/home';
import type { ReactNode } from 'react';
import { Footer } from '@/components/parts';
import { baseOptions, siteLinks } from '@/lib/layout.shared';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <HomeLayout {...baseOptions()} links={siteLinks ?? []}>
      <div className="site">
        {children}
        <Footer />
      </div>
    </HomeLayout>
  );
}
