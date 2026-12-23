import { ImageResponse } from 'next/og';
import { tagline } from '@/lib/shared';

export const dynamic = 'force-static';

export function GET() {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: 72, background: '#0f1115', color: '#eef1f5' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 20, fontSize: 40, color: '#7cf2c4' }}>
          <svg viewBox="0 0 64 64" width="72" height="72">
            <g fill="#7cf2c4">
              <rect x="20" y="5" width="10" height="30" rx="5" />
              <circle cx="37.5" cy="22.5" r="5.5" />
              <circle cx="46" cy="27.5" r="5" />
              <path d="M14 38A18 18 0 0 1 50 38V52A6 6 0 0 1 38 52A6 6 0 0 1 26 52A6 6 0 0 1 14 52Z" />
            </g>
            <ellipse cx="27" cy="40" rx="2.6" ry="3.6" fill="#0f1115" />
            <ellipse cx="37" cy="40" rx="2.6" ry="3.6" fill="#0f1115" />
          </svg>
          Ghosthands
        </div>
        <div style={{ display: 'flex', fontSize: 112, lineHeight: 1, letterSpacing: -3 }}>{tagline}</div>
        <div style={{ display: 'flex', fontSize: 34, color: '#9aa3b2' }}>From your PC, a script or an agent. Android phones first.</div>
      </div>
    ),
    { width: 1200, height: 630 },
  );
}
