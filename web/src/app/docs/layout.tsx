import type { ReactNode } from 'react';
import { DocsShell } from '@/components/docs';

export default function Layout({ children }: { children: ReactNode }) {
  return <DocsShell language="en">{children}</DocsShell>;
}
