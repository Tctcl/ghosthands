'use client';
import { useState } from 'react';
import type { DeviceKind } from '@/data/features';
import { devicesIn } from '@/data/local';
import type { Language } from '@/lib/language';
import { Hand } from './hand';

// Generic drawings on purpose: no real product shapes or logos.
const drawings: Record<DeviceKind, { w: number; h: number; art: React.ReactNode }> = {
  phone: {
    w: 136, h: 272,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="114" height="232" rx="20" />
        <rect className="dv-screen" x="9" y="9" width="100" height="218" rx="14" />
        <circle className="dv-body" cx="59" cy="20" r="3.5" />
        <rect className="dv-ui" x="21" y="42" width="52" height="8" rx="4" />
        <rect className="dv-ui dv-ui--soft" x="21" y="62" width="76" height="34" rx="9" />
        <rect className="dv-ui dv-ui--soft" x="21" y="104" width="76" height="34" rx="9" />
        <rect className="dv-ui dv-ui--key" x="21" y="170" width="76" height="26" rx="13" />
        <rect className="dv-ui dv-ui--soft" x="43" y="214" width="32" height="4" rx="2" />
      </>
    ),
  },
  browser: {
    w: 232, h: 168,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="228" height="164" rx="12" />
        <circle className="dv-part" cx="17" cy="17" r="3.5" /><circle className="dv-part" cx="30" cy="17" r="3.5" /><circle className="dv-part" cx="43" cy="17" r="3.5" />
        <rect className="dv-screen" x="58" y="9" width="160" height="16" rx="8" />
        <rect className="dv-screen" x="9" y="33" width="214" height="126" rx="6" />
        <rect className="dv-ui" x="24" y="48" width="84" height="8" rx="4" />
        <rect className="dv-ui dv-ui--soft" x="24" y="66" width="78" height="46" rx="8" />
        <rect className="dv-ui dv-ui--soft" x="112" y="66" width="96" height="46" rx="8" />
        <rect className="dv-ui dv-ui--key" x="24" y="124" width="84" height="22" rx="11" />
      </>
    ),
  },
  computer: {
    w: 256, h: 204,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="252" height="156" rx="12" />
        <rect className="dv-screen" x="9" y="9" width="238" height="142" rx="6" />
        <rect className="dv-ui dv-ui--soft" x="26" y="24" width="122" height="86" rx="7" />
        <rect className="dv-ui" x="36" y="34" width="52" height="7" rx="3.5" />
        <rect className="dv-ui dv-ui--key" x="118" y="58" width="110" height="24" rx="12" />
        <rect className="dv-ui dv-ui--soft" x="88" y="136" width="80" height="6" rx="3" />
        <path className="dv-body" d="M110 158h36l6 34h-48z" /><rect className="dv-body" x="78" y="190" width="100" height="12" rx="5" />
      </>
    ),
  },
  handheld: {
    w: 214, h: 96,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="210" height="92" rx="26" />
        <rect className="dv-screen" x="46" y="12" width="122" height="72" rx="6" />
        <circle className="dv-part" cx="24" cy="32" r="9" />
        <circle className="dv-part" cx="190" cy="60" r="9" />
        <path className="dv-part" d="M20 55h8v6h6v8h-6v6h-8v-6h-6v-8h6z" />
        <circle className="dv-part" cx="190" cy="24" r="4" /><circle className="dv-part" cx="190" cy="40" r="4" />
        <circle className="dv-part" cx="182" cy="32" r="4" /><circle className="dv-part" cx="198" cy="32" r="4" />
      </>
    ),
  },
  console: {
    w: 92, h: 190,
    art: (
      <>
        <rect className="dv-body" x="8" y="2" width="76" height="176" rx="12" />
        <rect className="dv-part" x="22" y="20" width="5" height="100" rx="2.5" />
        <circle className="dv-part" cx="62" cy="150" r="7" />
        <rect className="dv-body" x="2" y="176" width="88" height="12" rx="4" />
      </>
    ),
  },
  tv: {
    w: 300, h: 192,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="296" height="170" rx="10" />
        <rect className="dv-screen" x="9" y="9" width="282" height="156" rx="5" />
        <path className="dv-body" d="M78 172h16l-10 18h-18zM206 172h16l12 18h-18z" />
      </>
    ),
  },
  headset: {
    w: 160, h: 96,
    art: (
      <>
        <path className="dv-strap" d="M18 50C18 14 142 14 142 50" />
        <path className="dv-body" d="M20 40h120a14 14 0 0 1 14 14v16a24 24 0 0 1-24 24h-20c-12 0-18-12-30-12s-18 12-30 12H30A24 24 0 0 1 6 70V54a14 14 0 0 1 14-14z" />
        <circle className="dv-part" cx="40" cy="64" r="6" /><circle className="dv-part" cx="120" cy="64" r="6" />
      </>
    ),
  },
  reader: {
    w: 112, h: 156,
    art: (
      <>
        <rect className="dv-body" x="2" y="2" width="108" height="152" rx="10" />
        <rect className="dv-screen" x="12" y="12" width="88" height="118" rx="3" />
        <rect className="dv-part" x="46" y="138" width="20" height="5" rx="2.5" />
      </>
    ),
  },
};

export function Shelf({ language = 'en' }: { language?: Language }) {
  const devices = devicesIn(language);
  const [kind, setKind] = useState<DeviceKind>('phone');
  const current = devices.find((device) => device.kind === kind) ?? devices[0];

  return (
    <div className="shelf">
      <div className="shelf__scroll">
        <div className="shelf__row" role="group" aria-label={language === 'de' ? 'Geräte im Regal' : 'Devices on the shelf'}>
          {devices.map((device) => {
            const { w, h, art } = drawings[device.kind];
            return (
              <button
                key={device.kind}
                type="button"
                className="shelf__item"
                data-lit={device.works}
                aria-pressed={device.kind === kind}
                onClick={() => setKind(device.kind)}
                style={{ '--w': w } as React.CSSProperties}
              >
                <span className="shelf__device">
                  <svg viewBox={device.kind === "phone" ? "0 0 118 236" : `0 0 ${w} ${h}`} aria-hidden="true">{art}</svg>
                  {device.works && (
                    <span className="shelf__hand">
                      <Hand size={76} />
                    </span>
                  )}
                </span>
                <span className="sr-only">{device.name}: {device.state}</span>
              </button>
            );
          })}
        </div>
        <div className="shelf__board" />
      </div>
      <p className="shelf__caption" aria-live="polite">
        <strong>{current?.name}</strong>
        <span className="chip" data-status={current?.works ? 'tested' : 'planned'}>{current?.state}</span>
        <span>{current?.text}</span>
      </p>
    </div>
  );
}
