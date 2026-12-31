// Puts the German words onto the English entries. Throws at build time when one is missing.
import { areas, devices, features, phones, statusLabel, type Device, type Feature, type Phone, type Status } from './features';
import { areasDe, devicesDe, featuresDe, phoneWordsDe, statusLabelDe, testedOnDe } from './features.de';
import { more } from './more';
import { moreDe } from './more.de';
import { pageTitles } from './seo';
import { useCases, type UseCase } from './use-cases';
import { useCasesDe } from './use-cases.de';
import type { Language } from '@/lib/language';

function word<T>(words: Record<string, T>, key: string): T {
  const found = words[key];
  if (found === undefined) throw new Error(`No German text for "${key}"`);
  return found;
}

const useCasesGerman: UseCase[] = useCases.map((item) => {
  const { search: _, docs, ...words } = word(useCasesDe, item.slug);
  if (docs.length !== item.docs.length || words.points.length !== item.points.length || words.limits.length !== item.limits.length || words.steps.length !== item.steps.length) {
    throw new Error(`German use case "${item.slug}" has a different number of texts than the English one`);
  }
  return { ...item, ...words, docs: item.docs.map((doc, index) => ({ label: docs[index] ?? doc.label, href: `/de${doc.href}` })) };
});
const featuresGerman = features.map((feature): Feature => {
  const [short, name] = word(featuresDe, feature.short);
  return { ...feature, short, name, ...(feature.on && { on: testedOnDe[feature.on] ?? feature.on.replace('Android emulator', 'Android-Emulator') }) };
});
const phonesGerman = phones.map((phone): Phone => ({ ...phone, connection: word(phoneWordsDe, phone.connection), worked: phone.worked.map((item) => word(phoneWordsDe, item)) }));
const devicesGerman = devices.map((device): Device => ({ ...device, ...devicesDe[device.kind] }));

export const useCasesIn = (language: Language) => (language === 'de' ? useCasesGerman : useCases);
export const featuresIn = (language: Language) => (language === 'de' ? featuresGerman : features);
export const phonesIn = (language: Language) => (language === 'de' ? phonesGerman : phones);
export const devicesIn = (language: Language) => (language === 'de' ? devicesGerman : devices);
export const moreIn = (language: Language) => (language === 'de' ? moreDe : more);
export const areasIn = (language: Language) => areas.map((area) => ({ area, label: language === 'de' ? areasDe[area] : area }));
export const statusLabelIn = (language: Language): Record<Status, string> => (language === 'de' ? statusLabelDe : statusLabel);
export const useCaseTitle = (language: Language, item: UseCase) => (language === 'de' ? useCasesDe[item.slug]?.search : pageTitles[item.slug]) ?? item.nav;
