import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { CameraDemo } from '@/components/camera-demo';
import { DemoVideo } from '@/components/demo-video';
import { Placeholder, StatusChip } from '@/components/parts';
import { PatchDemo } from '@/components/patch-demo';
import { useCases } from '@/data/use-cases';

type Props = { params: Promise<{ useCase: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return useCases.map((item) => ({ useCase: item.slug }));
}

async function find(params: Props['params']) {
  const { useCase } = await params;
  const item = useCases.find((candidate) => candidate.slug === useCase);
  if (!item) notFound();
  return item;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const item = await find(params);
  return { title: item.nav, description: item.lead, alternates: { canonical: `/${item.slug}/` } };
}

export default async function UseCasePage({ params }: Props) {
  const item = await find(params);
  const next = useCases[(useCases.indexOf(item) + 1) % useCases.length];

  return (
    <div className="wrap page">
      <header className="page__head">
        <h1>{item.title}</h1>
        <p className="lead">{item.lead}</p>
      </header>
      <p className="notice"><StatusChip status={item.status} /> {item.statusNote}</p>
      {item.demo === 'camera' && <CameraDemo />}
      {item.demo === 'sound' && <PatchDemo />}
      {item.video && <DemoVideo name={item.video} label={item.shot} />}
      {!item.demo && !item.video && <Placeholder shot={item.shot} />}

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
          <h2>How it goes</h2>
          <ol className="steps">{item.steps.map((step) => <li key={step}>{step}</li>)}</ol>
        </section>
        <section>
          <h2>Good to know</h2>
          <ul className="limits">{item.limits.map((limit) => <li key={limit}>{limit}</li>)}</ul>
        </section>
      </div>

      {item.demo && <Placeholder shot={item.shot} />}

      {item.demo === 'camera' && (
        <section>
          <h2>Next: your phone as a webcam</h2>
          <p className="lead">One phone camera in your call, your stream or your browser. This doesn&apos;t work yet.</p>
          <p className="row"><StatusChip status="planned" /></p>
          <DemoVideo name="webcam" label="Drawn animation: the ghost on camera while a voice chat turns into a streaming studio, a meeting and a browser call" caption="Animation of a planned feature, not a recording of the app." />
        </section>
      )}

      <p className="row">
        {item.docs.map((doc) => <Link className="btn" key={doc.href} href={doc.href}>Docs: {doc.label}</Link>)}
        {next && <Link href={`/${next.slug}/`}>Next: {next.nav}</Link>}
      </p>
    </div>
  );
}
