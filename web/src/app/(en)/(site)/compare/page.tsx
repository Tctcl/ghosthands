import type { Metadata } from 'next';
import { CompareContent } from '@/components/pages/compare';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Compared with scrcpy, Escrcpy, Vysor and Phone Link',
  description: 'Ghosthands next to scrcpy, Escrcpy, QtScrcpy, Pinky, Vysor, Phone Link, DroidCam and others, feature by feature, with sources. Including where they are better.',
  alternates: alternates('en', '/compare/'),
};

export default function Page() {
  return <CompareContent language="en" />;
}
