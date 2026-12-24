import { moreIn } from '@/data/local';
import type { Language } from '@/lib/language';

export function More({ language = 'en' }: { language?: Language }) {
  return (
    <div className="more">
      {moreIn(language).map((group) => (
        <section key={group.title}>
          <h3>{group.title}</h3>
          <dl>
            {group.items.map((item) => (
              <div key={item.name}>
                <dt>{item.name}</dt>
                <dd>{item.text}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
