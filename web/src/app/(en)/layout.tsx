import type { ReactNode } from 'react';
import { Root } from '@/components/root';

export { metadata, viewport } from '@/components/root';

export default function Layout({ children }: { children: ReactNode }) {
  return <Root language="en">{children}</Root>;
}
