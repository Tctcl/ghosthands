import { HomeLayout } from 'fumadocs-ui/layouts/home';
import type { ReactNode } from 'react';
import { FooterDe } from '@/components/parts';
import { baseOptions, siteLinksDe } from '@/lib/layout.shared';

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <HomeLayout {...baseOptions()} links={siteLinksDe ?? []}>
      <div className="site">
        {children}
        <FooterDe />
      </div>
    </HomeLayout>
  );
}
