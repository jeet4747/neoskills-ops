import { useEffect, useState } from 'react';
import { isChristmasPeriod } from '../../utils/festive';

const FLAKES = Array.from({ length: 20 }, (_, i) => ({
  id: i,
  left: `${(i * 37 + 7) % 100}%`,
  delay: `${-((i * 0.25) % 4.8)}s`,
  size: `${22 + ((i * 7) % 19)}px`,
  drift: `${((i * 19) % 91) - 45}px`,
}));
const GIFTS = [
  { left: '10%', top: '61%', delay: '2.65s', size: '43px' },
  { left: '77%', top: '68%', delay: '2.9s', size: '40px' },
  { left: '22%', top: '28%', delay: '3.15s', size: '36px' },
  { left: '87%', top: '36%', delay: '3.4s', size: '42px' },
  { left: '52%', top: '79%', delay: '3.65s', size: '38px' },
  { left: '67%', top: '23%', delay: '3.9s', size: '34px' },
];
const SPARKLES = Array.from({ length: 14 }, (_, i) => ({
  id: i,
  left: `${(i * 43 + 11) % 96}%`,
  top: `${(i * 29 + 8) % 84 + 5}%`,
  delay: `${2.5 + (i % 7) * 0.25}s`,
  glyph: i % 2 ? '✦' : '✧',
}));

function SantaSleigh() {
  return (
    <svg className="christmas-sleigh-art" viewBox="0 0 360 200" role="img" aria-label="Santa riding in his Christmas sleigh">
      <defs>
        <linearGradient id="sleighCoat" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#f84e4e" /><stop offset="1" stopColor="#9e1026" /></linearGradient>
        <linearGradient id="sleighWood" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#f1544c" /><stop offset="1" stopColor="#9e1026" /></linearGradient>
        <radialGradient id="santaFace"><stop stopColor="#ffd6ae" /><stop offset="1" stopColor="#e8a875" /></radialGradient>
        <filter id="sleighShadow" x="-30%" y="-30%" width="170%" height="180%"><feDropShadow dx="0" dy="5" stdDeviation="4" floodColor="#18252d" floodOpacity=".3" /></filter>
      </defs>
      <g filter="url(#sleighShadow)" strokeLinejoin="round" strokeLinecap="round">
        {/* Gift sack riding in the back of the sleigh */}
        <path d="M92 79Q80 53 99 33q19-18 48-5 24 11 20 43l-9 55q-30 12-58-2z" fill="#8f1c2a" stroke="#641520" strokeWidth="3" />
        <path d="M95 48q25 16 62-3M98 100q30 13 60 0" fill="none" stroke="#d9a54c" strokeWidth="4" />
        <path d="M110 30q8-14 23-11l17 12q-18 8-38 0z" fill="#d8aa58" stroke="#835d30" strokeWidth="2" />
        {/* Sleigh runner and curled front */}
        <path d="M74 160q29 24 126 20l101-7q25-2 30-22 2-11-9-16-8-3-14 4 9 0 8 8-2 10-20 12l-99 8q-73 5-111-12-15-7-24-18-7 15 12 23z" fill="none" stroke="#e7bd62" strokeWidth="7" />
        <path d="M105 117q48 24 126 7l73-14-9 43q-4 18-25 20l-139 7q-30 2-45-18z" fill="url(#sleighWood)" stroke="#721522" strokeWidth="3" />
        {/* Tall curled sleigh prow and gold side carving */}
        <path d="M290 112q17-13 10-27-5-10-14-7-8 4-5 12 2 6 8 5-6-4-2-8 3-3 6 0 5 6-4 14l-8 8z" fill="#c91e32" stroke="#771520" strokeWidth="3" />
        <path d="M124 135q21 14 43 8 10-3 18 2 9 6 19 0M231 148q13 4 25-1" fill="none" stroke="#f1c665" strokeWidth="3" />
        <circle cx="157" cy="151" r="2.5" fill="#fff0a8" /><circle cx="245" cy="143" r="2.5" fill="#fff0a8" />
        <path d="M105 127q57 22 123 8l69-13" fill="none" stroke="#ffd778" strokeWidth="5" />
        <path d="M116 148q55 19 120 7l58-9" fill="none" stroke="#6e1820" strokeWidth="3" />
        <circle cx="131" cy="151" r="5" fill="#f3cb73" /><circle cx="274" cy="135" r="5" fill="#f3cb73" />
        {/* Santa's boots and bent legs */}
        <path d="M190 115q-13 19-2 34l-20 10q-11 8-2 15l39-5q13-5 3-17l9-28M222 122q-4 19 12 28l20 7q11 8 2 15l-40-5q-13-4-6-16l-12-22" fill="#292b32" stroke="#17191f" strokeWidth="3" />
        <path d="M187 114q-2 8 7 12l12-2 4-10M221 119q-2 8 6 12l12-1 2-9" fill="#fff5e4" stroke="#ddd1c1" strokeWidth="2" />
        {/* Coat and belt */}
        <path d="M180 71q20-17 48-5 18 9 22 42l-12 26q-39 10-70-5l-4-34z" fill="url(#sleighCoat)" stroke="#871628" strokeWidth="3" />
        <path d="M177 119q35 11 67-1l-2 11q-34 14-63 1z" fill="#fff5e7" />
        <path d="M177 103q31 12 66 0" fill="none" stroke="#282522" strokeWidth="8" />
        <rect x="202" y="99" width="14" height="12" rx="2" fill="#e7bf67" stroke="#9e7836" strokeWidth="2" />
        <path d="M193 74q13 17 31 0l5 9q-19 20-40 1z" fill="#fff7e9" />
        {/* Both arms extend forward to present the cards */}
        <path d="M184 82q-17 9-19 29M239 82q18 8 20 29" fill="none" stroke="#d62d3d" strokeWidth="13" />
        <g className="christmas-message-cards">
          <rect x="165" y="99" width="47" height="43" rx="4" fill="#fff5d9" stroke="#d9ae58" strokeWidth="2" />
          <rect x="214" y="99" width="47" height="43" rx="4" fill="#fffaf0" stroke="#d9ae58" strokeWidth="2" />
          <path d="M171 105h35M220 105h35" stroke="#c93443" strokeWidth="2" />
          <path d="m188 113 2.5 5 5.5.8-4 3.8 1 5.4-5-2.6-5 2.6 1-5.4-4-3.8 5.5-.8z" fill="#d54a50" />
          <path d="m237 113 2.5 5 5.5.8-4 3.8 1 5.4-5-2.6-5 2.6 1-5.4-4-3.8 5.5-.8z" fill="#e2b647" />
          <text x="188" y="137" textAnchor="middle" fontSize="5.7" fontWeight="700" fill="#8c2c32">MERRY</text>
          <text x="237" y="137" textAnchor="middle" fontSize="5.7" fontWeight="700" fill="#8c2c32">CHRISTMAS</text>
        </g>
        <path d="M161 108q-9 0-8 8l7 8 8-5-1-8zM258 108q9 0 8 8l-7 8-8-5 1-8z" fill="#fff7e7" stroke="#e6d8c6" strokeWidth="2" />
        {/* Head, beard, hat, and smiling face */}
        <path d="M184 47q-2-29 22-34 25 1 27 31l-6 20q-7 16-21 18-17-8-21-24z" fill="url(#santaFace)" stroke="#bd7955" strokeWidth="2" />
        <path d="M182 53q13 8 25 1 12 7 28 0l-3 22q-13 20-31 13-17-9-19-36z" fill="#fff" stroke="#dedbd4" strokeWidth="2" />
        <path d="M190 44q6 7 12 0M211 44q6 7 12 0" fill="none" stroke="#533128" strokeWidth="3.2" />
        <circle cx="191" cy="53" r="4" fill="#f58b83" opacity=".68" /><circle cx="224" cy="53" r="4" fill="#f58b83" opacity=".68" />
        <circle cx="207" cy="53" r="5.5" fill="#df3945" stroke="#a72332" strokeWidth="1.5" />
        <path d="M205 62q-10-8-15-1 2 8 14 6M210 62q10-8 15-1-2 8-14 6" fill="#fff" stroke="#dedbd4" strokeWidth="1.5" />
        <path d="M200 72q8 8 16 0" fill="none" stroke="#9d2731" strokeWidth="2.6" />
        <path d="M179 33q4-22 29-23 26 2 30 23l-9 5-6-11q-20 9-42 3z" fill="#ca2134" stroke="#881723" strokeWidth="2.5" />
        <path d="M179 33q27 8 57-2l4 11q-29 13-60 1z" fill="#fff" stroke="#dedbd4" strokeWidth="2" />
        <circle cx="239" cy="23" r="8" fill="#fff" stroke="#dedbd4" strokeWidth="2" />
      </g>
    </svg>
  );
}

