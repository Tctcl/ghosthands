import { StatusList } from '@/components/status-list';
import type { Language } from '@/lib/language';
import { repoUrl } from '@/lib/shared';

const texts = {
  en: {
    title: 'What works today',
    lead: 'Green ran on the device named under it. Amber is written but nobody has confirmed it on real hardware, so expect problems. Grey isn\'t built and has no date.',
    wrong: 'Something wrong here?', issue: 'Open an issue on GitHub',
  },
  de: {
    title: 'Was heute läuft',
    lead: 'Grün lief auf dem Gerät, das darunter steht. Gelb ist gebaut, aber noch nicht auf echten Geräten bestätigt, da kann es haken. Grau gibt es noch nicht, und es hat kein Datum.',
    wrong: 'Stimmt etwas nicht?', issue: 'Sag uns auf GitHub Bescheid',
  },
};

export function StatusContent({ language }: { language: Language }) {
  const text = texts[language];
  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>{text.title}</h1>
        <p className="lead">{text.lead}</p>
      </header>
      <StatusList language={language} />
      <p>{text.wrong} <a href={`${repoUrl}/issues`}>{text.issue}</a>.</p>
    </div>
  );
}
