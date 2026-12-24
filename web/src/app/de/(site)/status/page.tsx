import type { Metadata } from 'next';
import { StatusContent } from '@/components/pages/status';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Was läuft: getestete Funktionen und Handys',
  description: 'Was in Ghosthands heute auf welchem Handy läuft, was gebaut, aber noch nicht getestet ist, und was geplant ist.',
  alternates: alternates('de', '/status/'),
};

export default function Page() {
  return <StatusContent language="de" />;
}
