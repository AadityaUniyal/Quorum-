import { ImageResponse } from 'next/og';

// The card a link to Quorum unfurls into (LinkedIn, Slack, X, iMessage). Built at deploy time; no request-time data.
export const alt = 'Quorum: every number on the invoice, proven. A tampered total is boxed and shown to be off by $45.00.';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const row = (label: string, value: string, tone: 'ok' | 'bad' | 'plain' = 'plain') => (
  <div
    style={{
      display: 'flex',
      justifyContent: 'space-between',
      alignItems: 'center',
      padding: '10px 14px',
      borderRadius: 8,
      border: tone === 'bad' ? '3px solid #ff453a' : tone === 'ok' ? '2px solid #30d158' : '2px solid transparent',
      background: tone === 'bad' ? 'rgba(255,69,58,0.10)' : 'transparent',
      fontSize: 26,
      color: '#1d1d1f',
    }}
  >
    <span style={{ color: '#6e6e73' }}>{label}</span>
    <span style={{ fontWeight: 700 }}>{value}</span>
  </div>
);

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          background: 'radial-gradient(ellipse at 30% 120%, #0b2a4a 0%, #000 60%)',
          padding: '72px 80px',
          fontFamily: 'sans-serif',
        }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', width: 600 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, color: '#fff', fontSize: 34, fontWeight: 700 }}>
            <div style={{ width: 40, height: 40, borderRadius: 10, background: '#0071e3', display: 'flex' }} />
            Quorum
          </div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: 84, fontWeight: 800, color: '#fff', lineHeight: 1.02, letterSpacing: -3 }}>Every number,</div>
            <div style={{ fontSize: 84, fontWeight: 800, color: '#86868b', lineHeight: 1.02, letterSpacing: -3 }}>proven.</div>
            <div style={{ marginTop: 28, fontSize: 28, color: '#a1a1a6', lineHeight: 1.35 }}>
              Traces every figure to where it sits on the page, re-does the arithmetic, and only approves what it can prove.
            </div>
          </div>
          <div style={{ display: 'flex', fontSize: 24, color: '#2997ff' }}>Try it now, no sign-up · quorum-os.vercel.app</div>
        </div>

        <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'flex-end' }}>
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              width: 400,
              background: '#fff',
              borderRadius: 20,
              padding: 28,
              gap: 6,
              boxShadow: '0 40px 80px rgba(0,0,0,0.6)',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 22, color: '#1d1d1f', fontWeight: 700, marginBottom: 12 }}>
              <span>Harbor &amp; Lane</span>
              <span style={{ color: '#6e6e73' }}>INVOICE</span>
            </div>
            {row('Subtotal', '$1,034.00', 'ok')}
            {row('Tax 8%', '$82.72', 'ok')}
            {row('Total', '$1,161.72', 'bad')}
            <div style={{ display: 'flex', marginTop: 14, fontSize: 21, color: '#c4291f', fontWeight: 700 }}>
              Off by $45.00: the total was changed
            </div>
          </div>
        </div>
      </div>
    ),
    size,
  );
}
