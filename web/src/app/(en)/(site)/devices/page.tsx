import type { Metadata } from 'next';
import { DevicesContent } from '@/components/pages/devices';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Supported phones and devices',
  description: 'Which devices Ghosthands works with today, which phones were tested, and what comes later.',
  alternates: alternates('en', '/devices/'),
};

export default function Page() {
  return <DevicesContent language="en" />;
}
