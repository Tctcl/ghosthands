import type { Metadata } from 'next';
import { DevicesContent } from '@/components/pages/devices';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Unterstützte Handys und Geräte',
  description: 'Mit welchen Geräten Ghosthands heute läuft, welche Handys getestet sind und was später kommt.',
  alternates: alternates('de', '/devices/'),
};

export default function Page() {
  return <DevicesContent language="de" />;
}
