import Link from 'next/link';
import { CompareAll, CompareOne } from '@/components/compare';
import { readComparison } from '@/lib/compare';
import { localPath, type Language } from '@/lib/language';
import { repoUrl } from '@/lib/shared';

const texts = {
  en: {
    title: 'Which one should you use?',
    lead: 'Pick a tool to see it next to Ghosthands. We are strict with ourselves: Ghosthands is an alpha, and what hasn\'t been tested on a real phone only counts as partial.',
    all: 'All of them at a glance',
    key: 'Partial means limited, only on some systems, or built but not yet tested. No means we didn\'t find it in the tool\'s own documentation.',
    elseTitle: 'Pick something else if',
    others: [
      ['you only want the screen in a window:', 'scrcpy is smaller and has more video options.'],
      ['you want scrcpy with buttons, today:', 'Escrcpy and QtScrcpy have been around for years.'],
      ['you want an agent on an iPhone:', 'Pinky does that. Ghosthands doesn\'t.'],
      ['you have Windows 11 and want calls and messages on your PC:', 'Phone Link is already there.'],
      ['you use a Mac:', 'there is no Ghosthands for macOS.'],
    ],
    facts: 'Facts come from each tool\'s official documentation, checked on 21 and 23 December 2026.', sources: 'See the sources', sourcesId: 'sources', or: ', or ', wrong: 'tell us what is wrong',
  },
  de: {
    title: 'Welches Programm passt zu dir?',
    lead: 'Wähle ein Programm und sieh es neben Ghosthands. Mit uns selbst sind wir streng: Ghosthands ist eine Alpha, und was noch nicht auf einem echten Handy getestet ist, zählt nur als teilweise.',
    all: 'Alle auf einen Blick',
    key: 'Teilweise heißt: eingeschränkt, nur auf manchen Systemen oder gebaut, aber noch nicht getestet. Nein heißt: In der eigenen Dokumentation des Programms haben wir es nicht gefunden.',
    elseTitle: 'Nimm etwas anderes, wenn',
    others: [
      ['du nur den Bildschirm in einem Fenster willst:', 'scrcpy ist kleiner und hat mehr Video-Optionen.'],
      ['du scrcpy mit Knöpfen willst, und zwar heute:', 'Escrcpy und QtScrcpy gibt es schon seit Jahren.'],
      ['ein Agent ein iPhone bedienen soll:', 'Pinky kann das, Ghosthands nicht.'],
      ['du Windows 11 hast und Anrufe und Nachrichten am PC willst:', 'Der Smartphone-Link (Phone Link) ist schon da.'],
      ['du einen Mac nutzt:', 'Ghosthands gibt es nicht für macOS.'],
    ],
    facts: 'Die Angaben stammen aus der offiziellen Dokumentation der Programme, geprüft am 21. und 23. Dezember 2026.', sources: 'Zu den Quellen', sourcesId: 'quellen', or: ' oder ', wrong: 'sag uns, was nicht stimmt',
  },
};

export function CompareContent({ language }: { language: Language }) {
  const text = texts[language];
  const comparison = readComparison(language);
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>{text.title}</h1>
        <p className="lead">{text.lead}</p>
      </header>
      <CompareOne {...comparison} language={language} />
      <section>
        <h2>{text.all}</h2>
        <CompareAll {...comparison} language={language} />
        <p className="fine">{text.key}</p>
      </section>
      <section>
        <h2>{text.elseTitle}</h2>
        <ul className="plain">
          {text.others.map(([when, then]) => <li key={when}><strong>{when}</strong> {then}</li>)}
        </ul>
      </section>
      <p>{text.facts} <Link href={localPath(language, `/docs/compared-with-scrcpy/#${text.sourcesId}`)}>{text.sources}</Link>{text.or}<a href={`${repoUrl}/issues`}>{text.wrong}</a>.</p>
    </div>
  );
}
