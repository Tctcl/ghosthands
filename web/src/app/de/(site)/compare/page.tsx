import type { Metadata } from 'next';
import { CompareContent } from '@/components/pages/compare';
import { alternates } from '@/lib/language';

export const metadata: Metadata = {
  title: 'Vergleich mit scrcpy, Escrcpy, Vysor und Smartphone-Link',
  description: 'Ghosthands neben scrcpy, Escrcpy, QtScrcpy, Pinky, Vysor, Smartphone-Link, DroidCam und anderen, Funktion für Funktion, mit Quellen. Auch da, wo die anderen besser sind.',
  alternates: alternates('de', '/compare/'),
};

export default function Page() {
  return <CompareContent language="de" />;
}