function FlyingGift({ className, style }) {
  return (
    <svg className={`christmas-flying-gift ${className}`} style={style} viewBox="0 0 80 76" aria-hidden="true">
      <defs><linearGradient id="giftRed" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#ff7774" /><stop offset="1" stopColor="#c51f3d" /></linearGradient></defs>
      <ellipse cx="40" cy="70" rx="28" ry="4" fill="#26333b" opacity=".16" />
      <path d="M13 27h54v38H13z" fill="url(#giftRed)" stroke="#8d1830" strokeWidth="2" />
      <path d="M35 27h11v38H35z" fill="#f4d16e" />
      <path d="M9 20h62v12H9z" fill="#efbd4f" stroke="#a7782b" strokeWidth="2" />
      <path d="M35 20h11v12H35z" fill="#fff0ad" />
      <path d="M40 20q-26-2-17-13 9-7 17 13 1-20 12-16 12 9-12 16" fill="none" stroke="#f6d781" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}

export default function ChristmasSeason() {
  const [active, setActive] = useState(() => isChristmasPeriod());

  useEffect(() => {
    if (!active) return undefined;
    const timer = window.setTimeout(() => setActive(false), 8_400);
    return () => window.clearTimeout(timer);
  }, [active]);

  if (!active) return null;

  return (
    <div className="christmas-opening-layer">
      <div className="christmas-opening-snow" aria-hidden="true">
        {FLAKES.map((flake) => (
          <span key={flake.id} style={{ left: flake.left, animationDelay: flake.delay, fontSize: flake.size, '--snow-drift': flake.drift }}>❄</span>
        ))}
      </div>
      <div className="christmas-gift-sparkles" aria-hidden="true">
        {GIFTS.map((gift, i) => <FlyingGift key={i} className={`christmas-flying-gift-${i + 1}`} style={{ left: gift.left, top: gift.top, animationDelay: gift.delay, width: gift.size }} />)}
        {SPARKLES.map((sparkle) => <span key={sparkle.id} style={{ left: sparkle.left, top: sparkle.top, animationDelay: sparkle.delay }}>{sparkle.glyph}</span>)}
      </div>
      <div className="christmas-flight-greeting">Merry Christmas <span>✦</span></div>
      <div className="christmas-santa-flight" aria-hidden="true">
        <img className="christmas-reference-santa" src="/christmas-santa.png" alt="Santa Claus holding a Christmas sign" />
      </div>
    </div>
  );
}
