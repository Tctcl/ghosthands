'use client';
import { RootProvider } from 'fumadocs-ui/provider/next';
import type { ReactNode } from 'react';
import SearchDialog from '@/components/search';
import type { Language } from '@/lib/language';

const german = {
  'Search(search trigger)': 'Suchen',
  'Search(search dialog)': 'Suchen',
  'Open Search(search trigger)(aria-label)': 'Suche öffnen',
  'Close Search(search dialog)(aria-label)': 'Suche schließen',
  'No results found(search dialog)': 'Nichts gefunden',
  'Search failed(search dialog)': 'Die Suche hat nicht geklappt',
  'On this page(table of contents)': 'Auf dieser Seite',
  'No Headings(table of contents)': 'Keine Überschriften',
  'Next Page(pagination)': 'Nächste Seite',
  'Previous Page(pagination)': 'Vorherige Seite',
  'Toggle Menu(home layout header)(aria-label)': 'Menü öffnen oder schließen',
  'Toggle Theme(theme switcher)(aria-label)': 'Hell oder dunkel',
  'Light(theme switcher)(aria-label)': 'Hell',
  'Dark(theme switcher)(aria-label)': 'Dunkel',
  'System(theme switcher)(aria-label)': 'Wie das System',
  'Theme(site menu)': 'Farben',
  'Open Sidebar(sidebar)(aria-label)': 'Seitenleiste öffnen',
  'Close Sidebar(sidebar)(aria-label)': 'Seitenleiste schließen',
  'Open Sidebar(aria-label)': 'Seitenleiste öffnen',
  'Close Sidebar(aria-label)': 'Seitenleiste schließen',
  'Collapse Sidebar(sidebar)(aria-label)': 'Seitenleiste einklappen',
  'Show Sidebar(sidebar)': 'Seitenleiste zeigen',
  'Hide Sidebar(sidebar)': 'Seitenleiste ausblenden',
  'Skip to Content(skip link)': 'Zum Inhalt springen',
  'Copy Text(code block)(aria-label)': 'Text kopieren',
  'Copied Text(code block)(aria-label)': 'Text kopiert',
  'Copy Anchor Link(heading anchor)(aria-label)': 'Link zum Abschnitt kopieren',
  'Copied Anchor Link(heading anchor)(aria-label)': 'Link kopiert',
};

export function Provider({ language, children }: { language: Language; children: ReactNode }) {
  return (
    <RootProvider theme={{ defaultTheme: 'dark' }} search={{ SearchDialog }} {...(language === 'de' && { i18n: { locale: 'de', translations: german } })}>
      {children}
    </RootProvider>
  );
}
