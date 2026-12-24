import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { DemoVideo, WebcamVideo } from '@/components/demo-video';
import { Placeholder, StatusChip } from '@/components/parts';
import { PatchDemo } from '@/components/patch-demo';
import { useCasesIn, useCaseTitle } from '@/data/local';
import { alternates, localPath, type Language } from '@/lib/language';

const texts = {
  en: { how: 'How it goes', plan: 'How it should go', know: 'Good to know', docs: 'Docs', next: 'Next' },
  de: { how: 'So geht\'s', plan: 'So soll es gehen', know: 'Gut zu wissen', docs: 'Doku', next: 'Weiter' },
};

function find(language: Language, slug: string) {
  const item = useCasesIn(language).find((candidate) => candidate.slug === slug);
  if (!item) notFound();
  return item;
}

export function useCaseMetadata(language: Language, slug: string): Metadata {
  const item = find(language, slug);
  return { title: useCaseTitle(language, item), description: item.lead, alternates: alternates(language, `/${item.slug}/`) };
}

export function UseCaseContent({ language, slug }: { language: Language; slug: string }) {
  const text = texts[language];
  const useCases = useCasesIn(language);
  const item = find(language, slug);
  const next = useCases[(useCases.indexOf(item) + 1) % useCases.length];

  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>{item.title}</h1>
        <p className="lead">{item.lead}</p>
      </header>
      <p className="notice"><StatusChip status={item.status} language={language} /> {item.statusNote}</p>
      {item.demo === 'camera' && <WebcamVideo language={language} />}
      {item.demo === 'sound' && <PatchDemo language={language} />}
      {item.video && <DemoVideo name={item.video} label={item.shot} language={language} />}
      {!item.demo && !item.video && <Placeholder shot={item.shot} language={language} />}

      <section className="points">
        {item.points.map((point) => (
          <div key={point.title}>
            <h2>{point.title}</h2>
            <p>{point.text}</p>
          </div>
        ))}
      </section>

      <div className="split">
        <section>
          <h2>{item.status === 'planned' ? text.plan : text.how}</h2>
          <ol className="steps">{item.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </section>
        <section>
          <h2>{text.know}</h2>
          <ul className="limits">{item.limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
        </section>
      </div>

      {item.demo === 'sound' && <Placeholder shot={item.shot} language={language} />}

      <p className="row">
        {item.docs.map((doc) => <Link className="btn" key={doc.href} href={doc.href}>{text.docs}: {doc.label}</Link>)}
        {next && <Link href={localPath(language, `/${next.slug}/`)}>{text.next}: {next.nav}</Link>}
      </p>
    </div>
  );
}
